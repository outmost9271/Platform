using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class PerformanceTests(WebApplicationTestFactory factory) : IAsyncLifetime
{
    private const string Groups = "/api/admin/performance-groups";
    private const string Roles = "/api/admin/roles";
    private const string Url = "/api/performance";
    private const string Month = "2025-03";
    private const string Csrf = "X-CSRF-TOKEN";
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private sealed record Actor(Guid Id, HttpClient Client);
    private sealed record Group(string Id, string Name, Guid LeaderId, Guid[] MemberIds, Guid[] ReviewerIds, long Version);
    private sealed record Settings(string RequestToken, Group[] Groups);
    private sealed record Page(Guid SelfId, string RequestToken, string? GroupId, bool IsLeader, bool CanEdit,
        [property: JsonRequired] Cycle? Cycle);
    private sealed record Cycle(long Version, Guid LeaderId, bool PlanSubmitted, bool ResultSubmitted,
        [property: JsonRequired] bool CanRevisePlan, [property: JsonRequired] bool RevisingPlan,
        [property: JsonRequired] bool ResultChanged, Member[] Members)
    {
        public Member For(Actor actor) => Assert.Single(Members, m => m.Id == actor.Id);
        public Row OnlyRow(Actor actor) => Assert.Single(For(actor).Rows);
    }
    private sealed record Member(Guid Id, Row[] Rows, [property: JsonRequired] Row[]? LastSubmittedRows);
    private sealed record Row(Guid Id, string Title, decimal? Weight, string Requirement, string Standard, string Source,
        string Completion, decimal? SelfScore, decimal? LeaderScore);
    private static Row Plan(string title, int weight = 100) => new(Guid.NewGuid(), title, weight, "按期完成", "验收通过", "验收单", "", null, null);

    private HttpClient admin = null!;
    private Actor leader = null!, employee = null!, reviewer = null!;
    private string groupId = null!;
    private Guid roleId;
    private string Path => $"{Url}/{groupId}/{Month}";
    private string Assignment(Guid userId) => $"{Roles}/users/{userId}/{roleId}";
    private static string Query(string view = "team", string? id = null) =>
        $"{Url}?month={Month}&view={view}" + (id == null ? "" : $"&groupId={id}");

    public async ValueTask InitializeAsync()
    {
        (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        var settings = await admin.GetFromJsonAsync<Settings>(Groups, Token);
        admin.DefaultRequestHeaders.Add(Csrf, settings!.RequestToken);
        using var role = await admin.PostAsJsonAsync(Roles,
            new { name = TestDataSeeder.RandomName(), permissions = new[] { "performance.access" } }, Token);
        role.EnsureSuccessStatusCode();
        roleId = (await role.Content.ReadJsonAsync<BusinessRoleModel>())!.Id;
        leader = await Login();
        employee = await Login();
        reviewer = await Login();
        using var created = await admin.PostAsJsonAsync(Groups, new
        {
            name = TestDataSeeder.RandomName(), leaderId = leader.Id, memberIds = new[] { employee.Id }, reviewerIds = new[] { reviewer.Id }
        }, Token);
        created.EnsureSuccessStatusCode();
        groupId = (await created.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("id").GetString()!;
    }

    private async Task<Actor> Login()
    {
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var assigned = await admin.PutAsync(Assignment(user.Id), null, Token);
        assigned.EnsureSuccessStatusCode();
        var page = await client.GetFromJsonAsync<Page>(Query(), Token);
        Assert.Equal(user.Id, page!.SelfId);
        client.DefaultRequestHeaders.Add(Csrf, page.RequestToken);
        return new(user.Id, client);
    }

    public ValueTask DisposeAsync()
    {
        admin?.Dispose();
        leader?.Client.Dispose();
        employee?.Client.Dispose();
        reviewer?.Client.Dispose();
        return ValueTask.CompletedTask;
    }

    private async Task<Page> Get(Actor actor, string view = "team") =>
        (await actor.Client.GetFromJsonAsync<Page>(Query(view, groupId), Token))!;
    private Task<HttpResponseMessage> Create(Actor actor) =>
        actor.Client.PostAsJsonAsync($"{Path}/create", new { copyPrevious = false }, Token);
    private Task<HttpResponseMessage> Roster(Actor actor, Cycle cycle) =>
        actor.Client.PutAsJsonAsync($"{Path}/roster", new { cycle.Version, memberIds = new[] { leader.Id, employee.Id } }, Token);
    private Task<HttpResponseMessage> Save(Actor actor, Cycle original, Actor owner, params Row[] rows) =>
        actor.Client.PutAsJsonAsync($"{Path}/members/{owner.Id}", new { original.Version, baseRows = original.For(owner).Rows, rows }, Token);
    private Task<HttpResponseMessage> Submit(Actor actor, Cycle cycle, string stage) =>
        actor.Client.PostAsJsonAsync($"{Path}/submit", new { cycle.Version, stage }, Token);
    private Task<HttpResponseMessage> Revise(Actor actor, Cycle cycle, bool clearResults = true) =>
        actor.Client.PostAsJsonAsync($"{Path}/revise-plan", new { cycle.Version, clearResults }, Token);

    private async Task<Cycle> Ok(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync(Token)}");
        var page = await response.Content.ReadJsonAsync<Page>();
        Assert.Equal(groupId, page!.GroupId);
        return Assert.IsType<Cycle>(page.Cycle);
    }

    private static async Task Reject(Task<HttpResponseMessage> request, HttpStatusCode? expected = null)
    {
        using var response = await request;
        if (expected.HasValue) Assert.Equal(expected.Value, response.StatusCode);
        else Assert.InRange((int)response.StatusCode, 400, 499);
    }

    private async Task<Cycle> Draft(params Row[] rows)
    {
        var cycle = await Ok(Create(leader));
        cycle = await Ok(Roster(leader, cycle));
        cycle = await Ok(Save(leader, cycle, leader, Plan("团队交付")));
        return await Ok(Save(employee, cycle, employee, rows));
    }

    private async Task<Cycle> ScoreLeader(Cycle cycle)
    {
        var scored = cycle.OnlyRow(leader) with { Completion = "全部交付", SelfScore = 95, LeaderScore = 95 };
        var saved = await Ok(Save(leader, cycle, leader, scored));
        Assert.Equal(scored, saved.OnlyRow(leader));
        return saved;
    }

    [Fact]
    public async Task AccessRequiresBothPermissionAndGroupIdentityAndOnlyLeaderCanManageOrScore()
    {
        const HttpStatusCode forbidden = HttpStatusCode.Forbidden;
        await Reject(leader.Client.GetAsync(Groups, Token), forbidden);
        await Reject(admin.GetAsync(Query("team", groupId), Token), forbidden);
        await Reject(admin.GetAsync(Query("review", groupId), Token), forbidden);
        await Reject(reviewer.Client.GetAsync(Query("team", groupId), Token), forbidden);
        await Reject(employee.Client.GetAsync(Query("review", groupId), Token), forbidden);
        await Reject(Create(employee), forbidden);

        var plan = Plan("项目交付");
        var cycle = await Draft(plan);
        var team = await employee.Client.GetFromJsonAsync<Page>(Query(), Token);
        Assert.Equal(groupId, team!.GroupId);
        Assert.True(team.CanEdit);
        Assert.False(team.IsLeader);
        Assert.Equal(leader.Id, cycle.LeaderId);
        var leaderPlan = team.Cycle!.OnlyRow(leader);
        Assert.Equal("团队交付", leaderPlan.Title);
        await Reject(Roster(employee, cycle), forbidden);
        await Reject(Save(employee, cycle, leader, leaderPlan with { Title = "越权代填" }), forbidden);
        await Reject(Submit(employee, cycle, "plan"), forbidden);
        await Reject(Save(employee, cycle, employee, plan with { Completion = "提前填写" }));
        cycle = await Ok(Submit(leader, cycle, "plan"));
        var forged = plan with { Completion = "已交付", SelfScore = 90, LeaderScore = 90 };
        await Reject(Save(employee, cycle, employee, forged), forbidden);

        using var revoked = await admin.DeleteAsync(Assignment(employee.Id), Token);
        revoked.EnsureSuccessStatusCode();
        await Reject(employee.Client.GetAsync(Query("team", groupId), Token), forbidden);
    }

    private async Task AssertReview(Row expected, bool result = false)
    {
        var page = await Get(reviewer, "review");
        Assert.False(page.CanEdit);
        var cycle = Assert.IsType<Cycle>(page.Cycle);
        Assert.True(cycle.PlanSubmitted);
        Assert.Equal(result, cycle.ResultSubmitted);
        Assert.False(cycle.CanRevisePlan);
        Assert.False(cycle.RevisingPlan);
        Assert.False(cycle.ResultChanged);
        Assert.All(cycle.Members, m => Assert.Null(m.LastSubmittedRows));
        Assert.Equal(result, cycle.OnlyRow(leader).LeaderScore.HasValue);
        Assert.Equal(expected, cycle.OnlyRow(employee));
    }

    [Fact]
    public async Task PlanRevisionClearsAllResultsButKeepsOriginalPlanVisibleUntilResubmitted()
    {
        var plan = Plan("项目交付");
        var cycle = await Draft(plan);
        Assert.All(cycle.Members, m => Assert.Null(m.LastSubmittedRows));
        Assert.Null((await Get(reviewer, "review")).Cycle);
        cycle = await Ok(Submit(leader, cycle, "plan"));
        Assert.All(cycle.Members, m => Assert.Null(m.LastSubmittedRows));
        await AssertReview(plan);

        cycle = await ScoreLeader(cycle);
        var self = plan with { Completion = "按期交付", SelfScore = 90 };
        cycle = await Ok(Save(employee, cycle, employee, self));
        var scored = self with { LeaderScore = 90 };
        cycle = await Ok(Save(leader, cycle, employee, scored));
        Assert.True(cycle.CanRevisePlan);
        await Reject(Save(employee, cycle, employee, scored with { Title = "直接编辑" }));
        await Reject(Save(leader, cycle, employee, scored with { Weight = 90 }));
        await Reject(Submit(leader, cycle, "plan"));
        await Reject(Revise(employee, cycle), HttpStatusCode.Forbidden);
        await Reject(Revise(leader, cycle, false));
        Assert.Equal(scored, (await Get(leader)).Cycle!.OnlyRow(employee));
        await AssertReview(plan);

        var before = cycle;
        cycle = await Ok(Save(employee, cycle, employee, scored with { SelfScore = 0 }));
        await Reject(Revise(leader, before), HttpStatusCode.Conflict);
        Assert.Equal(0, (await Get(leader)).Cycle!.OnlyRow(employee).SelfScore);
        cycle = await Ok(Revise(leader, cycle));
        Assert.False(cycle.PlanSubmitted);
        Assert.True(cycle.RevisingPlan);
        Assert.All(cycle.Members, m => Assert.Equal(m.Rows, m.LastSubmittedRows));
        await AssertReview(plan);
        Assert.Equal(plan, cycle.OnlyRow(employee));
        Assert.All(cycle.Members.SelectMany(m => m.Rows), r =>
        {
            Assert.Empty(r.Completion);
            Assert.Null(r.SelfScore);
            Assert.Null(r.LeaderScore);
        });
        await Reject(Roster(leader, cycle));
        await Reject(Submit(leader, cycle, "result"));
        var revised = plan with { Title = "项目交付及验收" };
        cycle = await Ok(Save(employee, cycle, employee, revised));
        Assert.Equal(plan, Assert.Single(cycle.For(employee).LastSubmittedRows!));
        Assert.Null(cycle.For(leader).LastSubmittedRows);
        await AssertReview(plan);
        cycle = await Ok(Submit(leader, cycle, "plan"));
        Assert.False(cycle.RevisingPlan);
        await AssertReview(revised);
        await Reject(Save(employee, before, employee, scored with { Completion = "旧页面输入" }), HttpStatusCode.Conflict);
        Assert.Equal(revised, (await Get(employee)).Cycle!.OnlyRow(employee));
    }

    [Fact]
    public async Task SavedResultEditsStayInternalUntilResubmittedAndDoNotReopenPlan()
    {
        var plan = Plan("项目交付");
        var cycle = await ScoreLeader(await Ok(Submit(leader, await Draft(plan), "plan")));
        var scored = plan with { Completion = "按期交付", SelfScore = 90, LeaderScore = 90 };
        cycle = await Ok(Save(leader, cycle, employee, scored));
        cycle = await Ok(Submit(leader, cycle, "result"));
        await AssertReview(scored, result: true);
        Assert.False(cycle.CanRevisePlan);
        Assert.False(cycle.ResultChanged);
        await Reject(Submit(leader, cycle, "result"));
        await Reject(Revise(leader, cycle));
        await Reject(Save(leader, cycle, employee, scored with { Title = "直接修改计划" }));
        var corrected = scored with { Completion = "按期交付并验收", SelfScore = 95 };
        cycle = await Ok(Save(employee, cycle, employee, corrected));
        Assert.True(cycle.ResultSubmitted);
        Assert.True(cycle.ResultChanged);
        Assert.Equal(scored, Assert.Single(cycle.For(employee).LastSubmittedRows!));
        Assert.Null(cycle.For(leader).LastSubmittedRows);
        var leaderSheet = (await Get(leader)).Cycle!.For(employee);
        Assert.Equal(corrected, Assert.Single(leaderSheet.Rows));
        Assert.Equal(scored, Assert.Single(leaderSheet.LastSubmittedRows!));
        await Reject(Revise(leader, cycle));
        await Reject(Submit(leader, cycle, "plan"));
        await Reject(Submit(leader, cycle, "result"));
        await AssertReview(scored, result: true);
        var stale = cycle;
        corrected = corrected with { LeaderScore = 95 };
        await Reject(Save(employee, cycle, employee, corrected), HttpStatusCode.Forbidden);
        cycle = await Ok(Save(leader, cycle, employee, corrected));
        await Reject(Submit(leader, stale, "result"), HttpStatusCode.Conflict);
        await Reject(Submit(employee, cycle, "result"), HttpStatusCode.Forbidden);
        await AssertReview(scored, result: true);
        cycle = await Ok(Submit(leader, cycle, "result"));
        Assert.False(cycle.ResultChanged);
        Assert.Equal(corrected, Assert.Single(cycle.For(employee).LastSubmittedRows!));
        await AssertReview(corrected, result: true);
        await Reject(Revise(leader, cycle));
    }

    [Fact]
    public async Task ScoresMayExceedWeightButEqualTotalsCannotReplacePerRowAgreement()
    {
        var first = Plan("交付", 40);
        var second = Plan("验收", 60);
        var cycle = await Draft(first, second with { Weight = 59.99m });
        await Reject(Submit(leader, cycle, "plan"));
        var changed = await Ok(Save(employee, cycle, employee, first, second));
        await Reject(Submit(leader, cycle, "plan"), HttpStatusCode.Conflict);
        cycle = await ScoreLeader(await Ok(Submit(leader, changed, "plan")));
        first = first with { Completion = "已交付", SelfScore = 45 };
        second = second with { Completion = "已验收", SelfScore = 50 };
        cycle = await Ok(Save(employee, cycle, employee, first, second));
        cycle = await Ok(Save(leader, cycle, employee, first with { LeaderScore = 44 }, second with { LeaderScore = 51 }));
        await Reject(Submit(leader, cycle, "result"));

        Row[] agreed = [first with { LeaderScore = 45 }, second with { SelfScore = 60.5m, LeaderScore = 60.5m }];
        cycle = await Ok(Save(leader, cycle, employee, agreed));
        await Reject(Submit(employee, cycle, "result"), HttpStatusCode.Forbidden);
        cycle = await Ok(Submit(leader, cycle, "result"));
        Assert.True(cycle.ResultSubmitted);
        Assert.Equal(agreed, (await Get(reviewer, "review")).Cycle!.For(employee).Rows);

        var copy = await Ok(leader.Client.PostAsJsonAsync($"{Url}/{groupId}/2025-04/create", new { copyPrevious = true }, Token));
        Assert.False(copy.PlanSubmitted);
        Assert.False(copy.ResultSubmitted);
        var copied = copy.For(employee);
        Assert.Equal(2, copied.Rows.Length);
        Assert.NotEqual(first.Id, copied.Rows[0].Id);
        Assert.Equal(first with { Id = copied.Rows[0].Id, Completion = "", SelfScore = null }, copied.Rows[0]);
    }

    [Fact]
    public async Task ConcurrentEditsMergeDifferentFieldsAndRejectOverlappingChangesAtomically()
    {
        var row = Plan("交付");
        var original = await Draft(row);
        var renamed = row with { Title = "验收" };
        var updated = row with { Requirement = "月底前完成" };
        await Task.WhenAll(Ok(Save(employee, original, employee, renamed)), Ok(Save(leader, original, employee, updated)));
        var merged = renamed with { Requirement = updated.Requirement };
        Assert.Equal(merged, (await Get(employee)).Cycle!.OnlyRow(employee));

        var conflict = row with { Title = "冲突标题", Standard = "不得部分写入" };
        await Reject(Save(employee, original, employee, conflict), HttpStatusCode.Conflict);
        Assert.Equal(merged, (await Get(leader)).Cycle!.OnlyRow(employee));
    }

    [Fact]
    public async Task FormerMemberRetainsOnlyTheirOwnReadOnlyHistory()
    {
        var plan = Plan("历史交付");
        var cycle = await Ok(Submit(leader, await Draft(plan), "plan"));
        var replacement = await Login();
        using var replacementClient = replacement.Client;
        var settings = await admin.GetFromJsonAsync<Settings>(Groups, Token);
        var group = Assert.Single(settings!.Groups, g => g.Id == groupId);
        Assert.Contains(employee.Id, group.MemberIds);
        using var removed = await admin.PutAsJsonAsync($"{Groups}/{groupId}", new
        {
            group.Name, group.LeaderId, memberIds = new[] { replacement.Id }, group.ReviewerIds, group.Version
        }, Token);
        Assert.Equal(HttpStatusCode.OK, removed.StatusCode);

        Assert.Null((await Get(replacement)).Cycle);
        var history = await Get(employee);
        Assert.False(history.CanEdit);
        var own = Assert.Single(history.Cycle!.Members);
        Assert.Equal(employee.Id, own.Id);
        Assert.Equal(plan, Assert.Single(own.Rows));
        await Reject(Save(employee, cycle, employee, plan with { Completion = "离组后补录" }), HttpStatusCode.Forbidden);
    }
}
