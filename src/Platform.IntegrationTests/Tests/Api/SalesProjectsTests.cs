using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Controllers;
using Platform.Web.Models.Data;
using Platform.Web.Utils;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class SalesProjectsTests(WebApplicationTestFactory factory)
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private sealed record Session(HttpClient Client, Guid UserId);
    private async Task<Session> Login(Role role = Role.Admin)
    {
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, role);
        if (role == Role.Admin) {
            var meta = await Read(client, "/api/sales-projects/metadata");
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", meta.GetProperty("requestToken").GetString());
        }
        return new(client, user.Id);
    }
    private static async Task<JsonElement> Read(HttpClient client, string path)
    {
        using var response = await client.GetAsync(path, Token);
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync(Token));
        return (await response.Content.ReadFromJsonAsync<JsonElement>(Token)).Clone();
    }
    private static async Task<JsonElement> Send(HttpClient client, string path, object data, bool put = false)
    {
        using var response = put ? await client.PutAsJsonAsync(path, data, Token) : await client.PostAsJsonAsync(path, data, Token);
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync(Token)}");
        return (await response.Content.ReadFromJsonAsync<JsonElement>(Token)).Clone();
    }
    private static long Version(JsonElement p) => p.GetProperty("version").GetInt64();
    private async Task<SalesProjectInput> Input(Session s)
    {
        var customer = await Send(s.Client, "/api/customers", new { fullName = "项目客户" + Guid.NewGuid().ToString("N"), shortName = "项目客户" });
        return new("核心流程测试", customer.GetProperty("id").GetGuid(), s.UserId, "客户需要升级存储", "预算已明确", DateOnly.FromDateTime(DateTime.UtcNow.AddDays(10)));
    }
    private static async Task<JsonElement> Detail(Session s, Guid id) => await Read(s.Client, $"/api/sales-projects/{id}");
    private static async Task<JsonElement> MoveToBidding(Session s, Guid id)
    {
        var p = await Detail(s, id);
        foreach (var stage in SalesProjectRules.Stages) {
            p = await Send(s.Client, $"/api/sales-projects/{id}/stage", new SalesStageInput(Version(p), stage.Number, stage.Fields.ToDictionary(f => f, _ => "已确认"), stage.Tasks.ToList()), true);
            if (stage.Number < 5) p = await Send(s.Client, $"/api/sales-projects/{id}/advance", new SalesVersionInput(Version(p)));
        }
        return p;
    }
    private static async Task Configure(Session s, params Session[] reviewers)
    {
        var config = await Read(s.Client, "/api/sales-projects/approval-settings");
        await Send(s.Client, "/api/sales-projects/approval-settings", new SalesConfigurationInput(Version(config), reviewers.Select((r, i) => new ProjectApprover($"审批{i + 1}", r.UserId)).ToList()), true);
    }
    private static async Task<JsonElement> Draft(Session s, Guid id, JsonElement p)
    {
        p = await Send(s.Client, $"/api/sales-projects/{id}/quote/revise", new SalesVersionInput(Version(p)));
        return await Send(s.Client, $"/api/sales-projects/{id}/quote", new SalesQuoteInput(Version(p), [new("产品", "标准", 2, "套", 12.35m)], "含税报价"), true);
    }

    [Theory]
    [InlineData("won")]
    [InlineData("lost")]
    [InlineData("invalid")]
    public async Task CompleteWorkflowRequiresEveryApprovalAndPersistsImmutableRevisions(string finalResult)
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var c1 = sales.Client; using var c2 = first.Client; using var c3 = second.Client;
        var input = await Input(sales);
        var created = await Send(c1, "/api/sales-projects", input); var id = created.GetProperty("id").GetGuid();
        var p = await Detail(sales, id);
        using (var blocked = await c1.PostAsJsonAsync($"/api/sales-projects/{id}/advance", new SalesVersionInput(Version(p)), Token)) Assert.Equal(HttpStatusCode.BadRequest, blocked.StatusCode);
        p = await MoveToBidding(sales, id);
        await Configure(sales, first, second);
        p = await Draft(sales, id, p);
        p = await Send(c1, $"/api/sales-projects/{id}/quote/submit", new SalesVersionInput(Version(p)));
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        var inbox = await Read(c2, "/api/sales-projects/approvals");
        Assert.Contains(inbox.GetProperty("items").EnumerateArray(), x => x.GetProperty("id").GetGuid() == id);
        using (var wrong = await c3.PostAsJsonAsync($"/api/sales-projects/{id}/quote/decision", new SalesDecisionInput(Version(p), 1, 0, true, ""), Token)) Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        using (var locked = await c1.PutAsJsonAsync($"/api/sales-projects/{id}/quote", new SalesQuoteInput(Version(p), [new("修改", "", 1, "项", 10)], ""), Token)) Assert.Equal(HttpStatusCode.BadRequest, locked.StatusCode);
        var decision = new SalesDecisionInput(Version(p), 1, 0, true, "通过");
        var concurrent = await Task.WhenAll(c2.PostAsJsonAsync($"/api/sales-projects/{id}/quote/decision", decision, Token), c2.PostAsJsonAsync($"/api/sales-projects/{id}/quote/decision", decision, Token));
        Assert.Single(concurrent, r => r.IsSuccessStatusCode);
        Assert.Single(concurrent, r => r.StatusCode == HttpStatusCode.Conflict);
        foreach (var response in concurrent) response.Dispose();
        p = await Detail(sales, id);
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        p = await Send(c3, $"/api/sales-projects/{id}/quote/decision", new SalesDecisionInput(Version(p), 1, 1, false, "补充说明"));
        p = await Draft(sales, id, p);
        p = await Send(c1, $"/api/sales-projects/{id}/quote/submit", new SalesVersionInput(Version(p)));
        p = await Send(c2, $"/api/sales-projects/{id}/quote/decision", new SalesDecisionInput(Version(p), 2, 0, true, "通过"));
        p = await Send(c3, $"/api/sales-projects/{id}/quote/decision", new SalesDecisionInput(Version(p), 2, 1, true, "通过"));
        Assert.True(p.GetProperty("canComplete").GetBoolean());
        Assert.Equal("rejected", p.GetProperty("content").GetProperty("quotes")[0].GetProperty("status").GetString());
        Assert.Equal(24.70m, p.GetProperty("content").GetProperty("quotes")[1].GetProperty("total").GetDecimal());
        p = await Send(c1, $"/api/sales-projects/{id}/complete", new SalesCompletionInput(Version(p), finalResult, DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8)), "已确认最终结果"));
        Assert.Equal(6, p.GetProperty("stage").GetInt32()); Assert.Equal(finalResult, p.GetProperty("result").GetString());
        using var after = await c1.PostAsJsonAsync($"/api/sales-projects/{id}/quote/revise", new SalesVersionInput(Version(p)), Token);
        Assert.Equal(HttpStatusCode.Conflict, after.StatusCode);
    }

    [Fact]
    public async Task ApprovedQuoteRevisionImmediatelyBlocksCompletionAndSettingsDoNotChangeSubmittedChain()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var c1 = sales.Client; using var c2 = first.Client; using var c3 = second.Client;
        var created = await Send(c1, "/api/sales-projects", await Input(sales)); var id = created.GetProperty("id").GetGuid();
        var p = await MoveToBidding(sales, id); await Configure(sales, first, second);
        p = await Draft(sales, id, p); p = await Send(c1, $"/api/sales-projects/{id}/quote/submit", new SalesVersionInput(Version(p)));
        await Configure(sales, second, first);
        p = await Send(c2, $"/api/sales-projects/{id}/quote/decision", new SalesDecisionInput(Version(p), 1, 0, true, ""));
        p = await Send(c3, $"/api/sales-projects/{id}/quote/decision", new SalesDecisionInput(Version(p), 1, 1, true, ""));
        Assert.True(p.GetProperty("canComplete").GetBoolean());
        p = await Send(c1, $"/api/sales-projects/{id}/quote/revise", new SalesVersionInput(Version(p)));
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        Assert.Equal("approved", p.GetProperty("content").GetProperty("quotes")[0].GetProperty("status").GetString());
        using var result = await c1.PostAsJsonAsync($"/api/sales-projects/{id}/complete", new SalesCompletionInput(Version(p), "invalid", DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8)), "无效"), Token);
        Assert.Equal(HttpStatusCode.BadRequest, result.StatusCode);
    }

    [Fact]
    public async Task LeadConversionAndConcurrentStageUpdatesHaveSingleWinner()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var lead = await Send(client, "/api/sales-projects/leads", input); var lid = lead.GetProperty("id").GetGuid();
        var conversions = await Task.WhenAll(Send(client, $"/api/sales-projects/leads/{lid}/convert", input), Send(client, $"/api/sales-projects/leads/{lid}/convert", input));
        var id = conversions[0].GetProperty("id").GetGuid(); Assert.Equal(id, conversions[1].GetProperty("id").GetGuid());
        var p = await Detail(sales, id);
        var stage = SalesProjectRules.Stages[0];
        var update = new SalesStageInput(Version(p), 1, [], stage.Tasks.ToList());
        var updates = await Task.WhenAll(client.PutAsJsonAsync($"/api/sales-projects/{id}/stage", update, Token), client.PutAsJsonAsync($"/api/sales-projects/{id}/stage", update, Token));
        Assert.Single(updates, r => r.IsSuccessStatusCode); Assert.Single(updates, r => r.StatusCode == HttpStatusCode.Conflict);
        foreach (var r in updates) r.Dispose();
        var persisted = await Detail(sales, id); Assert.Equal(lid, persisted.GetProperty("leadId").GetGuid());
        Assert.Equal(1, persisted.GetProperty("stage").GetInt32());
    }

    [Fact]
    public async Task SalesPermissionGrantsOwnerWritesButNotOtherOwnersOrSettingsAndRevocationIsImmediate()
    {
        var admin = await Login(); var sales = await Login(Role.User); var other = await Login(Role.User);
        using var a = admin.Client; using var s = sales.Client; using var o = other.Client;
        var role = await Send(a, "/api/admin/roles", new { name = "项目销售" + Guid.NewGuid().ToString("N"), permissions = new[] { PermissionCatalog.ProjectsAccess } });
        var roleId = role.GetProperty("id").GetGuid();
        foreach (var session in new[] { sales, other }) {
            using var grant = await a.PutAsync($"/api/admin/roles/users/{session.UserId}/{roleId}", null, Token); grant.EnsureSuccessStatusCode();
            var meta = await Read(session.Client, "/api/sales-projects/metadata");
            session.Client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", meta.GetProperty("requestToken").GetString());
        }
        var input = (await Input(admin)) with { OwnerId = sales.UserId };
        var lead = await Send(s, "/api/sales-projects/leads", input);
        var leadId = lead.GetProperty("id").GetGuid();
        var byId = $"/api/sales-projects/leads?leadId={leadId}";
        var visible = await Read(s, byId);
        Assert.Equal(leadId, Assert.Single(visible.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(0, (await Read(o, byId)).GetProperty("total").GetInt32());
        Assert.Equal(0, (await Read(s, $"/api/sales-projects/leads?leadId={Guid.NewGuid()}")).GetProperty("total").GetInt32());
        var created = await Send(s, "/api/sales-projects", input); var id = created.GetProperty("id").GetGuid();
        var p = await Detail(sales, id);
        using var forbidden = await o.PutAsJsonAsync($"/api/sales-projects/{id}/basic", new SalesProjectEdit(Version(p), input), Token);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var config = await s.PutAsJsonAsync("/api/sales-projects/approval-settings", new SalesConfigurationInput(1, []), Token);
        Assert.Equal(HttpStatusCode.Forbidden, config.StatusCode);
        using var revoke = await a.DeleteAsync($"/api/admin/roles/users/{sales.UserId}/{roleId}", Token); revoke.EnsureSuccessStatusCode();
        using var blocked = await s.GetAsync($"/api/sales-projects/{id}", Token); Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
    }

    [Fact]
    public async Task UnprivilegedUserAndMissingAntiforgeryCannotMutateProjects()
    {
        var regular = await Login(Role.User); using var client = regular.Client;
        using var denied = await client.GetAsync("/api/sales-projects", Token); Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        var admin = await Login(); using var a = admin.Client;
        var input = await Input(admin); a.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        using var csrf = await a.PostAsJsonAsync("/api/sales-projects", input, Token);
        Assert.Equal(HttpStatusCode.BadRequest, csrf.StatusCode);
    }
}
