using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed partial class SalesProjectsTests(WebApplicationTestFactory factory)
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
    private static JsonElement FollowUps(JsonElement p) => p.GetProperty("content").GetProperty("followUps");
    private static IEnumerable<Guid> OptionIds(JsonElement options) =>
        options.EnumerateArray().Select(item => item.GetProperty("id").GetGuid()).Order();
    private static void AssertJson(JsonElement actual, object expected)
    {
        var json = JsonSerializer.SerializeToElement(expected, JsonSerializerOptions.Web);
        Assert.True(JsonElement.DeepEquals(json, actual), $"Expected {json}, got {actual}");
    }
    private static async Task<Guid> AddChannelContact(HttpClient client, Guid channelId, string name, string? position = null)
    {
        var contact = await Send(client, $"/api/channels/{channelId}/contacts",
            new CustomerContactInput(name, ["13800138001"], Position: position, Notes: "内部备注"));
        return contact.GetProperty("id").GetGuid();
    }
    private static async Task BadRequest(HttpClient client, string path, object input, bool put = false)
    {
        using var response = put ? await client.PutAsJsonAsync(path, input, Token) : await client.PostAsJsonAsync(path, input, Token);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }
    [Fact]
    public async Task StageLayoutDefaultsToHorizontalAndOnlyChangesForTheSignedInAccount()
    {
        var admin = await Login();
        var member = await Login(Role.User);
        using var a = admin.Client;
        using var m = member.Client;
        const string path = "/api/sales-projects/stage-layout";
        static async Task<string?> Layout(HttpClient client) =>
            (await Read(client, "/api/sales-projects/metadata")).GetProperty("stageLayout").GetString();

        var roleId = await GrantProjectAccess(admin, member);
        Assert.Equal("horizontal", await Layout(m));
        AssertJson(await Send(m, path, new { stageLayout = "vertical" }, true), new { stageLayout = "vertical" });
        Assert.Equal("vertical", await Layout(m));
        Assert.Equal("horizontal", await Layout(a));
        await BadRequest(a, path, new { stageLayout = "horizontal", userId = member.UserId }, true);
        await BadRequest(m, path, new { stageLayout = "unknown" }, true);
        Assert.Equal("vertical", await Layout(m));
        await Send(m, path, new { stageLayout = "horizontal" }, true);
        Assert.Equal("horizontal", await Layout(m));
        using var revoke = await a.DeleteAsync($"/api/admin/roles/users/{member.UserId}/{roleId}", Token);
        revoke.EnsureSuccessStatusCode();
        using var denied = await m.PutAsJsonAsync(path, new { stageLayout = "vertical" }, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        a.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await BadRequest(a, path, new { stageLayout = "vertical" }, true);
        Assert.Equal("horizontal", await Layout(a));
    }

    private static readonly DateOnly Expected = new(2027, 3, 12);
    private static DateOnly BeijingToday => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
    private static async Task<Guid> Customer(Session s)
    {
        var customer = await Send(s.Client, "/api/customers", new { fullName = "项目客户" + Guid.NewGuid().ToString("N"), shortName = "项目客户" });
        return customer.GetProperty("id").GetGuid();
    }
    private static async Task<SalesProjectInput> Input(Session s, Guid? customer = null)
    {
        var customerId = customer ?? await Customer(s);
        var contact = await Send(s.Client, $"/api/customers/{customerId}/contacts", new {
            name = "张工", phones = new[] { "13800138000" }, position = "采购", notes = "内部备注", salutation = "张老师" });
        return new("核心流程测试", customerId, [contact.GetProperty("id").GetGuid()], s.UserId, 50000, 1.23m,
            "sprint", "initialContact", Expected.AddDays(7));
    }
    private static async Task<ChannelOptionModel> AddChannel(HttpClient client, string fullName)
    {
        var channel = await Send(client, "/api/channels", new ChannelInput(fullName, "Core", MainVendors: "内部厂商"));
        return new(channel.GetProperty("id").GetGuid(), fullName);
    }
    private static async Task<ChannelOptionModel[]> LinkChannels(HttpClient client, Guid customerId, int count = 1)
    {
        var channels = new ChannelOptionModel[count];
        for (var i = 0; i < count; i++)
            channels[i] = await AddChannel(client, $"Project-{customerId:N}-{i}");
        await Send(client, $"/api/customers/{customerId}/channels", new { channelIds = channels.Select(c => c.Id) }, true);
        return channels;
    }
    private static SalesProject ProjectRow(SalesProjectInput input, int stage = 1, string result = "open") => new() {
        Name = input.Name, CustomerId = input.CustomerId, ContactIds = input.ContactIds, ContactNames = ["张工"], OwnerId = input.OwnerId,
        OpportunityAmount = input.OpportunityAmount, EstimatedGrossProfit = input.EstimatedGrossProfit!.Value,
        ProjectStatus = input.ProjectStatus, ProjectType = input.ProjectType,
        IsImportant = input.IsImportant, IsLowRisk = input.IsLowRisk,
        ExpectedSigningDate = input.ExpectedSigningDate, Stage = stage, Result = result,
        CompletedDate = stage == 7 ? BeijingToday : null
    };
    private static SalesStageInput FirstStage(long version) =>
        new(version, 1, SalesProjectRules.Stages[0].Fields.ToDictionary(f => f, f => $"已确认：{f}"),
            [.. SalesProjectRules.Stages[0].Tasks], "升级方案", "已落实");
    private static void AssertRequirements(JsonElement project, string requirement, string budget)
    {
        var content = project.GetProperty("content");
        Assert.Equal(requirement, content.GetProperty("requirement").GetString());
        Assert.Equal(budget, content.GetProperty("budget").GetString());
    }
    private static void AssertProjectFields(JsonElement project, SalesProjectInput input)
    {
        Assert.False(project.TryGetProperty("expectedDate", out _));
        Assert.Equal(input.ProjectStatus, project.GetProperty("projectStatus").GetString());
        Assert.Equal(input.IsImportant, project.GetProperty("isImportant").GetBoolean());
        Assert.Equal(input.IsLowRisk, project.GetProperty("isLowRisk").GetBoolean());
        Assert.Equal(input.ProjectType, project.GetProperty("projectType").GetString());
        Assert.Equal(input.OpportunityAmount, project.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(input.EstimatedGrossProfit, project.GetProperty("estimatedGrossProfit").GetDecimal());
        Assert.False(project.TryGetProperty("estimatedGrossProfitRate", out _));
        Assert.Equal(input.ExpectedSigningDate, project.GetProperty("expectedSigningDate").Deserialize<DateOnly>());
    }
    private static ChannelOptionModel[] ChannelOptions(JsonElement options)
    {
        foreach (var item in options.EnumerateArray())
            Assert.Equal(["fullName", "id"], item.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        return options.Deserialize<ChannelOptionModel[]>(ProjectJson.Options)!;
    }
    private static void AssertLinks(JsonElement project, (Guid Id, string Name)[] contacts, ChannelOptionModel[]? channels)
    {
        foreach (var field in new[] { "contactId", "contactName", "contactIds", "contactNames", "channelIds", "channelNames" })
            Assert.False(project.TryGetProperty(field, out _));
        Assert.Equal(contacts, project.GetProperty("contacts").EnumerateArray().Select(c => {
            Assert.Equal(["id", "name"], c.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
            return (c.GetProperty("id").GetGuid(), c.GetProperty("name").GetString()!);
        }));
        var actual = project.GetProperty("channels");
        if (channels == null) Assert.Equal(JsonValueKind.Null, actual.ValueKind);
        else Assert.Equal(channels, ChannelOptions(actual));
    }
    private static void AssertStagePath(JsonElement project, params int[] stages) =>
        Assert.Equal(stages, project.GetProperty("stagePath").Deserialize<int[]>());
    private static void AssertAllowedTypes(JsonElement project, params string[] types) =>
        Assert.Equal(types.Order(), project.GetProperty("allowedProjectTypes").Deserialize<string[]>()!.Order());
    private static async Task<JsonElement> Detail(Session s, Guid id) => await Read(s.Client, $"/api/sales-projects/{id}");
    private static SalesStageInput FilledStage(long version, int number)
    {
        if (number == 1) return FirstStage(version);
        var stage = SalesProjectRules.Stages[number - 1];
        return new(version, number, stage.Fields.ToDictionary(f => f, _ => "已确认"), stage.Tasks.ToList());
    }
    private static SalesStageInput ClosingInput(long version, string result = "won") =>
        new(version, 6, new() { ["项目结果"] = result }, []);
    private static void AssertClosing(JsonElement project, bool canComplete)
    {
        Assert.Equal(6, project.GetProperty("stage").GetInt32());
        Assert.Equal("open", project.GetProperty("result").GetString());
        Assert.Equal(JsonValueKind.Null, project.GetProperty("completedDate").ValueKind);
        Assert.Equal(JsonValueKind.Null, project.GetProperty("content").GetProperty("completedBy").ValueKind);
        Assert.Equal(canComplete, project.GetProperty("stageReady").GetBoolean());
        Assert.Equal(canComplete, project.GetProperty("canComplete").GetBoolean());
    }
    private static async Task<JsonElement> AdvanceToClosing(HttpClient client, string path, JsonElement previous)
    {
        Assert.True(previous.GetProperty("stageReady").GetBoolean());
        Assert.False(previous.GetProperty("canComplete").GetBoolean());
        var closing = await Send(client, path + "/advance", new SalesVersionInput(Version(previous)));
        AssertClosing(closing, false);
        return closing;
    }
    private static void AssertClosingData(JsonElement project, SalesStageInput input)
    {
        var content = project.GetProperty("content");
        Assert.False(content.TryGetProperty("completionNote", out _));
        var data = content.GetProperty("stages").GetProperty("6");
        AssertJson(data.GetProperty("fields"), input.Fields);
        Assert.Empty(data.GetProperty("completedTasks").EnumerateArray());
        if (input.SalesOrderIds != null && project.GetProperty("result").GetString() == "open")
            AssertJson(data.GetProperty("salesOrderIds"), input.SalesOrderIds);
        else Assert.False(data.TryGetProperty("salesOrderIds", out _));
    }
    private static async Task<JsonElement> MoveToProcurement(Session s, Guid id)
    {
        var p = await Draft(s, id, await Detail(s, id));
        for (var stage = 1; stage <= 4; stage++) {
            if (stage > 1) p = await Send(s.Client, $"/api/sales-projects/{id}/advance", new SalesVersionInput(Version(p)));
            p = await Send(s.Client, $"/api/sales-projects/{id}/stage", FilledStage(Version(p), stage), true);
        }
        return p;
    }
    private static async Task AssertProcurementBlocked(HttpClient client, string path, JsonElement p)
    {
        Assert.Equal(4, p.GetProperty("stage").GetInt32());
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(p)));
    }
    private const string SettingsPath = "/api/sales-projects/approval-settings";
    private static ProjectApprovalRoute Route(string name, params Session[] reviewers) => new(Guid.NewGuid(), name,
        [.. reviewers.Select((r, i) => new ProjectApprover($"审批{i + 1}", r.UserId))]);
    private static async Task<long> Configure(Session s, params Session[] reviewers)
    {
        var route = Route("通常审批", reviewers);
        var version = Version(await Read(s.Client, SettingsPath));
        return Version(await Send(s.Client, SettingsPath, new SalesConfigurationInput(version, [route], route.Id, []), true));
    }
    private static async Task<Guid> GrantAccess(Session admin, string permission, params Session[] users)
    {
        var role = await Send(admin.Client, "/api/admin/roles", new { name = "项目销售" + Guid.NewGuid().ToString("N"), permissions = new[] { permission } });
        var roleId = role.GetProperty("id").GetGuid();
        foreach (var session in users) {
            using var grant = await admin.Client.PutAsync($"/api/admin/roles/users/{session.UserId}/{roleId}", null, Token); grant.EnsureSuccessStatusCode();
        }
        return roleId;
    }
    private static async Task<Guid> GrantProjectAccess(Session admin, params Session[] users)
    {
        var roleId = await GrantAccess(admin, PermissionCatalog.ProjectsAccess, users);
        foreach (var session in users) {
            var meta = await Read(session.Client, "/api/sales-projects/metadata");
            session.Client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", meta.GetProperty("requestToken").GetString());
        }
        return roleId;
    }
    private static async Task<(Guid Id, JsonElement Project)> ReadyDraft(Session admin, Session owner)
    {
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var id = (await Send(admin.Client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        return (id, await MoveToProcurement(owner, id));
    }
    private static JsonElement Quotes(JsonElement p) => p.GetProperty("content").GetProperty("quotes");
    private static string QuotePath(JsonElement project, int index = 0) =>
        $"/api/sales-projects/{project.GetProperty("id").GetGuid()}/quotes/{Quotes(project)[index].GetProperty("id").GetGuid()}";
    private static SalesQuoteInput QuoteEdit(JsonElement p) => new(Version(p), "含税", ProjectQuotePricing.Default, [], 0, [],
        [new(1, "服务", "service", "修改", "升级", 1, "项", 0, 10, 10, "", "")]);
    private static async Task<JsonElement> DeleteQuote(HttpClient client, string path, JsonElement p)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, path) { Content = JsonContent.Create(new SalesVersionInput(Version(p))) };
        using var response = await client.SendAsync(request, Token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var saved = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal(Version(p) + 1, Version(saved));
        return saved;
    }
    private static async Task ExpectStatus(HttpClient client, HttpMethod method, string path, object input, HttpStatusCode expected)
    {
        using var request = new HttpRequestMessage(method, path) { Content = JsonContent.Create(input) };
        using var response = await client.SendAsync(request, Token);
        Assert.Equal(expected, response.StatusCode);
    }
    private static async Task AssertSubmittedReadOnly(HttpClient client, string path, JsonElement p, long approvalVersion)
    {
        await BadRequest(client, path, QuoteEdit(p), true);
        await ExpectStatus(client, HttpMethod.Delete, path, new SalesVersionInput(Version(p)), HttpStatusCode.BadRequest);
        await BadRequest(client, path + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
    }
    private static void AssertDraft(JsonElement draft, JsonElement? source = null)
    {
        var id = draft.GetProperty("id").GetGuid();
        var code = draft.GetProperty("code").GetString()!;
        Assert.NotEqual(Guid.Empty, id);
        Assert.Matches("^BJ[0-9]{4,}$", code);
        var expected = new ProjectQuote { Id = id, Code = code };
        if (source is { } original) {
            Assert.NotEqual(original.GetProperty("id").GetGuid(), id);
            Assert.NotEqual(original.GetProperty("code").GetString(), code);
            expected.Kind = original.GetProperty("kind").GetString()!;
            expected.Lines = original.GetProperty("lines").Deserialize<List<ProjectQuoteLine>>(ProjectJson.Options)!;
            if (original.TryGetProperty("contractRows", out var rows))
                expected.ContractRows = rows.Deserialize<List<ProjectQuoteContractRow>>(ProjectJson.Options);
            expected.CompanyRoles = original.GetProperty("companyRoles").Deserialize<string[]>()!;
            expected.WinningTier = original.GetProperty("winningTier").GetInt32();
            expected.Partners = original.GetProperty("partners").Deserialize<List<ProjectQuotePartner>>(ProjectJson.Options)!;
            expected.Pricing = original.GetProperty("pricing").Deserialize<ProjectQuotePricing>(ProjectJson.Options)!;
            expected.Total = original.GetProperty("total").GetDecimal();
            expected.CostTotal = original.GetProperty("costTotal").GetDecimal();
            expected.Note = original.GetProperty("note").GetString()!;
        }
        Assert.False(draft.TryGetProperty("revision", out _));
        Assert.False(draft.TryGetProperty("sourceQuoteId", out _));
        AssertJson(draft, expected);
    }
    private static void AssertWithdrawn(JsonElement before, JsonElement after, Session actor)
    {
        Assert.Equal(actor.UserId, after.GetProperty("withdrawnBy").GetGuid());
        var name = after.GetProperty("withdrawnByName").GetString();
        Assert.False(string.IsNullOrWhiteSpace(name));
        var time = after.GetProperty("withdrawnAt").GetInt64();
        Assert.True(time >= before.GetProperty("submittedAt").GetInt64());
        var expected = JsonNode.Parse(before.GetRawText())!;
        expected["status"] = "withdrawn";
        expected["withdrawnBy"] = actor.UserId.ToString();
        expected["withdrawnByName"] = name;
        expected["withdrawnAt"] = time;
        foreach (var step in expected["steps"]!.AsArray().OfType<JsonObject>())
            if (step["status"]!.GetValue<string>() is "pending" or "waiting") step["status"] = "skipped";
        Assert.True(JsonNode.DeepEquals(expected, JsonNode.Parse(after.GetRawText())));
    }
    private static void AssertRoute(JsonElement quote, Session submitter, ProjectApprovalRoute route)
    {
        Assert.Equal(submitter.UserId, quote.GetProperty("submittedBy").GetGuid());
        Assert.Equal(route.Id, quote.GetProperty("approvalRouteId").GetGuid());
        Assert.Equal(route.Name, quote.GetProperty("approvalRouteName").GetString());
        Assert.Equal(route.AllowSelfApproval, quote.GetProperty("allowSelfApproval").GetBoolean());
        Assert.Equal(route.Steps, quote.GetProperty("steps").EnumerateArray().Select(s =>
            new ProjectApprover(s.GetProperty("label").GetString()!, s.GetProperty("userId").GetGuid())));
    }
    private static async Task<JsonElement> Draft(Session s, Guid id, JsonElement p, params SalesQuotePartnerInput[] partners)
    {
        var index = Quotes(p).GetArrayLength();
        p = await Send(s.Client, $"/api/sales-projects/{id}/quotes", new SalesVersionInput(Version(p)));
        AssertDraft(Quotes(p)[index]);
        return await Send(s.Client, QuotePath(p, index), new SalesQuoteInput(Version(p), "含税报价", new("discount", 0, 0, 0, 0, new(0.5m, 1, 1)),
            ["售前支持"], partners.Length, [.. partners],
            [new(1, "设备", "gateway", "产品", "标准", 2, "套", 8, 12.35m, 24.70m, "13%", "含配件")]), true);
    }

    private static async Task<JsonElement> ApproveAndAdvance(HttpClient client, HttpClient first, HttpClient second,
        JsonElement draft, long approvalVersion, int index = 0)
    {
        var path = $"/api/sales-projects/{draft.GetProperty("id").GetGuid()}";
        var quote = QuotePath(draft, index);
        var submitted = await Send(client, quote + "/submit", new SalesQuoteSubmitInput(Version(draft), approvalVersion));
        var reviewed = await Send(first, quote + "/decision", new SalesDecisionInput(Version(submitted), 0, true, "初审通过"));
        var approved = await Send(second, quote + "/decision", new SalesDecisionInput(Version(reviewed), 1, true, "终审通过"));
        Assert.Equal(4, approved.GetProperty("stage").GetInt32());
        Assert.True(approved.GetProperty("stageReady").GetBoolean());
        return await Send(client, path + "/advance", new SalesVersionInput(Version(approved)));
    }

    [Fact]
    public async Task ProjectChoicesAreScopedAndMinimalAndOrderedSnapshotsSurviveRenameAndDeletion()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var other = await Input(sales);
        var disabled = await Login(Role.User); using var disabledClient = disabled.Client;
        await using (var scope = factory.Services.CreateAsyncScope()) {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Users.Where(u => u.Id == disabled.UserId).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsDisabled, true), Token);
            db.CustomerContacts.AddRange(Enumerable.Range(1, 30).Select(i => new CustomerContact {
                CustomerId = input.CustomerId, Name = $"联系人{i}", Phones = ["13800138000"] }));
            await db.SaveChangesAsync(Token);
        }
        var contacts = await Read(client, $"/api/sales-projects/contacts?customerId={input.CustomerId}");
        Assert.Equal(31, contacts.GetArrayLength());
        Assert.All(contacts.EnumerateArray(), item => Assert.Equal(new[] { "id", "name", "position" }, item.EnumerateObject().Select(f => f.Name).Order()));
        var contactId = Assert.Single(input.ContactIds);
        var contact = Assert.Single(contacts.EnumerateArray(), c => c.GetProperty("id").GetGuid() == contactId);
        Assert.Equal("张工", contact.GetProperty("name").GetString());
        Assert.Equal("采购", contact.GetProperty("position").GetString());
        Assert.DoesNotContain(contacts.EnumerateArray(), c => c.GetProperty("id").GetGuid() == other.ContactIds[0]);
        var replacement = contacts.EnumerateArray().First(c => c.GetProperty("position").ValueKind == JsonValueKind.Null);
        var secondContact = (Id: replacement.GetProperty("id").GetGuid(), Name: replacement.GetProperty("name").GetString()!);

        const string root = "/api/sales-projects";
        Assert.True((await Read(client, root + "/metadata")).GetProperty("canReadChannels").GetBoolean());
        var choices = $"{root}/channels?customerId={input.CustomerId}";
        await LinkChannels(client, other.CustomerId);
        Assert.Empty(ChannelOptions(await Read(client, choices)));
        var channels = await LinkChannels(client, input.CustomerId, 2);
        Assert.Equal(channels.OrderBy(c => c.Id), ChannelOptions(await Read(client, choices)).OrderBy(c => c.Id));
        var (first, second) = (channels[0], channels[1]);
        await BadRequest(client, root, input with { Name = " " });
        await BadRequest(client, root, input with { CustomerId = Guid.Empty });
        await BadRequest(client, root, input with { OwnerId = disabled.UserId });
        await BadRequest(client, root, new { input.Name, input.CustomerId, input.ContactIds, input.OwnerId, input.OpportunityAmount, input.EstimatedGrossProfit,
            input.ProjectStatus, input.ProjectType, input.ExpectedSigningDate, requirement = "不允许预填" });
        var selected = input with { ContactIds = [secondContact.Id, contactId], ChannelIds = [second.Id, first.Id] };
        var id = (await Send(client, root, selected)).GetProperty("id").GetGuid();
        using var deleted = await client.DeleteAsync($"/api/customers/{input.CustomerId}/contacts/{contactId}", Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await BadRequest(client, root, input);
        var renamedContact = (secondContact.Id, Name: "新姓名");
        await Send(client, $"/api/customers/{input.CustomerId}/contacts/{secondContact.Id}",
            new CustomerContactInput(renamedContact.Name, ["13800138000"]), true);
        var renamed = first with { FullName = first.FullName + "更名" };
        await Send(client, $"/api/channels/{first.Id}", new ChannelInput(renamed.FullName, "Core"), true);
        using var removed = await client.DeleteAsync($"/api/channels/{second.Id}", Token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.Equal([renamed], ChannelOptions(await Read(client, choices)));
        var p = await Detail(sales, id);
        AssertRequirements(p, "", "");
        var list = await Read(client, $"{root}?search={p.GetProperty("code").GetString()}");
        foreach (var item in new[] { p, Assert.Single(list.GetProperty("items").EnumerateArray()) }) {
            AssertLinks(item, [secondContact, (contactId, "张工")], [second, first]);
            AssertProjectFields(item, input);
        }
        var basic = $"{root}/{id}/basic";
        var updated = input with { ContactIds = [secondContact.Id] };
        await BadRequest(client, basic, new SalesProjectEdit(Version(p), input), true);
        await BadRequest(client, basic, new SalesProjectEdit(Version(p), updated with { ChannelIds = selected.ChannelIds }), true);
        p = await Send(client, basic, new SalesProjectEdit(Version(p), updated), true);
        AssertLinks(p, [renamedContact], [second, first]);
        p = await Send(client, basic, new SalesProjectEdit(Version(p), updated with { ChannelIds = [first.Id] }), true);
        AssertLinks(p, [renamedContact], [renamed]);
    }

    [Fact]
    public async Task CreationAndEditsKeepSubmittedOrderAndDistinguishOmittedChannelsFromClearing()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = await Input(sales);
        var extra = await Send(client, $"/api/customers/{input.CustomerId}/contacts", new CustomerContactInput("李工", ["13800138001"]));
        var (zhang, li) = (input.ContactIds[0], extra.GetProperty("id").GetGuid());
        var channels = await LinkChannels(client, input.CustomerId, 2);
        var (first, second) = (channels[0], channels[1]);
        var selected = input with { ContactIds = [li, zhang], ChannelIds = [second.Id, first.Id] };

        var omitted = JsonSerializer.SerializeToNode(selected, ProjectJson.Options)!.AsObject();
        Assert.True(omitted.Remove("channelIds"));
        var id = (await Send(client, root, omitted)).GetProperty("id").GetGuid();
        var basic = $"{root}/{id}/basic";
        var p = await Detail(sales, id);
        AssertLinks(p, [(li, "李工"), (zhang, "张工")], []);
        var changed = selected with { ContactIds = [zhang, li] };
        p = await Send(client, basic, new SalesProjectEdit(Version(p), changed), true);
        AssertLinks(p, [(zhang, "张工"), (li, "李工")], [second, first]);
        p = await Send(client, basic, new { version = Version(p), input = omitted }, true);
        AssertLinks(p, [(li, "李工"), (zhang, "张工")], [second, first]);
        p = await Send(client, basic, new SalesProjectEdit(Version(p), input with { ChannelIds = [first.Id, second.Id] }), true);
        AssertLinks(p, [(zhang, "张工")], [first, second]);
        p = await Send(client, basic, new SalesProjectEdit(Version(p), input with { ChannelIds = null }), true);
        AssertLinks(p, [(zhang, "张工")], [first, second]);
        p = await Send(client, basic, new SalesProjectEdit(Version(p), input with { ChannelIds = [] }), true);
        AssertLinks(await Detail(sales, id), [(zhang, "张工")], []);
        p = await Send(client, basic, new SalesProjectEdit(Version(p), selected), true);
        var other = await Input(sales);
        await BadRequest(client, basic, new SalesProjectEdit(Version(p), other with { ChannelIds = selected.ChannelIds }), true);
        await Send(client, basic, new SalesProjectEdit(Version(p), other), true);
        AssertLinks(await Detail(sales, id), [(other.ContactIds[0], "张工")], []);
    }

    [Fact]
    public async Task UnknownProjectContactsAreAnExplicitChoiceNotADirectoryOrFollowUpContact()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var customer = await Customer(sales);
        var unknown = new SalesProjectInput("待确认联系人", customer, [], sales.UserId, 50000, 10000,
            "sprint", "initialContact", Expected, ContactsUnknown: true);
        var id = (await Send(client, root, unknown)).GetProperty("id").GetGuid();
        var path = $"{root}/{id}";
        var project = await Detail(sales, id);
        var list = await Read(client, $"{root}?customerId={customer}");
        foreach (var value in new[] { project, Assert.Single(list.GetProperty("items").EnumerateArray()) })
        {
            Assert.True(value.GetProperty("contactsUnknown").GetBoolean());
            AssertLinks(value, [], []);
        }
        Assert.Empty((await Read(client, $"{root}/contacts?customerId={customer}")).EnumerateArray());

        var known = await Input(sales, customer);
        var contactId = Assert.Single(known.ContactIds);
        var options = await Read(client, path + "/follow-up-options");
        Assert.Empty(options.GetProperty("contacts").EnumerateArray());
        await BadRequest(client, path + "/follow-ups", new SalesFollowUpInput(Version(project), BeijingToday, "不能跟进未知对象"));
        await BadRequest(client, path + "/follow-ups", new SalesFollowUpInput(Version(project), BeijingToday, "未关联的联系人", ContactIds: [contactId]));

        project = await Send(client, path + "/basic", new SalesProjectEdit(Version(project), known), true);
        Assert.False(project.GetProperty("contactsUnknown").GetBoolean());
        AssertLinks(project, [(contactId, "张工")], []);
        project = await Send(client, path + "/follow-ups", new SalesFollowUpInput(Version(project), BeijingToday, "已面谈", ContactIds: [contactId]));
        var channel = Assert.Single(await LinkChannels(client, customer));
        var person = await AddChannelContact(client, channel.Id, "渠道代表");
        project = await Send(client, path + "/basic", new SalesProjectEdit(Version(project), unknown with { ChannelIds = [channel.Id] }), true);
        Assert.True(project.GetProperty("contactsUnknown").GetBoolean());
        AssertLinks(project, [], [channel]);
        AssertJson(Assert.Single(FollowUps(project).EnumerateArray()).GetProperty("contacts"), new[] { new { id = contactId, name = "张工" } });
        Assert.Empty((await Read(client, path + "/follow-up-options")).GetProperty("contacts").EnumerateArray());
        project = await Send(client, path + "/follow-ups", new SalesFollowUpInput(Version(project), BeijingToday, "与渠道沟通",
            Channels: [new(channel.Id, [person])]));
        Assert.Equal(2, FollowUps(project).GetArrayLength());
        Assert.True((await Detail(sales, id)).GetProperty("contactsUnknown").GetBoolean());
    }

    [Fact]
    public async Task InvalidLinksNeverCreateOrEditProjects()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = await Input(sales);
        var other = await Input(sales);
        var channel = Assert.Single(await LinkChannels(client, input.CustomerId));
        var foreign = Assert.Single(await LinkChannels(client, other.CustomerId));
        var contactId = input.ContactIds[0];
        input = input with { ChannelIds = [channel.Id] };
        var id = (await Send(client, root, input)).GetProperty("id").GetGuid();
        var version = Version(await Detail(sales, id));
        async Task Reject(object invalid)
        {
            await BadRequest(client, root, invalid);
            await BadRequest(client, $"{root}/{id}/basic", new { version, input = invalid }, true);
        }
        var missing = JsonSerializer.SerializeToNode(input, ProjectJson.Options)!.AsObject();
        Assert.True(missing.Remove("contactIds"));
        await Reject(missing);
        missing["contactsUnknown"] = true;
        await Reject(missing);
        missing.Remove("contactsUnknown");
        missing["contactId"] = contactId;
        await Reject(missing);
        missing["contactIds"] = new JsonArray(contactId);
        await Reject(missing);
        await Reject(input with { ContactIds = null! });
        await Reject(input with { ContactIds = [] });
        await Reject(input with { ContactsUnknown = true });
        await Reject(input with { ContactsUnknown = true, ContactIds = null! });
        await Reject(input with { ContactsUnknown = true, ContactIds = [Guid.Empty] });
        foreach (var invalid in new[] { Guid.Empty, Guid.NewGuid(), contactId, other.ContactIds[0] })
            await Reject(input with { ContactIds = [contactId, invalid] });
        foreach (var invalid in new[] { Guid.Empty, Guid.NewGuid(), channel.Id, foreign.Id })
            await Reject(input with { ChannelIds = [channel.Id, invalid] });
        foreach (var field in new[] { "contactIds", "channelIds" }) {
            var malformed = JsonSerializer.SerializeToNode(input, ProjectJson.Options)!.AsObject();
            malformed[field] = new JsonArray("not-a-guid");
            await Reject(malformed);
        }
        var saved = await Detail(sales, id);
        Assert.Equal(version, Version(saved));
        AssertLinks(saved, [(contactId, "张工")], [channel]);
        Assert.Equal(1, (await Read(client, $"{root}?customerId={input.CustomerId}")).GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task RevokingChannelAccessHidesSnapshotsAndPreventsWritesWithoutClearingExistingLinks()
    {
        var admin = await Login(); using var a = admin.Client;
        var sales = await Login(Role.User); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = (await Input(admin)) with { OwnerId = sales.UserId };
        var channel = Assert.Single(await LinkChannels(a, input.CustomerId));
        var selected = input with { ChannelIds = [channel.Id] };
        var choices = $"{root}/channels?customerId={input.CustomerId}";
        var roleId = await GrantAccess(admin, PermissionCatalog.ChannelsAccess, sales);
        using var noProjects = await client.GetAsync(choices, Token);
        Assert.Equal(HttpStatusCode.Forbidden, noProjects.StatusCode);
        await GrantProjectAccess(admin, sales);
        Assert.True((await Read(client, root + "/metadata")).GetProperty("canReadChannels").GetBoolean());
        Assert.Equal([channel], ChannelOptions(await Read(client, choices)));
        var id = (await Send(client, root, selected)).GetProperty("id").GetGuid();
        var contact = (input.ContactIds[0], "张工");
        var listPath = $"{root}?customerId={input.CustomerId}";
        var visible = await Read(client, listPath);
        AssertLinks(Assert.Single(visible.GetProperty("items").EnumerateArray()), [contact], [channel]);
        AssertLinks(await Detail(sales, id), [contact], [channel]);
        var channelContact = await AddChannelContact(a, channel.Id, "ChannelRep");
        var optionsPath = $"{root}/{id}/follow-up-options";
        var followPath = $"{root}/{id}/follow-ups";
        var options = await Read(client, optionsPath);
        var target = Assert.Single(options.GetProperty("channels").EnumerateArray());
        AssertJson(target, new { channel.Id, channel.FullName,
            contacts = new[] { new { id = channelContact, name = "ChannelRep", position = (string?)null } } });
        var follow = new SalesFollowUpInput(Version(options), Expected, "联合沟通", ContactIds: input.ContactIds,
            Channels: [new(channel.Id, [channelContact])]);
        var recorded = await Send(client, followPath, follow);
        var original = Assert.Single(FollowUps(recorded).EnumerateArray());
        Assert.Single(original.GetProperty("channels").EnumerateArray());

        using var revoke = await a.DeleteAsync($"/api/admin/roles/users/{sales.UserId}/{roleId}", Token);
        revoke.EnsureSuccessStatusCode();
        Assert.False((await Read(client, root + "/metadata")).GetProperty("canReadChannels").GetBoolean());
        using var denied = await client.GetAsync(choices, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        var contacts = await Read(client, $"{root}/contacts?customerId={input.CustomerId}");
        Assert.Equal(input.ContactIds[0], Assert.Single(contacts.EnumerateArray()).GetProperty("id").GetGuid());
        var p = await Detail(sales, id);
        var list = await Read(client, listPath);
        var hidden = await Read(client, optionsPath);
        AssertJson(hidden, new { version = Version(recorded), contacts = new[] { new { id = input.ContactIds[0], name = "张工", position = "采购" } },
            channels = (object?)null });
        void AssertNoChannelDetails(string body)
        {
            Assert.DoesNotContain(channel.Id.ToString(), body);
            Assert.DoesNotContain(channel.FullName, body);
            Assert.DoesNotContain(channelContact.ToString(), body);
            Assert.DoesNotContain("ChannelRep", body);
        }
        using var rejected = await client.PostAsJsonAsync(followPath, follow with { Version = Version(hidden) }, Token);
        Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);
        AssertNoChannelDetails(await rejected.Content.ReadAsStringAsync(Token));
        var appended = await Send(client, followPath, follow with { Version = Version(hidden), Channels = [], Content = "仅联系客户" });
        foreach (var item in new[] { p, appended, Assert.Single(list.GetProperty("items").EnumerateArray()) }) {
            AssertLinks(item, [contact], null);
            AssertNoChannelDetails(item.GetRawText());
        }
        Assert.Equal(JsonValueKind.Null, Assert.Single(FollowUps(p).EnumerateArray()).GetProperty("channels").ValueKind);
        Assert.All(FollowUps(appended).EnumerateArray(), entry => {
            Assert.Equal(JsonValueKind.Null, entry.GetProperty("channels").ValueKind);
            Assert.True(JsonElement.DeepEquals(original.GetProperty("contacts"), entry.GetProperty("contacts")));
        });
        p = appended;
        var basic = $"{root}/{id}/basic";
        using var create = await client.PostAsJsonAsync(root, selected, Token);
        using var edit = await client.PutAsJsonAsync(basic, new SalesProjectEdit(Version(p), selected), Token);
        Assert.Equal(HttpStatusCode.Forbidden, create.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, edit.StatusCode);
        foreach (var update in new[] { input with { Name = "更新名称" }, input with { Name = "再次更新", ChannelIds = [] } }) {
            p = await Send(client, basic, new SalesProjectEdit(Version(p), update), true);
            AssertLinks(p, [contact], null);
            var saved = await Detail(admin, id);
            Assert.Equal(update.Name, saved.GetProperty("name").GetString());
            AssertLinks(saved, [contact], [channel]);
            Assert.Collection(FollowUps(saved).EnumerateArray(),
                entry => Assert.Empty(entry.GetProperty("channels").EnumerateArray()),
                entry => Assert.True(JsonElement.DeepEquals(original, entry)));
        }
    }

    [Fact]
    public async Task ProjectStatusTypeAndSigningDateAreRequiredOnCreateAndEdit()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = (await Input(sales)) with {
            ProjectStatus = "committed", ProjectType = "other", ExpectedSigningDate = Expected, OpportunityAmount = 150000.09m };
        var id = (await Send(client, root, input)).GetProperty("id").GetGuid();
        var p = await Detail(sales, id);
        var list = await Read(client, $"{root}?search={p.GetProperty("code").GetString()}");
        foreach (var item in new[] { p, Assert.Single(list.GetProperty("items").EnumerateArray()) }) {
            AssertProjectFields(item, input);
            AssertLinks(item, [(input.ContactIds[0], "张工")], []);
            AssertStagePath(item, 1, 2, 3, 4, 5, 6);
        }

        var path = $"{root}/{id}/basic";
        async Task Reject(object invalid)
        {
            await BadRequest(client, root, invalid);
            await BadRequest(client, path, new { version = Version(p), input = invalid }, true);
        }
        foreach (var field in new[] { "projectStatus", "projectType", "expectedSigningDate" }) {
            var invalid = JsonSerializer.SerializeToNode(input, ProjectJson.Options)!.AsObject();
            Assert.True(invalid.Remove(field));
            await Reject(invalid);
            invalid[field] = null;
            await Reject(invalid);
        }
        foreach (var invalid in new[] { input with { ProjectStatus = "won" }, input with { ProjectType = "Renewal" },
            input with { ProjectStatus = " " }, input with { ProjectType = "" },
            input with { ExpectedSigningDate = DateOnly.MinValue }, input with { ExpectedSigningDate = DateOnly.MaxValue } })
            await Reject(invalid);
        await Reject(new { input.Name, input.CustomerId, input.ContactIds, input.OwnerId, input.OpportunityAmount, input.EstimatedGrossProfit,
            input.ProjectStatus, input.ProjectType, input.ExpectedSigningDate, expectedDate = Expected });
        AssertProjectFields(await Detail(sales, id), input);
        p = await Send(client, $"{root}/{id}/stage", FirstStage(Version(p)), true);
        AssertAllowedTypes(p, "initialContact", "other", "under100k", "renewal");
        var changed = input with { ProjectStatus = "sprint", ProjectType = "under100k", ExpectedSigningDate = Expected.AddDays(7) };
        var edit = new SalesProjectEdit(Version(p), changed);
        p = await Send(client, path, edit, true);
        AssertProjectFields(p, changed);
        Assert.Equal(1, p.GetProperty("stage").GetInt32());
        Assert.Equal("open", p.GetProperty("result").GetString());
        using var stale = await client.PutAsJsonAsync(path, edit with { Input = input }, Token);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        p = await Detail(sales, id);
        AssertProjectFields(p, changed);
        AssertStagePath(p, 1, 4, 6);
        p = await Send(client, path, new SalesProjectEdit(Version(p), input), true);
        AssertStagePath(p, 1, 2, 3, 4, 5, 6);
    }

    [Fact]
    public async Task ProjectFlagsDefaultToFalseAndLowRiskRequiresSprintOnCreateAndEdit()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = await Input(sales);
        var omitted = new { input.Name, input.CustomerId, input.ContactIds, input.OwnerId, input.OpportunityAmount, input.EstimatedGrossProfit,
            input.ProjectStatus, input.ProjectType, input.ExpectedSigningDate };
        var plainId = (await Send(client, root, omitted)).GetProperty("id").GetGuid();
        AssertProjectFields(await Detail(sales, plainId), input);

        var both = input with { IsImportant = true, IsLowRisk = true };
        var id = (await Send(client, root, both)).GetProperty("id").GetGuid();
        var p = await Detail(sales, id);
        AssertProjectFields(p, both);
        var list = await Read(client, $"{root}?search={p.GetProperty("code").GetString()}");
        AssertProjectFields(Assert.Single(list.GetProperty("items").EnumerateArray()), both);

        var path = $"{root}/{id}/basic";
        async Task Reject(object invalid)
        {
            await BadRequest(client, root, invalid);
            await BadRequest(client, path, new { version = Version(p), input = invalid }, true);
        }
        foreach (var status in new[] { "committed", "highRisk" })
            await Reject(both with { ProjectStatus = status });
        foreach (var field in new[] { "isImportant", "isLowRisk" }) {
            var invalid = JsonSerializer.SerializeToNode(input, ProjectJson.Options)!.AsObject();
            invalid[field] = "true";
            await Reject(invalid);
            invalid[field] = null;
            await Reject(invalid);
        }
        AssertProjectFields(await Detail(sales, id), both);
        var important = input with { ProjectStatus = "highRisk", IsImportant = true };
        p = await Send(client, path, new SalesProjectEdit(Version(p), important), true);
        AssertProjectFields(p, important);
        var lowRisk = input with { IsLowRisk = true };
        p = await Send(client, path, new SalesProjectEdit(Version(p), lowRisk), true);
        AssertProjectFields(p, lowRisk);
        await Send(client, path, new { version = Version(p), input = omitted }, true);
        AssertProjectFields(await Detail(sales, id), input);
    }

    [Fact]
    public async Task OpportunityAmountRequiresPositiveYuanWithAtMostTwoDecimalsOnCreateAndEdit()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = await Input(sales);
        const decimal maximum = 9_999_999_999.99m;
        var id = (await Send(client, root, input with { OpportunityAmount = maximum })).GetProperty("id").GetGuid();
        var project = await Detail(sales, id);
        Assert.Equal(maximum, project.GetProperty("opportunityAmount").GetDecimal());
        var list = await Read(client, $"{root}?search={project.GetProperty("code").GetString()}");
        Assert.Equal(maximum, Assert.Single(list.GetProperty("items").EnumerateArray()).GetProperty("opportunityAmount").GetDecimal());

        var path = $"{root}/{id}/basic";
        async Task Reject(object invalid)
        {
            await BadRequest(client, root, invalid);
            await BadRequest(client, path, new { version = Version(project), input = invalid }, true);
        }
        await Reject(new { input.Name, input.CustomerId, input.ContactIds, input.OwnerId, input.EstimatedGrossProfit,
            input.ProjectStatus, input.ProjectType, input.ExpectedSigningDate });
        foreach (var opportunityAmount in new object?[] { null, "", "1", "1.23", 0, -1, 0.009m, 1.230m, 1.239m, maximum + 0.01m })
            await Reject(new { input.Name, input.CustomerId, input.ContactIds, input.OwnerId, input.EstimatedGrossProfit,
                input.ProjectStatus, input.ProjectType, input.ExpectedSigningDate, opportunityAmount });
        Assert.Equal(maximum, (await Detail(sales, id)).GetProperty("opportunityAmount").GetDecimal());
        var minimum = input with { OpportunityAmount = 0.01m, EstimatedGrossProfit = 0.01m };
        await Send(client, path, new SalesProjectEdit(Version(project), minimum), true);
        Assert.Equal(0.01m, (await Detail(sales, id)).GetProperty("opportunityAmount").GetDecimal());
    }

    [Fact]
    public async Task EstimatedGrossProfitIsRequiredInFenAndCannotExceedTheSubmittedOpportunity()
    {
        var sales = await Login(); using var client = sales.Client;
        const string root = "/api/sales-projects";
        var input = (await Input(sales)) with { OpportunityAmount = 12.34m, EstimatedGrossProfit = 12.34m };
        var id = (await Send(client, root, input)).GetProperty("id").GetGuid();
        var project = await Detail(sales, id);
        AssertProjectFields(project, input);
        Assert.False(project.GetProperty("stageReady").GetBoolean());
        var path = $"{root}/{id}/basic";
        async Task Reject(object invalid)
        {
            await BadRequest(client, root, invalid);
            await BadRequest(client, path, new { version = Version(project), input = invalid }, true);
        }
        var body = JsonSerializer.SerializeToNode(input, ProjectJson.Options)!.AsObject();
        Assert.True(body.Remove("estimatedGrossProfit"));
        await Reject(body);
        foreach (var value in new object?[] { null, "", "1.23", -1, 0, 0.009m, 1.230m, 1.239m, 12.35m }) {
            body["estimatedGrossProfit"] = JsonSerializer.SerializeToNode(value);
            await Reject(body);
        }
        body["estimatedGrossProfit"] = 1.23m;
        body["estimatedGrossProfitRate"] = 10;
        await Reject(body);
        await Reject(input with { OpportunityAmount = 12.33m });
        AssertProjectFields(await Detail(sales, id), input);
        var changed = input with { EstimatedGrossProfit = 0.01m };
        AssertProjectFields(await Send(client, path, new SalesProjectEdit(Version(project), changed), true), changed);
        var list = await Read(client, $"{root}?customerId={input.CustomerId}");
        AssertProjectFields(Assert.Single(list.GetProperty("items").EnumerateArray()), changed);
    }

    [Fact]
    public async Task AnalysisUsesProjectPermissionsAndItsOwnVersionAndReturnsOnlyAShortProjectEvent()
    {
        var admin = await Login(); var owner = await Login(Role.User); var viewer = await Login(Role.User);
        using var a = admin.Client; using var client = owner.Client; using var other = viewer.Client;
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var id = (await Send(a, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}/analysis";
        foreach (var suffix in new[] { "", "/history", "/archives/1" }) {
            using var denied = await other.GetAsync(path + suffix, Token);
            Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        }
        await GrantProjectAccess(admin, owner, viewer);
        var project = await Detail(owner, id);
        var initial = await Read(client, path);
        Assert.Equal(id, initial.GetProperty("projectId").GetGuid());
        Assert.Equal(0, Version(initial));
        Assert.True(initial.GetProperty("canEdit").GetBoolean());
        Assert.False(initial.GetProperty("closed").GetBoolean());
        Assert.Null(initial.GetProperty("updatedAt").GetString());
        Assert.Null(initial.GetProperty("updatedByName").GetString());
        Assert.Empty(initial.GetProperty("items").EnumerateObject());

        var request = new SalesAnalysisInput(0, new() { ["coach"] = new("  内部支持人  ", true),
            ["decisionChain"] = new("待确认", false), ["nextPlan"] = new("", false) });
        var first = await Send(client, path, new { request.Version, request.Items }, true);
        Assert.Equal(1, Version(first));
        Assert.Empty((await Read(other, path + "/history")).GetProperty("archives").EnumerateArray());
        var entry = first.GetProperty("event");
        Assert.Equal("analysis", entry.GetProperty("type").GetString());
        Assert.Equal("更新项目分析", entry.GetProperty("description").GetString());
        Assert.Equal(owner.UserId, entry.GetProperty("userId").GetGuid());
        Assert.Equal(first.GetProperty("updatedAt").GetDateTimeOffset().ToUnixTimeMilliseconds(), entry.GetProperty("time").GetInt64());
        Assert.Equal(project.GetProperty("ownerName").GetString(), first.GetProperty("updatedByName").GetString());
        var items = first.GetProperty("items");
        var coach = items.GetProperty("coach");
        Assert.Equal("内部支持人", coach.GetProperty("text").GetString());
        Assert.True(coach.GetProperty("achieved").GetBoolean());
        Assert.Equal(first.GetProperty("updatedAt").GetString(), coach.GetProperty("updatedAt").GetString());
        Assert.Equal(first.GetProperty("updatedByName").GetString(), coach.GetProperty("updatedByName").GetString());
        Assert.False(items.TryGetProperty("nextPlan", out _));
        var visible = await Read(other, path);
        Assert.False(visible.GetProperty("canEdit").GetBoolean());
        Assert.False(visible.TryGetProperty("event", out _));
        Assert.True(JsonElement.DeepEquals(items, visible.GetProperty("items")));
        using var forbidden = await other.PutAsJsonAsync(path, new SalesAnalysisInput(1, []), Token);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        await ExpectStatus(other, HttpMethod.Put, path, request with { Version = 1, Archive = true }, HttpStatusCode.Forbidden);

        // The only difference in the entire project (including version and updatedAt) must be this event.
        var expected = JsonNode.Parse(project.GetRawText())!;
        expected["content"]!["events"]!.AsArray().Add(JsonNode.Parse(entry.GetRawText()));
        Assert.True(JsonNode.DeepEquals(expected, JsonNode.Parse((await Detail(owner, id)).GetRawText())));
        // A stage save using the original version must not erase the event or invalidate the analysis draft.
        var stage = await Send(client, $"/api/sales-projects/{id}/stage", FirstStage(Version(project)), true);
        Assert.True(JsonElement.DeepEquals(entry, stage.GetProperty("content").GetProperty("events")[1]));
        request.Items["decisionChain"] = new("已确认", true);
        var revised = await Send(a, path, request with { Version = 1 }, true);
        Assert.Equal(2, Version(revised));
        Assert.True(JsonElement.DeepEquals(coach, revised.GetProperty("items").GetProperty("coach")));
        Assert.Equal(admin.UserId, revised.GetProperty("event").GetProperty("userId").GetGuid());
        Assert.Equal(revised.GetProperty("event").GetProperty("userName").GetString(),
            revised.GetProperty("items").GetProperty("decisionChain").GetProperty("updatedByName").GetString());
        var cleared = await Send(client, path, new SalesAnalysisInput(2, []), true);
        Assert.Empty(cleared.GetProperty("items").EnumerateObject());
        using var stale = await a.PutAsJsonAsync(path, request, Token);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        var latest = await Read(client, path);
        Assert.Equal(3, Version(latest));
        Assert.Empty(latest.GetProperty("items").EnumerateObject());
        Assert.Equal(Version(stage), Version(await Detail(owner, id)));
    }

    [Fact]
    public async Task AnalysisArchivesPreserveSavedItemsNameStageAndVersionAcrossOrdinarySaves()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var id = (await Send(client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var project = await Detail(sales, id);
        var path = $"/api/sales-projects/{id}/analysis";
        var request = new SalesAnalysisInput(0, new() {
            ["needs"] = new("需求已确认", true), ["strategy"] = new("  先试点  ", false), ["nextPlan"] = new("提交清单", true)
        }, Archive: true);
        await BadRequest(client, path, request with { Items = [] }, true);
        await BadRequest(client, path, request with { Items = new() { ["needs"] = new("  ", false) } }, true);
        var first = await Send(client, path, request, true);
        var entry = first.GetProperty("event");
        var time = entry.GetProperty("time").GetInt64();
        var userName = entry.GetProperty("userName").GetString();
        var updated = await Detail(sales, id);
        Assert.Equal(Version(project), Version(updated));
        Assert.Equal(project.GetProperty("updatedAt").GetInt64(), updated.GetProperty("updatedAt").GetInt64());
        Assert.True(JsonElement.DeepEquals(first.GetProperty("items"), (await Read(client, path)).GetProperty("items")));
        await Send(client, path, new SalesAnalysisInput(1, []), true);
        var renamed = await Send(client, $"/api/sales-projects/{id}/basic",
            new SalesProjectEdit(Version(project), input with { Name = "二期工程" }), true);
        var priced = await Draft(sales, id, renamed);
        var stage = await Send(client, $"/api/sales-projects/{id}/stage", FirstStage(Version(priced)), true);
        await Send(client, $"/api/sales-projects/{id}/advance", new SalesVersionInput(Version(stage)));
        var third = await Send(client, path, new SalesAnalysisInput(2, new() { ["risks"] = new("交付延期", false) }, true), true);
        Assert.Equal(3, Version(third));
        var history = await Read(client, path + "/history");
        var archives = history.GetProperty("archives");
        Assert.Equal([3L, 1L], archives.EnumerateArray().Select(Version));
        AssertJson(archives[1], new { version = 1, time, goals = new[] { "needs", "nextPlan" } });
        AssertJson(archives[0], new { version = 3, time = third.GetProperty("event").GetProperty("time"), goals = Array.Empty<string>() });
        Assert.Equal(2, (await Read(client, path + "/archives/3")).GetProperty("stage").GetInt32());
        AssertJson(await Read(client, path + "/archives/1"), new {
            projectId = id, version = 1, time, userName, stage = 1, input.Name, items = first.GetProperty("items")
        });
        using var missing = await client.GetAsync(path + "/archives/2", Token);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        var list = await Read(client, $"/api/sales-projects?customerId={input.CustomerId}");
        Assert.Equal(2, Assert.Single(list.GetProperty("items").EnumerateArray()).GetProperty("analysisCount").GetInt32());
    }

    [Fact]
    public async Task AnalysisHistoryDoesNotMixProjectsOfTheSameCustomer()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var id = (await Send(client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var other = (await Send(client, "/api/sales-projects", input with { Name = "其他项目" })).GetProperty("id").GetGuid();
        await Send(client, $"/api/sales-projects/{other}/analysis", new SalesAnalysisInput(0, new() {
            ["needs"] = new("其他项目的需求", true)
        }, Archive: true), true);
        AssertJson(await Read(client, $"/api/sales-projects/{id}/analysis/history"), new { archives = Array.Empty<object>() });
        using var missing = await client.GetAsync($"/api/sales-projects/{id}/analysis/archives/1", Token);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task AnalysisRejectsInvalidReplacementsAndSerializesConcurrentFirstWrites()
    {
        var sales = await Login(); using var client = sales.Client;
        var id = (await Send(client, "/api/sales-projects", await Input(sales))).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}/analysis";
        var input = new SalesAnalysisInput(0, new() { ["needs"] = new("现状", false) }, Archive: true);
        await BadRequest(client, path, new { input.Version }, true);
        await BadRequest(client, path, new { input.Version, items = (object?)null }, true);
        await BadRequest(client, path, new { input.Items }, true);
        await BadRequest(client, path, new { input.Version, items = new { needs = new { text = "未提交达成状态" } } }, true);
        await BadRequest(client, path, new { input.Version, items = new { needs = new { text = "伪造", achieved = true, updatedByName = "他人" } } }, true);
        await BadRequest(client, path, input with { Items = new() { ["other"] = new("", false) } }, true);
        await BadRequest(client, path, input with { Items = new() { ["coach"] = new(" \t", true) } }, true);
        await BadRequest(client, path, input with { Items = new() { ["needs"] = new(new string('需', 4001), false) } }, true);
        var alternate = input with { Items = new() { ["strategy"] = new("另一方案", true) } };
        var writes = await Task.WhenAll(client.PutAsJsonAsync(path, input, Token), client.PutAsJsonAsync(path, alternate, Token));
        using var accepted = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.Conflict);
        var winner = await accepted.Content.ReadFromJsonAsync<JsonElement>(Token);
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await BadRequest(client, path, input with { Version = 1 }, true);
        var archives = (await Read(client, path + "/history")).GetProperty("archives");
        Assert.Equal(1, Version(Assert.Single(archives.EnumerateArray())));
        var saved = await Read(client, path);
        Assert.Equal(1, Version(saved));
        Assert.True(JsonElement.DeepEquals(winner.GetProperty("items"), saved.GetProperty("items")));
        var events = (await Detail(sales, id)).GetProperty("content").GetProperty("events");
        Assert.True(JsonElement.DeepEquals(winner.GetProperty("event"), Assert.Single(events.EnumerateArray().Skip(1))));
    }

    [Fact]
    public async Task AnalysisRechecksCompletionAfterWaitingForTheProjectLock()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var approvalVersion = await Configure(sales, first, second);
        var bidding = await ApproveAndAdvance(client, c1, c2, draft, approvalVersion);
        var root = $"/api/sales-projects/{id}";
        bidding = await Send(client, root + "/stage", FilledStage(Version(bidding), 5), true);
        var closing = await AdvanceToClosing(client, root, bidding);
        var ready = await Send(client, root + "/stage", await WinningInput(closing), true);
        AssertClosing(ready, true);
        var path = root + "/analysis";
        var initial = await Send(client, path, new SalesAnalysisInput(0, new() { ["risks"] = new("保留分析", false) }), true);
        Assert.False(initial.GetProperty("closed").GetBoolean());
        Assert.True(initial.GetProperty("canEdit").GetBoolean());
        var updated = await Detail(sales, id);
        Assert.Equal(Version(ready), Version(updated));
        Assert.True(JsonElement.DeepEquals(Quotes(ready), Quotes(updated)));
        Assert.True(JsonElement.DeepEquals(initial.GetProperty("event"), updated.GetProperty("content").GetProperty("events").EnumerateArray().Last()));

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(Token);
        var project = await db.SalesProjects.SingleAsync(p => p.Id == id, Token);
        var content = project.Read();
        var fields = content.Stages[6].Fields;
        project.Stage = 7; project.Result = fields["项目结果"]; project.Version++;
        project.UpdatedAt = DateTimeOffset.UtcNow;
        project.CompletedDate = BeijingToday;
        content.CompletedBy = sales.UserId;
        db.Add(new SalesProjectOrder { OrderId = Assert.Single(content.Stages[6].SalesOrderIds!), ProjectId = project.Id,
            LinkedAt = project.UpdatedAt, LinkedBy = sales.UserId });
        content.Stages[6].SalesOrderIds = null;
        content.Events.Add(new(project.UpdatedAt, sales.UserId, "销售", "complete", "项目完结：赢单"));
        project.Write(content);
        await db.SaveChangesAsync(Token);
        var pending = client.PutAsJsonAsync(path, new SalesAnalysisInput(1, new() { ["risks"] = new("修改风险", true) }, true), Token);
        await WaitForBlockedRequest(db, pending);
        await tx.CommitAsync(Token);
        using var rejected = await pending;
        Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);
        var closed = await Read(client, path);
        Assert.Empty((await Read(client, path + "/history")).GetProperty("archives").EnumerateArray());
        Assert.True(closed.GetProperty("closed").GetBoolean());
        Assert.False(closed.GetProperty("canEdit").GetBoolean());
        Assert.Equal(1, Version(closed));
        Assert.True(JsonElement.DeepEquals(initial.GetProperty("items"), closed.GetProperty("items")));
        Assert.Equal(project.Content, await db.SalesProjects.Where(p => p.Id == id).Select(p => p.Content).SingleAsync(Token));
    }

    [Fact]
    public async Task FollowUpsPersistInDateThenEntryOrderWithoutChangingStage()
    {
        var sales = await Login(); using var client = sales.Client;
        var project = await Input(sales);
        var contactIds = project.ContactIds;
        var id = (await Send(client, "/api/sales-projects", project)).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var stage = await Send(client, root + "/stage", FirstStage(Version(await Detail(sales, id))), true);
        var priced = await Draft(sales, id, stage);
        var before = await Send(client, root + "/advance", new SalesVersionInput(Version(priced)));
        Assert.Empty(FollowUps(before).EnumerateArray());
        var path = root + "/follow-ups";
        const string date = "2000-02-29";
        var p = await Send(client, path, new { version = Version(before), date, content = "  初次沟通\n", nextPlan = "\t发送方案  ", contactIds });
        Assert.Equal(id, p.GetProperty("id").GetGuid());
        Assert.Equal(Version(before) + 1, Version(p));
        var first = Assert.Single(FollowUps(p).EnumerateArray());
        Assert.NotEqual(Guid.Empty, first.GetProperty("id").GetGuid());
        Assert.Equal(date, first.GetProperty("date").GetString());
        Assert.Equal("初次沟通", first.GetProperty("content").GetString());
        Assert.Equal("发送方案", first.GetProperty("nextPlan").GetString());
        AssertJson(first.GetProperty("contacts"), new[] { new { id = contactIds[0], name = "张工" } });
        Assert.Empty(first.GetProperty("channels").EnumerateArray());
        Assert.Equal(sales.UserId, first.GetProperty("userId").GetGuid());
        Assert.Equal(p.GetProperty("ownerName").GetString(), first.GetProperty("userName").GetString());
        Assert.InRange(first.GetProperty("createdAt").GetInt64(), p.GetProperty("createdAt").GetInt64(), p.GetProperty("updatedAt").GetInt64());
        var previousCount = before.GetProperty("content").GetProperty("events").GetArrayLength();
        var audit = Assert.Single(p.GetProperty("content").GetProperty("events").EnumerateArray().Skip(previousCount));
        Assert.Equal("followUp", audit.GetProperty("type").GetString());
        Assert.DoesNotContain("初次沟通", audit.GetProperty("description").GetString());
        Assert.DoesNotContain("发送方案", audit.GetProperty("description").GetString());

        p = await Send(client, path, new { version = Version(p), date = "2099-01-01", content = "远期沟通", contactIds });
        p = await Send(client, path, new { version = Version(p), date, content = "再次沟通", nextPlan = (string?)null, contactIds });
        p = await Send(client, path, new { version = Version(p), date = "1999-12-31", content = "补录", nextPlan = "  ", contactIds });
        var entries = FollowUps(p).EnumerateArray().ToArray();
        Assert.Equal(new[] { "远期沟通", "再次沟通", "初次沟通", "补录" }, entries.Select(f => f.GetProperty("content").GetString()));
        Assert.Equal(new[] { "", "", "发送方案", "" }, entries.Select(f => f.GetProperty("nextPlan").GetString()));
        Assert.Distinct(entries.Select(f => f.GetProperty("id").GetGuid()));
        var saved = await Detail(sales, id);
        Assert.True(JsonElement.DeepEquals(FollowUps(p), FollowUps(saved)));
        Assert.Equal(2, saved.GetProperty("stage").GetInt32());
        AssertRequirements(saved, "升级方案", "已落实");
    }

    [Fact]
    public async Task FollowUpsSnapshotCurrentNamesInSubmittedOrderAndExcludeDeletedTargets()
    {
        var sales = await Login(); using var client = sales.Client;
        var project = await Input(sales);
        var contacts = $"/api/customers/{project.CustomerId}/contacts";
        var zhang = project.ContactIds[0];
        var li = (await Send(client, contacts, new CustomerContactInput("李工", ["13800138002"]))).GetProperty("id").GetGuid();
        var channels = await LinkChannels(client, project.CustomerId, 2);
        var (first, second) = (channels[0], channels[1]);
        var selected = project with { ContactIds = [zhang, li], ChannelIds = [first.Id, second.Id] };
        var id = (await Send(client, "/api/sales-projects", selected)).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var wang = await AddChannelContact(client, first.Id, "王工", "顾问");
        var sun = await AddChannelContact(client, first.Id, "孙工");
        var wu = await AddChannelContact(client, second.Id, "吴工");
        var options = await Read(client, root + "/follow-up-options");
        Assert.Equal(Version(await Detail(sales, id)), Version(options));
        Assert.Equal(new[] { zhang, li }.Order(), OptionIds(options.GetProperty("contacts")));
        var group = Assert.Single(options.GetProperty("channels").EnumerateArray(), c => c.GetProperty("id").GetGuid() == first.Id);
        Assert.Equal(new[] { wang, sun }.Order(), OptionIds(group.GetProperty("contacts")));

        // Names are resolved again at submission, not copied from the project or the options read.
        await Send(client, $"{contacts}/{zhang}", new CustomerContactInput("张经理", ["13800138000"], Position: "采购主管"), true);
        var renamed = first with { FullName = first.FullName + "更名" };
        await Send(client, $"/api/channels/{first.Id}", new ChannelInput(renamed.FullName, "Core"), true);
        var channelContacts = $"/api/channels/{first.Id}/contacts";
        await Send(client, $"{channelContacts}/{wang}", new CustomerContactInput("王经理", ["13800138001"], Position: "总监"), true);
        var follow = new SalesFollowUpInput(Version(options), Expected, "共同评审", ContactIds: [li, zhang],
            Channels: [new(second.Id, [wu]), new(first.Id, [sun, wang])]);
        var path = root + "/follow-ups";
        var saved = await Send(client, path, follow);
        var entry = Assert.Single(FollowUps(saved).EnumerateArray());
        AssertJson(entry.GetProperty("contacts"), new[] { new { id = li, name = "李工" }, new { id = zhang, name = "张经理" } });
        AssertJson(entry.GetProperty("channels"), new[] {
            new { second.Id, second.FullName, contacts = new[] { new { id = wu, name = "吴工" } } },
            new { renamed.Id, renamed.FullName, contacts = new[] { new { id = sun, name = "孙工" }, new { id = wang, name = "王经理" } } }
        });

        foreach (var url in new[] { $"{contacts}/{li}", $"{channelContacts}/{sun}", $"/api/channels/{second.Id}" }) {
            using var deleted = await client.DeleteAsync(url, Token);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        }
        await Send(client, $"{contacts}/{zhang}", new CustomerContactInput("张总", ["13800138000"], Position: "采购总监"), true);
        await Send(client, $"{channelContacts}/{wang}", new CustomerContactInput("王总", ["13800138001"], Position: "总经理"), true);
        AssertJson(await Read(client, root + "/follow-up-options"), new {
            version = Version(saved), contacts = new[] { new { id = zhang, name = "张总", position = "采购总监" } },
            channels = new[] { new { renamed.Id, renamed.FullName, contacts = new[] { new { id = wang, name = "王总", position = "总经理" } } } }
        });
        var current = follow with { Version = Version(saved), ContactIds = [zhang], Channels = [new(first.Id, [wang])] };
        await BadRequest(client, path, current with { ContactIds = [zhang, li] });
        await BadRequest(client, path, current with { Channels = [new(first.Id, [wang, sun])] });
        await BadRequest(client, path, current with { Channels = [new(second.Id, [wu])] });
        var refreshed = await Send(client, path, current);
        var latest = FollowUps(refreshed)[0];
        Assert.Equal("张总", latest.GetProperty("contacts")[0].GetProperty("name").GetString());
        Assert.Equal("王总", latest.GetProperty("channels")[0].GetProperty("contacts")[0].GetProperty("name").GetString());
        Assert.True(JsonElement.DeepEquals(entry, FollowUps(refreshed)[1]));
        Assert.True(JsonElement.DeepEquals(FollowUps(refreshed), FollowUps(await Detail(sales, id))));
    }

    [Fact]
    public async Task ChannelOnlyFollowUpStillBlocksCustomerUnlinkAfterProjectMovesToAnotherCustomer()
    {
        var sales = await Login(); using var client = sales.Client;
        var project = await Input(sales);
        var channel = Assert.Single(await LinkChannels(client, project.CustomerId));
        var contact = await AddChannelContact(client, channel.Id, "渠道经理");
        var id = (await Send(client, "/api/sales-projects", project with { ChannelIds = [channel.Id] })).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var version = Version(await Read(client, root + "/follow-up-options"));
        var saved = await Send(client, root + "/follow-ups", new { version, date = Expected, content = "渠道沟通",
            channels = new[] { new { channelId = channel.Id, contactIds = new[] { contact } } } });
        var entry = Assert.Single(FollowUps(saved).EnumerateArray());
        Assert.Empty(entry.GetProperty("contacts").EnumerateArray());
        AssertJson(entry.GetProperty("channels"), new[] { new { channel.Id, channel.FullName, contacts = new[] { new { id = contact, name = "渠道经理" } } } });

        // Leave only the historical project follow-up as a reference to this channel.
        var other = await Input(sales);
        var moved = await Send(client, root + "/basic", new SalesProjectEdit(Version(saved), other), true);
        Assert.Equal(other.CustomerId, moved.GetProperty("customerId").GetGuid());
        Assert.Empty(moved.GetProperty("channels").EnumerateArray());
        var channelUrl = $"/api/channels/{channel.Id}";
        using var deleted = await client.DeleteAsync($"{channelUrl}/contacts/{contact}", Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Empty((await Read(client, channelUrl + "/contacts")).GetProperty("items").EnumerateArray());
        Assert.Empty((await Read(client, $"/api/customers/{project.CustomerId}/follow-ups")).GetProperty("items").EnumerateArray());
        var renamed = channel with { FullName = channel.FullName + "更名" };
        await Send(client, channelUrl, new ChannelInput(renamed.FullName, "Core"), true);
        using var unlink = await client.PutAsJsonAsync($"/api/customers/{project.CustomerId}/channels", new { channelIds = Array.Empty<Guid>() }, Token);
        Assert.Equal(HttpStatusCode.Conflict, unlink.StatusCode);
        var conflict = (await unlink.Content.ReadFromJsonAsync<RequestResponse<JsonElement>>(Token))!;
        Assert.Equal([renamed], ChannelOptions(conflict.Data));
        Assert.Equal([renamed], ChannelOptions(await Read(client, $"/api/sales-projects/channels?customerId={project.CustomerId}")));
        Assert.True(JsonElement.DeepEquals(entry, Assert.Single(FollowUps(await Detail(sales, id)).EnumerateArray())));
    }

    [Fact]
    public async Task FollowUpsRequireCurrentProjectAndCustomerLinksAndDistinctContactsForEveryChannel()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var contact = input.ContactIds[0];
        var unselected = (await Input(sales, input.CustomerId)).ContactIds[0];
        var other = await Input(sales);
        var channels = await LinkChannels(client, input.CustomerId, 3);
        var (first, second, outside) = (channels[0], channels[1], channels[2]);
        var foreign = Assert.Single(await LinkChannels(client, other.CustomerId));
        var firstContact = await AddChannelContact(client, first.Id, "甲");
        var alternate = await AddChannelContact(client, first.Id, "乙");
        var secondContact = await AddChannelContact(client, second.Id, "丙");
        var outsideContact = await AddChannelContact(client, outside.Id, "未关联项目");
        var foreignContact = await AddChannelContact(client, foreign.Id, "其他客户渠道");

        // Historical project links can outlive the corresponding customer associations.
        var project = ProjectRow(input);
        project.ContactIds = [contact, other.ContactIds[0]];
        project.ContactNames = ["张工", "旧联系人"];
        project.ChannelIds = [first.Id, second.Id, foreign.Id];
        project.ChannelNames = [first.FullName, second.FullName, foreign.FullName];
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.SalesProjects.Add(project);
        await db.SaveChangesAsync(Token);
        var root = $"/api/sales-projects/{project.Id}";
        var options = await Read(client, root + "/follow-up-options");
        AssertJson(options.GetProperty("contacts"), new[] { new { id = contact, name = "张工", position = "采购" } });
        Assert.Equal(new[] { first.Id, second.Id }.Order(), OptionIds(options.GetProperty("channels")));
        var path = root + "/follow-ups";
        var version = Version(options);
        var target = new SalesFollowUpChannelInput(first.Id, [firstContact]);
        var valid = new SalesFollowUpInput(version, Expected, "沟通进度", ContactIds: [contact],
            Channels: [target, new(second.Id, [secondContact])]);
        await BadRequest(client, path, new { version, valid.Date, valid.Content });
        await BadRequest(client, path, valid with { ContactIds = [], Channels = [] });
        await BadRequest(client, path, valid with { ContactIds = [], Channels = [new(first.Id, [])] });
        await BadRequest(client, path, new { version, valid.Date, valid.Content, valid.ContactIds, channels = new[] { new { channelId = first.Id } } });
        await BadRequest(client, path, valid with { Channels = [target, null!] });
        foreach (var invalid in new[] { Guid.Empty, Guid.NewGuid(), contact, unselected, other.ContactIds[0], firstContact })
            await BadRequest(client, path, valid with { ContactIds = [contact, invalid] });
        foreach (var invalid in new SalesFollowUpChannelInput[] {
            new(second.Id, []), new(second.Id, null!), new(second.Id, [alternate]), new(second.Id, [secondContact, alternate]),
            new(second.Id, [secondContact, secondContact]), new(second.Id, [secondContact, Guid.Empty]),
            new(second.Id, [Guid.NewGuid()]), new(second.Id, [contact]), new(first.Id, [alternate]),
            new(Guid.Empty, [secondContact]), new(Guid.NewGuid(), [secondContact]),
            new(outside.Id, [outsideContact]), new(foreign.Id, [foreignContact]) })
            await BadRequest(client, path, valid with { Channels = [target, invalid] });
        var unchanged = await Detail(sales, project.Id);
        Assert.Equal(project.Version, Version(unchanged));
        Assert.Empty(FollowUps(unchanged).EnumerateArray());
        Assert.Single(FollowUps(await Send(client, path, valid)).EnumerateArray());
    }

    [Fact]
    public async Task FollowUpsValidateRequiredFieldsAndLimitsAndOnlyAcceptOneWritePerVersion()
    {
        var sales = await Login(); using var client = sales.Client;
        var project = await Input(sales);
        var contactIds = project.ContactIds;
        var id = (await Send(client, "/api/sales-projects", project)).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}/follow-ups";
        var version = Version(await Detail(sales, id));
        var input = new SalesFollowUpInput(version, Expected, new string('内', 4000), new string('计', 4000), contactIds);
        await BadRequest(client, path, new { version, content = "缺日期", contactIds });
        await BadRequest(client, path, new { version, date = "2025-02-29", content = "无效日期", contactIds });
        await BadRequest(client, path, input with { Date = default });
        await BadRequest(client, path, new { version, date = Expected, contactIds });
        await BadRequest(client, path, input with { Content = " \t\n " });
        await BadRequest(client, path, input with { Content = input.Content + "容" });
        await BadRequest(client, path, input with { NextPlan = input.NextPlan + "划" });
        await BadRequest(client, path, new { version, date = Expected, content = "代填", contactIds, userId = Guid.NewGuid() });

        var writes = await Task.WhenAll(client.PostAsJsonAsync(path, input, Token), client.PostAsJsonAsync(path, input, Token));
        using var accepted = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.Conflict);
        var saved = await Detail(sales, id);
        Assert.Equal(version + 1, Version(saved));
        var entry = Assert.Single(FollowUps(saved).EnumerateArray());
        Assert.Equal(input.Content, entry.GetProperty("content").GetString());
        Assert.Equal(input.NextPlan, entry.GetProperty("nextPlan").GetString());
    }

    [Fact]
    public async Task FirstStageSavesDescriptionsAndTasksAtomicallyWithoutAStageDate()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var id = (await Send(client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}";
        var p = await Detail(sales, id);
        var draft = FirstStage(Version(p)) with { Requirement = "  升级方案  ", Budget = " " };
        p = await Send(client, path + "/stage", draft, true);
        AssertRequirements(p, "升级方案", "");
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(p)));
        var full = FirstStage(Version(p));
        var issue = SalesProjectRules.Stages[0].Fields[0];
        await BadRequest(client, path + "/stage", full with { Fields = new() { [issue] = new string('问', 4001) } }, true);
        await BadRequest(client, path + "/stage", full with { CompletedTasks = ["未知事项"] }, true);
        await BadRequest(client, path + "/stage", full with { Budget = new string('资', 2001) }, true);
        await BadRequest(client, path + "/stage", full with { Requirement = new string('需', 4001) }, true);
        await BadRequest(client, path + "/stage", new {
            full.Version, full.Stage, full.Fields, full.CompletedTasks, full.Requirement, full.Budget, expectedDate = Expected }, true);
        var saved = await Detail(sales, id);
        Assert.Equal(Version(p), Version(saved));
        AssertRequirements(saved, "升级方案", "");
        p = await Send(client, path + "/stage", full, true);
        Assert.Empty(Quotes(p).EnumerateArray());
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        await BadRequest(client, path + "/stage", new { version = Version(p), stage = 1, fields = new { }, full.CompletedTasks }, true);
        await BadRequest(client, path + "/stage", FirstStage(Version(p)) with { Requirement = null }, true);
        await BadRequest(client, path + "/stage", FirstStage(Version(p)) with { Budget = null }, true);
        saved = await Detail(sales, id);
        Assert.Equal(Version(p), Version(saved));
        AssertRequirements(saved, "升级方案", "已落实");
        var fields = saved.GetProperty("content").GetProperty("stages").GetProperty("1").GetProperty("fields");
        foreach (var (name, value) in full.Fields) Assert.Equal(value, fields.GetProperty(name).GetString());
        p = await Send(client, path + "/stage", FirstStage(Version(p)) with { Fields = [] }, true);
        Assert.Empty(p.GetProperty("content").GetProperty("stages").GetProperty("1").GetProperty("fields").EnumerateObject());
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/stage", full with { Version = Version(p), Fields = new(full.Fields) { [issue] = "" } }, true);
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/stage", FirstStage(Version(p)) with { Requirement = "", Budget = "" }, true);
        AssertRequirements(p, "", "");
        p = await Send(client, path + "/stage", FirstStage(Version(p)) with { CompletedTasks = [] }, true);
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/stage", FirstStage(Version(p)), true);
        p = await Send(client, path + "/advance", new SalesVersionInput(Version(p)));
        Assert.Equal(2, p.GetProperty("stage").GetInt32());
        await BadRequest(client, path + "/stage", FirstStage(Version(p)), true);
        await BadRequest(client, path + "/stage", new SalesStageInput(Version(p), 2, [], [], "篡改", "预算"), true);
        await BadRequest(client, path + "/basic", new { version = Version(p), input = new {
            input.Name, input.CustomerId, input.ContactIds, input.OwnerId, input.OpportunityAmount, input.EstimatedGrossProfit,
            input.ProjectStatus, input.ProjectType, input.ExpectedSigningDate, requirement = "篡改", budget = "预算" } }, true);
        var basic = input with { ExpectedSigningDate = Expected.AddDays(5) };
        await Send(client, path + "/basic", new SalesProjectEdit(Version(p), basic), true);
        p = await Detail(sales, id);
        AssertProjectFields(p, basic);
        AssertRequirements(p, "升级方案", "已落实");
    }

    [Fact]
    public async Task RollbackRequiresWriteAccessAndAnEarlierStageAndPreservesSavedWork()
    {
        var admin = await Login(); var owner = await Login(Role.User); var other = await Login(Role.User);
        using var a = admin.Client; using var client = owner.Client; using var o = other.Client;
        await GrantProjectAccess(admin, owner, other);
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var id = (await Send(a, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}";
        var rollback = path + "/rollback";
        var p = await MoveToProcurement(owner, id);
        p = await Send(client, path + "/follow-ups", new SalesFollowUpInput(Version(p), Expected, "复核采购要求", ContactIds: input.ContactIds));
        var request = new SalesRollbackInput(Version(p), 2);
        using var forbidden = await o.PostAsJsonAsync(rollback, request, Token);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        await BadRequest(client, rollback, new { request.Version, request.TargetStage, completedTasks = Array.Empty<string>() });

        var rolled = await Send(client, rollback, request);
        Assert.Equal(Version(p) + 1, Version(rolled));
        Assert.Equal(2, rolled.GetProperty("stage").GetInt32());
        Assert.True(rolled.GetProperty("stageReady").GetBoolean());
        AssertRequirements(rolled, "升级方案", "已落实");
        Assert.True(JsonElement.DeepEquals(Quotes(p), Quotes(rolled)));
        Assert.True(JsonElement.DeepEquals(FollowUps(p), FollowUps(rolled)));
        var before = p.GetProperty("content"); var after = rolled.GetProperty("content");
        Assert.True(JsonElement.DeepEquals(before.GetProperty("stages"), after.GetProperty("stages")));
        var history = before.GetProperty("events"); var events = after.GetProperty("events");
        for (var i = 0; i < history.GetArrayLength(); i++) Assert.True(JsonElement.DeepEquals(history[i], events[i]));
        var audit = Assert.Single(events.EnumerateArray().Skip(history.GetArrayLength()));
        Assert.Equal("rollback", audit.GetProperty("type").GetString());
        Assert.Equal(owner.UserId, audit.GetProperty("userId").GetGuid());
        Assert.Contains("引导采购", audit.GetProperty("description").GetString());
        Assert.Contains("价值认可", audit.GetProperty("description").GetString());
        Assert.True(JsonElement.DeepEquals(after, (await Detail(owner, id)).GetProperty("content")));

        using var stale = await client.PostAsJsonAsync(rollback, request with { TargetStage = 1 }, Token);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        foreach (var target in new[] { -1, 0, 2, 3, 6, 7 })
            await BadRequest(client, rollback, new SalesRollbackInput(Version(rolled), target));
        var first = new SalesRollbackInput(Version(rolled), 1);
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await BadRequest(client, rollback, first);
        p = await Send(a, rollback, first);
        Assert.Equal(1, p.GetProperty("stage").GetInt32());
        AssertAllowedTypes(p, "initialContact", "other");
        p = await Send(a, path + "/basic", new SalesProjectEdit(Version(p), input with { ProjectType = "other" }), true);
        Assert.Equal("other", p.GetProperty("projectType").GetString());
        AssertStagePath(p, 1, 2, 3, 4, 5, 6);
        await BadRequest(a, path + "/basic", new SalesProjectEdit(Version(p), input with { ProjectType = "renewal" }), true);
        await BadRequest(a, rollback, new SalesRollbackInput(Version(p), 1));
        p = await Send(a, path + "/stage", FirstStage(Version(p)) with { Budget = "" }, true);
        await BadRequest(a, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(a, path + "/stage", FirstStage(Version(p)) with { Budget = "重新确认" }, true);
        p = await Send(a, path + "/advance", new SalesVersionInput(Version(p)));
        Assert.Equal(2, p.GetProperty("stage").GetInt32());
        AssertRequirements(p, "升级方案", "重新确认");
    }

    [Fact]
    public async Task StageCountsIncludeAllResultsAndRespectSearchOwnerAndCustomerFilters()
    {
        var sales = await Login(); using var client = sales.Client;
        var other = await Login(); using var otherClient = other.Client;
        var key = Guid.NewGuid().ToString("N");
        var input = (await Input(sales)) with { Name = key };
        var customerId = input.CustomerId;
        var first = ProjectRow(input);
        var third = ProjectRow(input, 3);
        var excluded = ProjectRow(input with { Name = "不匹配的项目" });
        var assigned = ProjectRow((await Input(other)) with { Name = key }, 3);
        await using (var scope = factory.Services.CreateAsyncScope()) {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.SalesProjects.AddRange(first, ProjectRow(input, 2), third, ProjectRow(input with { ProjectType = "under100k" }, 4),
                ProjectRow(input, 5), ProjectRow(input, 6), ProjectRow(input, 7, "won"),
                ProjectRow(input with { ProjectType = "renewal" }, 7, "lost"), ProjectRow(input, 7, "invalid"), excluded, assigned);
            await db.SaveChangesAsync(Token);
        }
        var path = $"/api/sales-projects?search={key}";
        var closing = Assert.Single((await Read(client, path + "&stage=6")).GetProperty("items").EnumerateArray());
        Assert.Equal(6, closing.GetProperty("stage").GetInt32());
        Assert.Equal("open", closing.GetProperty("result").GetString());
        var filtered = await Read(client, path + "&mine=true&stage=7&result=lost");
        Assert.Equal(new[] { 1, 1, 1, 1, 1, 1, 3 }, filtered.GetProperty("stageCounts").Deserialize<int[]>());
        Assert.Equal(1, filtered.GetProperty("total").GetInt32());
        var lost = Assert.Single(filtered.GetProperty("items").EnumerateArray());
        Assert.Equal("lost", lost.GetProperty("result").GetString());
        AssertStagePath(lost, 1, 4, 6);
        var all = await Read(client, path + "&stage=1");
        Assert.Equal(new[] { 1, 1, 2, 1, 1, 1, 3 }, all.GetProperty("stageCounts").Deserialize<int[]>());
        var related = await Read(client, $"{path}&customerId={customerId}&stage=3");
        Assert.Equal(new[] { 1, 1, 1, 1, 1, 1, 3 }, related.GetProperty("stageCounts").Deserialize<int[]>());
        Assert.Equal(1, related.GetProperty("total").GetInt32());
        var existing = Assert.Single(related.GetProperty("items").EnumerateArray());
        Assert.Equal(third.Id, existing.GetProperty("id").GetGuid());
        AssertStagePath(existing, 1, 2, 3, 4, 5, 6);
        using var invalid = await client.GetAsync($"{path}&customerId={Guid.Empty}", Token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(first.Id, Assert.Single(all.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task ProjectListFiltersSprintRiskAndTotalsAllMatchingPages()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = (await Input(sales)) with { OpportunityAmount = 100.01m };
        var lowRisk = input with { IsLowRisk = true };
        var other = ProjectRow(input with { OpportunityAmount = 123.45m });
        await SaveBoardRows([.. Enumerable.Range(1, 21).Select(_ => ProjectRow(lowRisk)), other,
            ProjectRow(lowRisk, 2), ProjectRow(lowRisk, 7, "won"), ProjectRow(input with { ProjectStatus = "highRisk" })]);

        var path = $"/api/sales-projects?customerId={input.CustomerId}&projectStatus=sprint&result=open&stage=1";
        var all = await Read(client, path);
        Assert.Equal(22, all.GetProperty("total").GetInt32());
        Assert.False(all.TryGetProperty("totalOpportunityAmount", out _));

        var second = await Read(client, path + "&isLowRisk=true&page=2");
        Assert.Equal(21, second.GetProperty("total").GetInt32());
        Assert.Equal(2100.21m, second.GetProperty("totalOpportunityAmount").GetDecimal());
        Assert.True(Assert.Single(second.GetProperty("items").EnumerateArray()).GetProperty("isLowRisk").GetBoolean());
        Assert.Equal(new[] { 21, 1, 0, 0, 0, 0, 1 }, second.GetProperty("stageCounts").Deserialize<int[]>());

        var uncheckedSprint = await Read(client, path + "&isLowRisk=false");
        Assert.Equal(1, uncheckedSprint.GetProperty("total").GetInt32());
        Assert.Equal(123.45m, uncheckedSprint.GetProperty("totalOpportunityAmount").GetDecimal());
        Assert.Equal(other.Id, Assert.Single(uncheckedSprint.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var empty = await Read(client, path + "&isLowRisk=false&starred=true");
        Assert.Equal(0, empty.GetProperty("total").GetInt32());
        Assert.Equal(0m, empty.GetProperty("totalOpportunityAmount").GetDecimal());
    }

    [Fact]
    public async Task ProjectListCombinesRepeatedFiltersBeforeCountingAndPaging()
    {
        var sales = await Login(); using var client = sales.Client;
        var other = await Login(Role.User); using var otherClient = other.Client;
        var input = (await Input(sales)) with { ExpectedSigningDate = Expected };
        var firstPage = Enumerable.Range(1, 20).Select(_ => ProjectRow(input)).ToArray();
        var last = ProjectRow(input with {
            OwnerId = other.UserId, ProjectStatus = "highRisk", ProjectType = "renewal", IsImportant = true,
            OpportunityAmount = 100000, ExpectedSigningDate = Expected.AddDays(1)
        }, 7, "won");
        last.CreatedAt = last.UpdatedAt = new DateTimeOffset(2024, 1, 1, 0, 0, 0, TimeSpan.Zero);
        last.CompletedDate = new DateOnly(2024, 1, 1);
        var smallest = ProjectRow(input with { OpportunityAmount = 0.01m, EstimatedGrossProfit = 0.01m });
        var largest = ProjectRow(input with { OpportunityAmount = 9_999_999_999.99m });
        await using (var scope = factory.Services.CreateAsyncScope()) {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.SalesProjects.AddRange(firstPage);
            db.SalesProjects.AddRange(last, ProjectRow(input with { IsImportant = true }, 2), ProjectRow(input, 7, "lost"), smallest, largest,
                ProjectRow(input with { ProjectStatus = "committed" }), ProjectRow(input with { ProjectType = "under100k" }),
                ProjectRow(input with { ExpectedSigningDate = Expected.AddDays(-1) }),
                ProjectRow(input with { ExpectedSigningDate = Expected.AddDays(2) }));
            await db.SaveChangesAsync(Token);
        }

        var path = $"/api/sales-projects?customerId={input.CustomerId}";
        var query = $"{path}&ownerId={sales.UserId}&ownerId={other.UserId}&projectStatus=sprint&projectStatus=highRisk" +
            "&projectType=initialContact&projectType=renewal&stage=1&stage=7&result=open&result=won" +
            $"&dateField=expectedSigningDate&from={Expected:yyyy-MM-dd}&to={Expected.AddDays(1):yyyy-MM-dd}&minAmount=50000&maxAmount=100000";
        var first = await Read(client, query);
        Assert.Equal(firstPage.Select(p => p.Id).Order(), OptionIds(first.GetProperty("items")));
        var second = await Read(client, query + "&page=2&starred=false");
        Assert.Equal(21, second.GetProperty("total").GetInt32());
        Assert.Equal(last.Id, Assert.Single(second.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(new[] { 20, 1, 0, 0, 0, 0, 2 }, second.GetProperty("stageCounts").Deserialize<int[]>());

        var starred = await Read(client, query + "&starred=true");
        Assert.Equal(1, starred.GetProperty("total").GetInt32());
        Assert.Equal(last.Id, Assert.Single(starred.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(new[] { 0, 1, 0, 0, 0, 0, 1 }, starred.GetProperty("stageCounts").Deserialize<int[]>());
        var mine = await Read(client, query + "&mine=true");
        Assert.Equal(20, mine.GetProperty("total").GetInt32());
        Assert.Equal(new[] { 20, 1, 0, 0, 0, 0, 1 }, mine.GetProperty("stageCounts").Deserialize<int[]>());
        var assigned = await Read(client, $"{path}&ownerId={other.UserId}");
        Assert.Equal(new[] { 0, 0, 0, 0, 0, 0, 1 }, assigned.GetProperty("stageCounts").Deserialize<int[]>());
        Assert.Equal(last.Id, Assert.Single(assigned.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var intersection = await Read(client, $"{path}&ownerId={other.UserId}&mine=true");
        Assert.Equal(0, intersection.GetProperty("total").GetInt32());

        var exact = await Read(client, path + "&minAmount=100000&maxAmount=100000");
        Assert.Equal(last.Id, Assert.Single(exact.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var low = await Read(client, path + "&maxAmount=0.01");
        var high = await Read(client, path + "&minAmount=9999999999.99");
        Assert.Equal(smallest.Id, Assert.Single(low.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Equal(largest.Id, Assert.Single(high.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
    }

    private static ProjectQuote BoardQuote(decimal total, string status = "approved", decimal cost = 5) => new() {
        Code = "BJ0001", Status = status, Total = total, CostTotal = cost, Pricing = new("discount", 0, 0, 0, 0, new(0.5m, 1, 1)),
        Lines = [new(1, "产品组", "gateway", "报价产品", "", 1, "套", cost, total, total, "13%", "")],
        CompanyRoles = ["售前支持"], WinningTier = 1, Partners = [new(Guid.NewGuid(), "下游渠道", 999, ["过单垫资"])],
        WithdrawnAt = status == "withdrawn" ? DateTimeOffset.UtcNow : null,
        Steps = status == "draft" ? [] : [new() { Status = "approved" }, new() {
            Status = status is "pending" or "rejected" ? status : "approved", Opinion = "审批意见" }]
    };

    private static SalesProject BoardRow(SalesProjectInput input, string result, params ProjectQuote[] quotes)
    {
        var row = ProjectRow(input, result == "open" ? 4 : 7, result);
        row.Write(new ProjectContent { Quotes = [.. quotes] });
        return row;
    }

    private async Task SaveBoardRows(params SalesProject[] projects)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.SalesProjects.AddRange(projects);
        await db.SaveChangesAsync(Token);
    }

    private static JsonElement BoardMetrics(JsonElement board, string dimension, string key) =>
        Assert.Single(board.GetProperty(dimension).EnumerateArray(), g => g.GetProperty("key").GetString() == key).GetProperty("metrics");

    [Fact]
    public async Task ProjectBoardUsesEachEffectiveQuotesOwnCostForContractsAndApprovals()
    {
        var sales = await Login(); using var client = sales.Client;
        var today = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
        var input = (await Input(sales)) with { ProjectStatus = "highRisk", ExpectedSigningDate = today.AddDays(-1) };
        await SaveBoardRows(
            BoardRow(input with { ProjectType = "under100k" }, "won",
                BoardQuote(900, "rejected"), BoardQuote(100, cost: 0), BoardQuote(800, "withdrawn"), BoardQuote(700, "draft")),
            BoardRow(input with { ProjectType = "renewal" }, "won", BoardQuote(300, cost: 350.02m)),
            BoardRow(input, "won", BoardQuote(500, cost: 400)),
            BoardRow(input, "lost", BoardQuote(50, cost: 200)),
            BoardRow(input, "invalid", BoardQuote(75, cost: 75)),
            BoardRow(input with { OpportunityAmount = 1000 }, "open", BoardQuote(150, cost: 250)));

        var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}");
        Assert.InRange(board.GetProperty("today").Deserialize<DateOnly>(), today, DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8)));
        Assert.Equal(["forecast", "months", "owners", "results", "stages", "statuses", "summary", "today", "types"],
            board.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        var summary = board.GetProperty("summary");
        AssertJson(summary, new {
            count = 6, opportunityAmount = 251000, approvedCount = 6, approvedAmount = 1175, contractCount = 3, contractAmount = 900,
            pairedCount = 3, pairedAmount = 900, costAmount = 750.02m, grossProfit = 149.98m, grossMargin = 16.66m,
            open = 1, won = 3, lost = 1, invalid = 1, winRate = 75, highRisk = 1, overdue = 1, pending = 0, unfollowed = 1,
            customerCount = 1, openAmount = 1000, highRiskAmount = 1000, overdueAmount = 1000, negativeProfitCount = 1,
            quotedCount = 6, quotePairedCount = 6, quotePairedAmount = 1175, quoteCostAmount = 1275.02m, quoteProfit = -100.02m, quoteMargin = -8.51m
        });
        AssertJson(BoardMetrics(board, "owners", sales.UserId.ToString()), summary);
        AssertJson(BoardMetrics(board, "statuses", "highRisk"), summary);
        Assert.Equal(100m, BoardMetrics(board, "types", "under100k").GetProperty("grossMargin").GetDecimal());
        Assert.Equal(-16.67m, BoardMetrics(board, "types", "renewal").GetProperty("grossMargin").GetDecimal());
        Assert.Equal(-300m, BoardMetrics(board, "results", "lost").GetProperty("quoteMargin").GetDecimal());
        Assert.Equal(0m, BoardMetrics(board, "results", "invalid").GetProperty("quoteMargin").GetDecimal());
        Assert.Equal(JsonValueKind.Null, BoardMetrics(board, "stages", "4").GetProperty("grossMargin").ValueKind);
    }

    [Fact]
    public async Task ProjectBoardCountsQuotedAndPendingProjectsButExcludesAmbiguousOrIneffectiveQuotes()
    {
        var sales = await Login(); using var client = sales.Client;
        var today = DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
        var input = (await Input(sales)) with { ExpectedSigningDate = today };
        SalesProject Row(params ProjectQuote[] quotes) => BoardRow(input, "open", quotes);
        var withdrawn = BoardQuote(100);
        withdrawn.WithdrawnAt = DateTimeOffset.UtcNow;
        var incomplete = BoardQuote(100);
        incomplete.Steps[^1].Status = "waiting";
        await SaveBoardRows(Row(), Row(BoardQuote(100, "draft"), BoardQuote(200, "rejected"), BoardQuote(300, "withdrawn")),
            Row(BoardQuote(100, "pending")), Row(BoardQuote(100, "pending"), BoardQuote(200)),
            Row(BoardQuote(100), BoardQuote(200)), Row(withdrawn), Row(incomplete), Row(BoardQuote(0)), Row(BoardQuote(-1)));

        var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}");
        var summary = board.GetProperty("summary");
        Assert.Equal(9, summary.GetProperty("count").GetInt32());
        Assert.Equal(8, summary.GetProperty("quotedCount").GetInt32());
        Assert.Equal(2, summary.GetProperty("pending").GetInt32());
        Assert.Equal(0, summary.GetProperty("approvedCount").GetInt32());
        Assert.Equal(0m, summary.GetProperty("quotePairedAmount").GetDecimal());
        Assert.Equal(today == board.GetProperty("today").Deserialize<DateOnly>() ? 0 : 9, summary.GetProperty("overdue").GetInt32());
        foreach (var field in new[] { "grossMargin", "quoteMargin", "winRate" })
            Assert.Equal(JsonValueKind.Null, summary.GetProperty(field).ValueKind);
    }

    [Fact]
    public async Task ProjectBoardAppliesAllListFiltersAcrossPagesAndGroupsOnlyMatchingProjects()
    {
        var admin = await Login(); using var client = admin.Client;
        var sales = await Login(Role.User); using var other = sales.Client;
        const string path = "/api/sales-projects/board";
        using var denied = await other.GetAsync(path, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        await GrantProjectAccess(admin, sales);
        var key = Guid.NewGuid().ToString("N");
        var input = (await Input(admin)) with { Name = key, ExpectedSigningDate = Expected, ProjectType = "other", OpportunityAmount = 100.01m };
        var first = Enumerable.Range(1, 20).Select(_ => ProjectRow(input)).ToArray();
        first[0].IsImportant = true;
        first[0].IsLowRisk = true;
        first[0].Write(new ProjectContent { FollowUps = [new(Guid.NewGuid(), Expected, "跟进正文", "", admin.UserId, "销售",
            DateTimeOffset.UtcNow, [new(input.ContactIds[0], "张工")], [])] });
        var won = ProjectRow(input with { OwnerId = sales.UserId, ProjectType = "renewal", ProjectStatus = "highRisk",
            ExpectedSigningDate = Expected.AddMonths(1), OpportunityAmount = 200.09m }, 7, "won");
        var secondCustomer = (await Input(admin)) with { Name = key, ExpectedSigningDate = Expected, ProjectType = "other", OpportunityAmount = 100.01m };
        await SaveBoardRows([.. first, won, ProjectRow(input, 2), ProjectRow(input, 6), ProjectRow(input, 7, "lost"), ProjectRow(secondCustomer),
            ProjectRow(input with { Name = "其他项目" }), ProjectRow(input with { ProjectStatus = "committed" }),
            ProjectRow(input with { ProjectType = "under100k" }), ProjectRow(input with { OpportunityAmount = 100 }),
            ProjectRow(input with { OpportunityAmount = 200.10m }), ProjectRow(input with { ExpectedSigningDate = Expected.AddDays(-1) })]);

        var query = $"?search={key}&ownerId={admin.UserId}&ownerId={sales.UserId}&stage=1&stage=7&result=open&result=won" +
            "&projectType=other&projectType=renewal&projectStatus=highRisk&projectStatus=sprint&minAmount=100.01&maxAmount=200.09" +
            $"&dateField=expectedSigningDate&from={Expected:yyyy-MM-dd}&to={Expected.AddMonths(1):yyyy-MM-dd}&page=2";
        var scoped = query + $"&customerId={input.CustomerId}";
        var list = await Read(other, "/api/sales-projects" + scoped);
        Assert.Single(list.GetProperty("items").EnumerateArray());
        Assert.Equal(new[] { 20, 1, 0, 0, 0, 1, 2 }, list.GetProperty("stageCounts").Deserialize<int[]>());
        var board = await Read(other, path + scoped);
        var summary = board.GetProperty("summary");
        Assert.Equal(21, summary.GetProperty("count").GetInt32());
        Assert.Equal(2200.29m, summary.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(2000.20m, summary.GetProperty("openAmount").GetDecimal());
        Assert.Equal(19, summary.GetProperty("unfollowed").GetInt32());
        Assert.Equal(1, summary.GetProperty("customerCount").GetInt32());
        Assert.Equal(0, summary.GetProperty("contractCount").GetInt32());
        Assert.Equal(2, (await Read(other, path + query)).GetProperty("summary").GetProperty("customerCount").GetInt32());
        IEnumerable<string> Keys(string dimension) => board.GetProperty(dimension).EnumerateArray().Select(g => g.GetProperty("key").GetString()!);
        Assert.Equal(["1", "2", "3", "4", "5", "6", "7"], Keys("stages"));
        Assert.Equal(["committed", "sprint", "highRisk"], Keys("statuses"));
        Assert.Equal(20, BoardMetrics(board, "statuses", "sprint").GetProperty("count").GetInt32());
        Assert.Equal(["initialContact", "other", "under100k", "renewal"], Keys("types"));
        Assert.Equal(2000.20m, BoardMetrics(board, "types", "other").GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(["open", "won", "lost", "invalid"], Keys("results"));
        Assert.Equal(["2027-03", "2027-04"], Keys("months"));
        Assert.Equal(2, board.GetProperty("owners").GetArrayLength());
        foreach (var dimension in new[] { "stages", "statuses", "types", "results", "months", "owners" })
            Assert.All(board.GetProperty(dimension).EnumerateArray(), group => {
                Assert.Equal(["key", "label", "metrics"], group.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
                if (dimension != "owners") Assert.Equal(group.GetProperty("key").GetString(), group.GetProperty("label").GetString());
            });
        Assert.Equal(0, BoardMetrics(board, "stages", "2").GetProperty("count").GetInt32());
        Assert.Equal(0, BoardMetrics(board, "stages", "6").GetProperty("count").GetInt32());
        Assert.Equal(1, BoardMetrics(board, "stages", "7").GetProperty("count").GetInt32());
        Assert.Equal(0, BoardMetrics(board, "results", "lost").GetProperty("count").GetInt32());
        var mine = await Read(other, path + scoped + "&mine=true");
        var owner = Assert.Single(mine.GetProperty("owners").EnumerateArray());
        Assert.Equal(sales.UserId, owner.GetProperty("key").GetGuid());
        Assert.Equal((await Detail(sales, won.Id)).GetProperty("ownerName").GetString(), owner.GetProperty("label").GetString());
        AssertJson(mine.GetProperty("summary"), BoardMetrics(board, "months", "2027-04"));
        var empty = await Read(other, $"{path}?mine=true&ownerId={admin.UserId}");
        Assert.Equal(0, empty.GetProperty("summary").GetProperty("count").GetInt32());
        Assert.Empty(empty.GetProperty("months").EnumerateArray());
        Assert.Empty(empty.GetProperty("owners").EnumerateArray());
        using var invalid = await other.GetAsync(path + "?minAmount=2&maxAmount=1", Token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
    }

    [Fact]
    public async Task ProjectListUsesInclusiveBeijingDatesForTheSelectedField()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        var start = new DateTimeOffset(2024, 2, 28, 16, 0, 0, TimeSpan.Zero);
        var until = start.AddDays(2);
        SalesProject Row(DateTimeOffset created, DateTimeOffset updated, DateOnly? completed)
        {
            var row = completed == null ? ProjectRow(input) : ProjectRow(input, 7, "won");
            row.CreatedAt = created;
            row.UpdatedAt = updated;
            row.CompletedDate = completed;
            return row;
        }
        var before = Row(start.AddDays(-1), start.AddMicroseconds(-1), new(2024, 2, 28));
        var updatedFirst = Row(start.AddMicroseconds(-1), start, new(2024, 2, 29));
        var open = Row(start, until.AddMicroseconds(-1), null);
        var createdLast = Row(until.AddMicroseconds(-1), until, new(2024, 3, 1));
        var after = Row(until, until.AddDays(1), new(2024, 3, 2));
        await using (var scope = factory.Services.CreateAsyncScope()) {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.SalesProjects.AddRange(before, updatedFirst, open, createdLast, after);
            await db.SaveChangesAsync(Token);
        }

        var path = $"/api/sales-projects?customerId={input.CustomerId}&from=2024-02-29&to=2024-03-01";
        async Task Check(string suffix, params SalesProject[] expected)
        {
            var list = await Read(client, path + suffix);
            Assert.Equal(expected.Length, list.GetProperty("total").GetInt32());
            Assert.Equal(expected.Select(p => p.Id).Order(), OptionIds(list.GetProperty("items")));
            Assert.Equal(Enumerable.Range(1, 7).Select(stage => expected.Count(p => p.Stage == stage)),
                list.GetProperty("stageCounts").Deserialize<int[]>());
        }
        await Check("", open, createdLast);
        await Check("&dateField=createdAt", open, createdLast);
        await Check("&dateField=updatedAt", updatedFirst, open);
        await Check("&dateField=completedDate", updatedFirst, createdLast);
    }

    [Fact]
    public async Task ProjectListRejectsInvalidFilters()
    {
        var sales = await Login(); using var client = sales.Client;
        foreach (var query in new[] {
            $"ownerId={sales.UserId}&ownerId={Guid.Empty}", "ownerId=bad", "stage=0", "stage=1&stage=8", "stage=abc",
            "result=open&result=closed", "projectStatus=committed&projectStatus=risk", "projectStatus=unknown", "projectType=unknown", "projectType=",
            "dateField=unknown", "dateField=", "dateField=updatedAt&from=2024-01-01", "from=&to=",
            "from=2024-01-02&to=2024-01-01", "from=2024-2-01&to=2024-02-29",
            "minAmount=0", "maxAmount=-1", "minAmount=1.001", "maxAmount=1.230", "maxAmount=10000000000",
            "minAmount=1.02&maxAmount=1.01", "minAmount=1e2", "maxAmount=1,000", "minAmount=1.", "minAmount=.01", "maxAmount=%2B1",
            "minAmount=", "minAmount=0x10", "maxAmount=1&maxAmount=2", "filter.minAmount=1.001", "page=0", "mine=true&mine=false",
            "starred=", "starred=bad", "starred=true&starred=false", "isLowRisk=", "isLowRisk=bad", "isLowRisk=true&isLowRisk=false"
        }) {
            using var response = await client.GetAsync("/api/sales-projects?" + query, Token);
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"{query}: {response.StatusCode}");
        }
    }

    [Fact]
    public async Task AnalysisRequiresAnExistingProjectAndPositiveVersion()
    {
        var sales = await Login(); using var client = sales.Client;
        var id = (await Send(client, "/api/sales-projects", await Input(sales))).GetProperty("id").GetGuid();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var record = new SalesProjectAnalysis { ProjectId = id, Version = 0,
            Content = """{"updatedAt":"2026-01-01T00:00:00Z","updatedByName":"销售","items":{}}""" };
        db.SalesProjectAnalyses.Add(record);
        var invalid = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
        Assert.Equal("CK_SalesProjectAnalyses_Version", Assert.IsType<PostgresException>(invalid.InnerException).ConstraintName);
        record.Version = 1;
        await db.SaveChangesAsync(Token);
        var saved = await db.SalesProjectAnalyses.AsNoTracking().SingleAsync(a => a.ProjectId == id, Token);
        Assert.Equal(record.Version, saved.Version);
        Assert.Equal(record.Content, saved.Content);
        db.SalesProjectAnalyses.Add(new() { ProjectId = Guid.NewGuid(), Version = 1, Content = record.Content });
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation, Assert.IsType<PostgresException>(error.InnerException).SqlState);
    }

    [Fact]
    public async Task ProjectSchemaEnforcesRequiredFieldsFenPrecisionAndTypeSpecificStages()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = await Input(sales);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var required = await db.Database.SqlQueryRaw<string>("""
            SELECT column_name::text AS "Value" FROM information_schema.columns
            WHERE table_schema = current_schema() AND table_name = 'SalesProjects' AND is_nullable = 'NO'
            """).ToArrayAsync(Token);
        foreach (var column in new[] { "ContactsUnknown", "ContactIds", "ContactNames", "ChannelIds", "ChannelNames",
            "ProjectStatus", "ProjectType", "ExpectedSigningDate", "OpportunityAmount", "EstimatedGrossProfit" })
            Assert.Contains(column, required);
        Assert.False(await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = current_schema()
                AND (table_name = 'ImportedProjects' OR (table_name = 'SalesProjects' AND
                    (column_name = 'IsSimplified' OR column_name LIKE 'Source%')))) AS "Value"
            """).SingleAsync(Token));

        async Task CheckConstraint(SalesProject invalid, params string[] constraints)
        {
            db.SalesProjects.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Contains(Assert.IsType<PostgresException>(error.InnerException).ConstraintName, constraints);
            db.Entry(invalid).State = EntityState.Detached;
        }
        var emptyContacts = ProjectRow(input);
        emptyContacts.ContactIds = [];
        emptyContacts.ContactNames = [];
        await CheckConstraint(emptyContacts, "CK_SalesProjects_Contacts");
        var mixed = ProjectRow(input);
        mixed.ContactsUnknown = true;
        await CheckConstraint(mixed, "CK_SalesProjects_Contacts");
        mixed.ContactIds = [];
        await CheckConstraint(mixed, "CK_SalesProjects_Contacts");
        const string profitCheck = "CK_SalesProjects_EstimatedGrossProfit";
        foreach (var profit in new[] { -1m, 0m, 0.009m, 1.230m, 1.239m, input.OpportunityAmount + 0.01m })
            await CheckConstraint(ProjectRow(input with { EstimatedGrossProfit = profit }), profitCheck);
        await CheckConstraint(ProjectRow(input with { ProjectStatus = "unknown" }), "CK_SalesProjects_ProjectStatus");
        (Guid[] Ids, string[] Names)[] invalidSnapshots = [
            ([Guid.NewGuid()], []), ([], ["名称"]), ([Guid.NewGuid(), Guid.NewGuid()], ["名称"]),
            ([Guid.Empty], ["名称"]), ([Guid.NewGuid()], [""]), ([Guid.NewGuid()], [null!])
        ];
        foreach (var (ids, names) in invalidSnapshots) {
            var invalidContact = ProjectRow(input);
            invalidContact.ContactIds = ids;
            invalidContact.ContactNames = names;
            await CheckConstraint(invalidContact, "CK_SalesProjects_Contacts");
            var invalidChannel = ProjectRow(input);
            invalidChannel.ChannelIds = ids;
            invalidChannel.ChannelNames = names;
            await CheckConstraint(invalidChannel, "CK_SalesProjects_Channels");
        }
        await CheckConstraint(ProjectRow(input with { ProjectStatus = "open" }), "CK_SalesProjects_ProjectStatus");
        foreach (var status in new[] { "committed", "highRisk" })
            await CheckConstraint(ProjectRow(input with { ProjectStatus = status, IsLowRisk = true }), "CK_SalesProjects_LowRisk");
        await CheckConstraint(ProjectRow(input with { ProjectType = "unknown" }), "CK_SalesProjects_ProjectType");
        await CheckConstraint(ProjectRow(input with { ProjectType = "renewal" }, 2), "CK_SalesProjects_StagePath");
        await CheckConstraint(ProjectRow(input with { ProjectType = "under100k" }, 5), "CK_SalesProjects_StagePath");
        var premature = ProjectRow(input, 6, "won");
        premature.CompletedDate = BeijingToday;
        await CheckConstraint(premature, "CK_SalesProjects_State");
        await CheckConstraint(ProjectRow(input, 6, "lost"), "CK_SalesProjects_State");
        var datedDraft = ProjectRow(input, 6);
        datedDraft.CompletedDate = BeijingToday;
        await CheckConstraint(datedDraft, "CK_SalesProjects_State");
        var undated = ProjectRow(input, 7, "lost");
        undated.CompletedDate = null;
        await CheckConstraint(undated, "CK_SalesProjects_State");
        await CheckConstraint(ProjectRow(input, 7, "open"), "CK_SalesProjects_State");
        await CheckConstraint(ProjectRow(input, 8), "CK_SalesProjects_State");
        await CheckConstraint(ProjectRow(input with { ExpectedSigningDate = DateOnly.MaxValue }), "CK_SalesProjects_ExpectedSigningDate");
        foreach (var amount in new[] { -1m, 0m, 0.009m, 1.001m, 1.230m, 9_999_999_999.991m, 10_000_000_000m }) {
            var invalid = ProjectRow(input with { EstimatedGrossProfit = 0.01m, OpportunityAmount = amount });
            if (amount < 0.01m) await CheckConstraint(invalid, "CK_SalesProjects_OpportunityAmount", profitCheck);
            else await CheckConstraint(invalid, "CK_SalesProjects_OpportunityAmount");
        }
    }

    [Fact]
    public async Task ApprovalRequiresAConfiguredRouteAndAnExplicitPreviewVersion()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var path = QuotePath(draft) + "/submit";
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var config = await db.SalesApprovalConfigurations.SingleAsync(Token);
        config.Content = new SalesApprovalConfiguration().Content; config.Version++;
        await db.SaveChangesAsync(Token);
        var empty = await Read(client, SettingsPath);
        Assert.Empty(empty.GetProperty("routes").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, empty.GetProperty("defaultRouteId").ValueKind);
        Assert.Empty(empty.GetProperty("assignments").EnumerateArray());
        var version = Version(draft);
        await BadRequest(client, path, new SalesQuoteSubmitInput(version, Version(empty)));

        var route = Route("默认审批路线", first, second);
        var saved = await Send(client, SettingsPath, new SalesConfigurationInput(Version(empty), [route], route.Id, []), true);
        Assert.Equal(Version(empty) + 1, Version(saved));
        Assert.Equal(route.Id, saved.GetProperty("defaultRouteId").GetGuid());
        await BadRequest(client, path, new { version });
        await BadRequest(client, path, new { version, approvalVersion = (long?)null });
        Assert.Equal(version, Version(await Detail(sales, id)));
        var submitted = await Send(client, path, new SalesQuoteSubmitInput(version, Version(saved)));
        AssertRoute(Quotes(submitted)[0], sales, route);
        Assert.True(JsonElement.DeepEquals(saved, await Read(client, SettingsPath)));
    }

    [Fact]
    public async Task ApprovalSettingsValidateReferencesAndOnlyOneConcurrentAggregateWriteWins()
    {
        var admin = await Login(); var reviewer = await Login(); var user = await Login(Role.User);
        using var client = admin.Client; using var r = reviewer.Client; using var u = user.Client;
        var previous = await Read(client, SettingsPath);
        var main = Route("  通用  ", admin, reviewer);
        main.Steps[0] = main.Steps[0] with { Label = " 初审 " };
        var other = Route("地区", reviewer, admin);
        var input = new SalesConfigurationInput(Version(previous), [main, other], main.Id, [new(admin.UserId, main.Id)]);
        await BadRequest(client, SettingsPath, input with { Assignments = [new(admin.UserId, main.Id), new(admin.UserId, other.Id)] }, true);
        await BadRequest(client, SettingsPath, input with { Assignments = [new(admin.UserId, Guid.NewGuid())] }, true);
        await BadRequest(client, SettingsPath, input with { Assignments = [new(Guid.NewGuid(), main.Id)] }, true);
        await BadRequest(client, SettingsPath, input with { Assignments = [null!] }, true);
        await BadRequest(client, SettingsPath, input with { DefaultRouteId = Guid.NewGuid() }, true);
        await BadRequest(client, SettingsPath, new { input.Version, input.Routes, input.DefaultRouteId }, true);
        await using (var scope = factory.Services.CreateAsyncScope()) {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var account = db.Users.Where(x => x.Id == user.UserId);
            foreach (var (disabled, confirmed) in new[] { (true, true), (false, false) }) {
                await account.ExecuteUpdateAsync(s => s.SetProperty(x => x.IsDisabled, disabled).SetProperty(x => x.EmailConfirmed, confirmed), Token);
                await BadRequest(client, SettingsPath, input with { Assignments = [new(user.UserId, main.Id)] }, true);
                await BadRequest(client, SettingsPath, input with { Routes = [main, Route("其他", user, admin)] }, true);
            }
        }
        Assert.True(JsonElement.DeepEquals(previous, await Read(client, SettingsPath)));
        var alternate = input with { DefaultRouteId = other.Id, Assignments = [new(reviewer.UserId, other.Id)] };
        var writes = await Task.WhenAll(client.PutAsJsonAsync(SettingsPath, input, Token), client.PutAsJsonAsync(SettingsPath, alternate, Token));
        using var accepted = Assert.Single(writes, response => response.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(writes, response => response.StatusCode == HttpStatusCode.Conflict);
        var saved = await Read(client, SettingsPath);
        Assert.True(JsonElement.DeepEquals(await accepted.Content.ReadFromJsonAsync<JsonElement>(Token), saved));
        Assert.Equal(Version(previous) + 1, Version(saved));
        Assert.Equal("通用", saved.GetProperty("routes")[0].GetProperty("name").GetString());
        Assert.Equal("初审", saved.GetProperty("routes")[0].GetProperty("steps")[0].GetProperty("label").GetString());
        var winner = writes[0].IsSuccessStatusCode ? input : alternate;
        Assert.Equal(winner.DefaultRouteId, saved.GetProperty("defaultRouteId").GetGuid());
        Assert.Equal(winner.Assignments, saved.GetProperty("assignments").Deserialize<ProjectApprovalAssignment[]>(ProjectJson.Options));
    }

    [Fact]
    public async Task SubmissionChecksThePreviewVersionAfterAnInFlightSettingsWrite()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var path = QuotePath(draft) + "/submit";
        await Configure(sales, first, second);
        var version = Version(draft);
        var approvalVersion = Version(await Read(client, SettingsPath));
        using var conflict = await client.PostAsJsonAsync(path, new { version = version - 1, approvalVersion }, Token);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(Token);
        await db.SalesApprovalConfigurations.Where(c => c.Id == 1).ExecuteUpdateAsync(s => s.SetProperty(c => c.Version, c => c.Version + 1), Token);
        var submission = client.PostAsJsonAsync(path, new { version, approvalVersion }, Token);
        await WaitForBlockedRequest(db, submission);
        await tx.CommitAsync(Token);
        using var stale = await submission;
        Assert.Equal(HttpStatusCode.BadRequest, stale.StatusCode);
        var error = await stale.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal("approval_settings_changed", error.GetProperty("code").GetString());
        Assert.False(string.IsNullOrWhiteSpace(error.GetProperty("message").GetString()));
        Assert.Equal(version, Version(await Detail(sales, id)));
    }

    private static async Task WaitForBlockedRequest(AppDbContext db, Task request)
    {
        // Release the write only once PostgreSQL reports a waiter, not after an assumed request duration.
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Token);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        while (!request.IsCompleted && !await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS "Value"
            """).SingleAsync(timeout.Token))
            await Task.Delay(20, timeout.Token);
    }

    [Fact]
    public async Task SubmissionUsesTheActualActorAndPreservesEachSnapshotAfterUnassignment()
    {
        var admin = await Login(); var owner = await Login(Role.User); var first = await Login(); var second = await Login();
        using var a = admin.Client; using var o = owner.Client; using var c1 = first.Client; using var c2 = second.Client;
        await GrantProjectAccess(admin, owner);
        var (id, p) = await ReadyDraft(admin, owner);
        var submit = QuotePath(p) + "/submit";
        var special = Route("总部", first, second);
        var regular = Route("地区", second, first);
        var input = new SalesConfigurationInput(Version(await Read(a, SettingsPath)), [special, regular], special.Id,
            [new(admin.UserId, special.Id), new(owner.UserId, regular.Id)]);
        var saved = await Send(a, SettingsPath, input, true);
        Assert.True(JsonElement.DeepEquals(saved, await Read(a, SettingsPath)));
        var visible = await Read(o, SettingsPath);
        Assert.True(JsonElement.DeepEquals(saved.GetProperty("routes"), visible.GetProperty("routes")));
        Assert.Equal(special.Id, visible.GetProperty("defaultRouteId").GetGuid());
        Assert.True(JsonElement.DeepEquals(saved.GetProperty("assignments")[1], Assert.Single(visible.GetProperty("assignments").EnumerateArray())));
        await BadRequest(o, submit, new { version = Version(p), approvalVersion = Version(visible), routeId = special.Id });
        await BadRequest(o, submit, new { version = Version(p), approvalVersion = Version(visible), approvalRouteId = special.Id });
        p = await Send(o, submit, new { version = Version(p), approvalVersion = Version(visible) });
        AssertRoute(Quotes(p)[0], owner, regular);
        p = await Send(c2, QuotePath(p) + "/decision", new SalesDecisionInput(Version(p), 0, false, "请调整"));
        var rejected = Quotes(p)[0];
        Assert.Equal("rejected", rejected.GetProperty("status").GetString());
        Assert.Equal("rejected", rejected.GetProperty("steps")[0].GetProperty("status").GetString());
        Assert.Equal("请调整", rejected.GetProperty("steps")[0].GetProperty("opinion").GetString());
        Assert.Equal("skipped", rejected.GetProperty("steps")[1].GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, rejected.GetProperty("steps")[1].GetProperty("decidedAt").ValueKind);
        await AssertSubmittedReadOnly(o, QuotePath(p), p, Version(saved));
        await BadRequest(o, QuotePath(p) + "/withdraw", new SalesVersionInput(Version(p)));
        p = await Draft(owner, id, p);

        // An explicit binding to the old default survives changing the default.
        var changed = await Send(a, SettingsPath, input with { Version = Version(saved), DefaultRouteId = regular.Id }, true);
        p = await Send(a, QuotePath(p, 1) + "/submit", new { version = Version(p), approvalVersion = Version(changed) });
        AssertRoute(Quotes(p)[1], admin, special);
        var revised = special with { Name = "新总部", Steps = regular.Steps };
        var unassigned = await Send(a, SettingsPath, new SalesConfigurationInput(Version(changed), [revised, regular], regular.Id, []), true);
        Assert.Empty((await Read(o, SettingsPath)).GetProperty("assignments").EnumerateArray());
        p = await Send(c1, QuotePath(p, 1) + "/decision", new SalesDecisionInput(Version(p), 0, false, "请再调整"));
        p = await Draft(owner, id, p);
        p = await Send(a, QuotePath(p, 2) + "/submit", new SalesQuoteSubmitInput(Version(p), Version(unassigned)));
        Assert.True(JsonElement.DeepEquals(rejected, Quotes(p)[0]));
        AssertRoute(Quotes(p)[0], owner, regular);
        AssertRoute(Quotes(p)[1], admin, special);
        AssertRoute(Quotes(p)[2], admin, regular);
    }

    [Fact]
    public async Task InvalidAssignedApproversCannotBeSkippedOrReplacedWithTheDefaultRoute()
    {
        var sales = await Login(); var first = await Login(); var second = await Login(); var reviewer = await Login(Role.User);
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client; using var r = reviewer.Client;
        var (_, draft) = await ReadyDraft(sales, sales);
        var path = QuotePath(draft) + "/submit";
        var main = Route("通用", first, second);
        var assigned = Route("特殊", first, sales);
        var config = new SalesConfigurationInput(Version(await Read(client, SettingsPath)), [main, assigned], main.Id, [new(sales.UserId, assigned.Id)]);
        var saved = await Send(client, SettingsPath, config, true);
        await BadRequest(client, path, new SalesQuoteSubmitInput(Version(draft), Version(saved)));
        var roleId = await GrantProjectAccess(sales, reviewer);
        assigned = assigned with { Steps = [new("初审", reviewer.UserId), new("终审", second.UserId)] };
        var changed = await Send(client, SettingsPath, config with { Version = Version(saved), Routes = [main, assigned] }, true);
        var submit = new SalesQuoteSubmitInput(Version(draft), Version(changed));
        await BadRequest(client, path, submit);
        await Send(client, $"/api/admin/roles/{roleId}", new { name = $"项目审批{roleId:N}", permissions = PermissionCatalog.Codes }, true);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var account = db.Users.Where(u => u.Id == reviewer.UserId);
        await account.ExecuteUpdateAsync(s => s.SetProperty(u => u.EmailConfirmed, false), Token);
        await BadRequest(client, path, submit);
        await account.ExecuteUpdateAsync(s => s.SetProperty(u => u.EmailConfirmed, true).SetProperty(u => u.IsDisabled, true), Token);
        await BadRequest(client, path, submit);
        await account.ExecuteUpdateAsync(s => s.SetProperty(u => u.IsDisabled, false), Token);
        var p = await Send(client, path, submit);
        AssertRoute(Quotes(p)[0], sales, assigned);
        Assert.Equal("pending", Quotes(p)[0].GetProperty("steps")[0].GetProperty("status").GetString());
    }

    [Fact]
    public async Task SimpleQuotesPrefillFromProjectAndOnlyAcceptTwoAmountsOnTheirOwnEndpoint()
    {
        var sales = await Login(); using var client = sales.Client;
        var reviewer = await Login(); using var r = reviewer.Client;
        var input = (await Input(sales)) with { OpportunityAmount = 100.05m, EstimatedGrossProfit = 20.07m };
        var project = ProjectRow(input, 4);
        await SaveBoardRows(project);
        var root = $"/api/sales-projects/{project.Id}/quotes";
        var version = project.Version;
        await BadRequest(client, root, new { version, kind = "unknown" });
        await BadRequest(client, root, new { version, kind = "simple", status = "approved" });
        var p = await Send(client, root, new { version });
        AssertDraft(Quotes(p)[0]);
        var standard = QuotePath(p);
        var approvalVersion = await Configure(sales, reviewer);
        await BadRequest(client, standard + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        p = await Send(client, root, new { version = Version(p), kind = "simple" });
        var draft = Quotes(p)[1];
        Assert.Equal("simple", draft.GetProperty("kind").GetString());
        Assert.Equal(100.05m, draft.GetProperty("total").GetDecimal());
        Assert.Equal(79.98m, draft.GetProperty("costTotal").GetDecimal());
        Assert.Empty(draft.GetProperty("lines").EnumerateArray());
        Assert.Empty(draft.GetProperty("partners").EnumerateArray());
        var simple = QuotePath(p, 1);
        version = Version(p);
        var edit = new SalesSimpleQuoteInput(version, 20.01m, 30.03m);
        await BadRequest(client, standard + "/simple", edit, true);
        await BadRequest(client, simple, QuoteEdit(p), true);
        await BadRequest(client, simple + "/copy", new { version, kind = "standard" });
        foreach (var invalid in new object[] { new { version, total = 1 }, new { version, costTotal = 0 },
            new { total = 1, costTotal = 0 }, new { version, total = "1", costTotal = 0 }, new { version, total = 1, costTotal = "0" },
            new { version, total = 1, costTotal = 0, lines = Array.Empty<object>() }, new { version, total = 1, costTotal = 0, grossProfit = 1 },
            edit with { Total = 0 }, edit with { CostTotal = -0.01m }, edit with { Total = 1.001m }, edit with { CostTotal = 1.001m } })
            await BadRequest(client, simple + "/simple", invalid, true);
        p = await Send(client, simple + "/simple", edit, true);
        await ExpectStatus(client, HttpMethod.Put, simple + "/simple", edit, HttpStatusCode.Conflict);
        p = await Send(client, simple + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        await BadRequest(client, simple + "/simple", edit with { Version = Version(p) }, true);
        p = await Send(r, simple + "/decision", new SalesDecisionInput(Version(p), 0, true, "确认"));
        var approved = Quotes(p)[1];
        Assert.Equal(edit.Total, approved.GetProperty("total").GetDecimal());
        Assert.Equal(edit.CostTotal, approved.GetProperty("costTotal").GetDecimal());
        var board = await Read(client, $"/api/sales-projects/board?customerId={input.CustomerId}");
        var summary = board.GetProperty("summary");
        Assert.Equal(1, summary.GetProperty("approvedCount").GetInt32());
        Assert.Equal(edit.Total, summary.GetProperty("approvedAmount").GetDecimal());
        Assert.Equal(edit.CostTotal, summary.GetProperty("quoteCostAmount").GetDecimal());
    }

    [Fact]
    public async Task SelfApprovalUsesTheFrozenRouteButStillRequiresCurrentPermissions()
    {
        var admin = await Login(); using var a = admin.Client;
        var owner = await Login(Role.User); using var o = owner.Client;
        await GrantProjectAccess(admin, owner);
        var (id, p) = await ReadyDraft(admin, owner);
        p = await Send(o, $"/api/sales-projects/{id}/quotes", new { version = Version(p), kind = "simple" });
        var path = QuotePath(p, 1);
        var route = Route("允许自审", owner) with { AllowSelfApproval = true };
        var config = new SalesConfigurationInput(Version(await Read(a, SettingsPath)), [route], route.Id, []);
        var saved = await Send(a, SettingsPath, config, true);
        var submit = new SalesQuoteSubmitInput(Version(p), Version(saved));
        await BadRequest(o, path + "/submit", submit);
        var roleId = await GrantAccess(admin, PermissionCatalog.ProjectsApprove, owner);
        p = await Send(o, path + "/submit", submit);
        AssertRoute(Quotes(p)[1], owner, route);
        await BadRequest(o, QuotePath(p) + "/submit", submit with { Version = Version(p) });
        var changed = await Send(a, SettingsPath, config with { Version = Version(saved), Routes = [route with { AllowSelfApproval = false }] }, true);
        var decision = new SalesDecisionInput(Version(p), 0, true, "已核对");
        await BadRequest(a, path + "/decision", decision);
        using var revoke = await a.DeleteAsync($"/api/admin/roles/users/{owner.UserId}/{roleId}", Token);
        revoke.EnsureSuccessStatusCode();
        await ExpectStatus(o, HttpMethod.Post, path + "/decision", decision, HttpStatusCode.Forbidden);
        using var restore = await a.PutAsync($"/api/admin/roles/users/{owner.UserId}/{roleId}", null, Token);
        restore.EnsureSuccessStatusCode();
        p = await Send(o, path + "/decision", decision);
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.Equal("approved", Quotes(p)[1].GetProperty("status").GetString());
        p = await Send(o, path + "/copy", new SalesVersionInput(Version(p)));
        AssertDraft(Quotes(p)[2], Quotes(p)[1]);
        p = await Send(o, path + "/withdraw", new SalesVersionInput(Version(p)));
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        await BadRequest(o, QuotePath(p, 2) + "/submit", new SalesQuoteSubmitInput(Version(p), Version(changed)));
    }

    [Fact]
    public async Task ApprovedSimpleQuoteWithoutSubmitterNeedsItsSoleApproverAndManagementRightsToWithdraw()
    {
        var admin = await Login(); using var client = admin.Client;
        var other = await Login(); using var o = other.Client;
        var input = await Input(admin);
        SalesProject Approved(int stage, Guid reviewer)
        {
            var row = ProjectRow(input, stage, stage == 7 ? "won" : "open");
            var content = row.Read();
            var quote = content.CreateQuote(kind: "simple");
            quote.Total = 15;
            quote.CostTotal = 8;
            quote.Status = "approved";
            quote.SubmittedAt = DateTimeOffset.UtcNow;
            quote.Steps = [new() { UserId = reviewer, Status = "approved", DecidedAt = DateTimeOffset.UtcNow }];
            if (stage == 7) {
                row.CompletedDate = null;
                content.Events.Add(new(DateTimeOffset.UtcNow, reviewer, "管理员", "undatedClose", "原记录缺少完结日期"));
            }
            row.Write(content);
            return row;
        }
        var member = await Login(Role.User); using var m = member.Client;
        await GrantProjectAccess(admin, member);
        var bidding = Approved(5, admin.UserId);
        var closed = Approved(7, admin.UserId);
        var procurement = Approved(4, member.UserId);
        await SaveBoardRows(bidding, closed, procurement);
        const string inbox = "/api/sales-projects/approvals";
        Assert.Empty((await Read(client, inbox)).GetProperty("items").EnumerateArray());
        var handled = (await Read(client, inbox + "?handled=true")).GetProperty("items");
        Assert.Equal(new[] { bidding.Id, closed.Id }.Order(), OptionIds(handled));
        var archived = await Detail(admin, closed.Id);
        Assert.Equal(JsonValueKind.Null, archived.GetProperty("completedDate").ValueKind);
        await ExpectStatus(client, HttpMethod.Post, QuotePath(archived) + "/withdraw", new SalesVersionInput(closed.Version), HttpStatusCode.Conflict);
        var p = await Detail(admin, bidding.Id);
        var path = QuotePath(p) + "/withdraw";
        await BadRequest(client, path, new SalesVersionInput(Version(p)));
        p = await Send(client, $"/api/sales-projects/{bidding.Id}/rollback", new SalesRollbackInput(Version(p), 4));
        await ExpectStatus(o, HttpMethod.Post, path, new SalesVersionInput(Version(p)), HttpStatusCode.Forbidden);
        await ExpectStatus(m, HttpMethod.Post, QuotePath(await Detail(admin, procurement.Id)) + "/withdraw",
            new SalesVersionInput(procurement.Version), HttpStatusCode.Forbidden);
        var withdrawn = await Send(client, path, new SalesVersionInput(Version(p)));
        Assert.Equal("withdrawn", Quotes(withdrawn)[0].GetProperty("status").GetString());
        Assert.True(JsonElement.DeepEquals(Quotes(p)[0].GetProperty("steps"), Quotes(withdrawn)[0].GetProperty("steps")));
    }

    [Fact]
    public async Task IntegratedQuotePreservesOrderedGroupsAndPartnersAndCalculatesBothTotals()
    {
        var sales = await Login(); using var client = sales.Client;
        var id = (await Send(client, "/api/sales-projects", await Input(sales))).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var project = await Detail(sales, id);
        Assert.False(project.GetProperty("content").TryGetProperty("costSheet", out _));
        await ExpectStatus(client, HttpMethod.Put, root + "/cost-sheet", new { version = Version(project) }, HttpStatusCode.NotFound);
        var empty = await Send(client, root + "/quotes", new SalesVersionInput(Version(project)));
        Assert.False(Quotes(empty)[0].TryGetProperty("discountRate", out _));
        Assert.Empty(Quotes(empty)[0].GetProperty("companyRoles").EnumerateArray());
        Assert.Equal(0, Quotes(empty)[0].GetProperty("winningTier").GetInt32());
        Assert.Empty(Quotes(empty)[0].GetProperty("partners").EnumerateArray());
        AssertJson(Quotes(empty)[0].GetProperty("pricing"), new { mode = "discount", gateway = 0, cloud = 0, service = 0, total = 0,
            rates = new { gateway = 1, cloud = 1, service = 1 } });
        var first = await AddChannel(client, $"分销商-{id:N}");
        var second = await AddChannel(client, $"集成商-{id:N}");
        if (first.Id.CompareTo(second.Id) < 0) (first, second) = (second, first);
        var edit = new SalesQuoteInput(Version(empty), new string('注', 4000), new("discount", 0, 0, 0, 0, new(0.4m, 0.001m, 1)),
            ["售前支持", "商务推进"], 1, [new(first.Id, 20, ["过单垫资"]), new(second.Id, 19, ["实施交付", "售后维保"])], [
                new(7, "设备", "gateway", "主机", "标准", 2, "套", 15, 12.35m, 24.70m, "13%", "含配件"),
                new(7, "设备", "gateway", "许可", "", 0.5m, "年", 0.03m, 0.01m, 0.01m, "13%", ""),
                new(2, "服务", "service", "交付", "现场", 1, "项", 0, 0, 0, "", "赠送")]);
        var saved = await Send(client, QuotePath(empty), edit, true);
        Assert.Equal(edit.Version + 1, Version(saved));
        var quote = Assert.Single(Quotes(saved).EnumerateArray());
        AssertJson(quote.GetProperty("lines"), edit.Lines);
        Assert.All(quote.GetProperty("lines").EnumerateArray(), line => Assert.False(line.TryGetProperty("listPrice", out _)));
        AssertJson(quote.GetProperty("companyRoles"), edit.CompanyRoles);
        Assert.Equal(edit.WinningTier, quote.GetProperty("winningTier").GetInt32());
        AssertJson(quote.GetProperty("partners"), new[] {
            new { channelId = first.Id, name = first.FullName, amount = 20, roles = new[] { "过单垫资" } },
            new { channelId = second.Id, name = second.FullName, amount = 19, roles = new[] { "实施交付", "售后维保" } }
        });
        Assert.Empty(saved.GetProperty("channels").EnumerateArray());
        Assert.Equal(edit.Note, quote.GetProperty("note").GetString());
        AssertJson(quote.GetProperty("pricing"), edit.Pricing);
        Assert.Equal(24.71m, quote.GetProperty("total").GetDecimal());
        Assert.Equal(30.02m, quote.GetProperty("costTotal").GetDecimal());
        Assert.True(JsonElement.DeepEquals(quote, Quotes(await Detail(sales, id))[0]));
        var copy = await Send(client, QuotePath(saved) + "/copy", new SalesVersionInput(Version(saved)));
        AssertDraft(Quotes(copy)[1], quote);
    }

    [Fact]
    public async Task ContractRowsSurviveApprovalAndCopyButNeverProvidePricesOrReplaceManualQuotes()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var path = QuotePath(draft);
        Assert.False(Quotes(draft)[0].TryGetProperty("contractRows", out _));
        List<ProjectQuoteContractRow> rows = [
            new("group", "7", " 设备 ", "", "", "", "", "组备注", 24.75m, true),
            new("note", "7.1", "安装说明", "", "", "", "", "提前预约", null, true),
            new("blank", "", "", "", "", "", "", "", 12, false),
            new("item", "7.2", " 主机 ", "标准\n含配件", "1,000.00", "套", "13%", "原备注", 40, false),
            new("item", "7.3", "交付", "", "", "", "6%", "", null, true)];
        var edit = QuoteEdit(draft) with { ContractRows = rows, Lines = [
            new(1, "设备", "gateway", "主机", "标准\n含配件", 1000, "套", 2, 3, 3000, "13%", "原备注\n组备注\n7.1 安装说明\n提前预约"),
            new(1, "设备", "gateway", "交付", "", 1.25m, "项", 4, 8, 10, "6%", "")] };
        await BadRequest(client, path, edit with { Lines = [edit.Lines[1], edit.Lines[0]] }, true);
        var forged = JsonSerializer.SerializeToNode(edit, ProjectJson.Options)!;
        forged["contractRows"]![3]!["listPrice"] = 99;
        await BadRequest(client, path, forged, true);
        Assert.True(JsonElement.DeepEquals(draft, await Detail(sales, id)));

        var saved = await Send(client, path, edit, true);
        AssertJson(Quotes(await Detail(sales, id))[0].GetProperty("contractRows"), rows);
        var pending = await Send(client, path + "/submit", new SalesQuoteSubmitInput(Version(saved), await Configure(sales, first, second)));
        var reviewed = await Send(c1, path + "/decision", new SalesDecisionInput(Version(pending), 0, true, ""));
        var approved = await Send(c2, path + "/decision", new SalesDecisionInput(Version(reviewed), 1, true, ""));
        var original = Quotes(approved)[0];
        AssertJson(original.GetProperty("contractRows"), rows);
        Assert.Equal(3010m, original.GetProperty("total").GetDecimal());
        Assert.Equal(2005m, original.GetProperty("costTotal").GetDecimal());
        var copy = await Send(client, path + "/copy", new SalesVersionInput(Version(approved)));
        AssertDraft(Quotes(copy)[1], original);
        var changed = edit with { Version = Version(copy), Lines = [edit.Lines[0] with { UnitPrice = 5, Amount = 5000 }, edit.Lines[1]] };
        var updated = await Send(client, QuotePath(copy, 1), changed, true);
        AssertJson(Quotes(updated)[1].GetProperty("contractRows"), rows);
        Assert.Equal(5010m, Quotes(updated)[1].GetProperty("total").GetDecimal());
        var manual = await Send(client, QuotePath(updated, 1), QuoteEdit(updated), true);
        Assert.False(Quotes(manual)[1].TryGetProperty("contractRows", out _));
        Assert.True(JsonElement.DeepEquals(original, Quotes(manual)[0]));
    }

    [Fact]
    public async Task SubmissionLocksAndRefreshesQuoteChannelsButDeletedChannelsRemainInHistoryAndCopies()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var path = QuotePath(draft);
        var channel = await AddChannel(client, $"渠道-{id:N}");
        var edit = QuoteEdit(draft) with { WinningTier = 1, Partners = [new(channel.Id, 15, ["商务推进"])] };
        var saved = await Send(client, path, edit, true);
        var submit = new SalesQuoteSubmitInput(Version(saved), await Configure(sales, first, second));
        await BadRequest(client, path + "/submit", new { submit.Version, submit.ApprovalVersion,
            partners = new[] { new { channelId = channel.Id, name = "冒名渠道" } } });

        // A concurrent rename must commit before the submission can snapshot the channel.
        var renamed = channel.FullName + "更名";
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(Token);
        await db.Channels.Where(c => c.Id == channel.Id).ExecuteUpdateAsync(s => s.SetProperty(c => c.FullName, renamed), Token);
        var submission = Send(client, path + "/submit", submit);
        await WaitForBlockedRequest(db, submission);
        await tx.CommitAsync(Token);
        var pending = await submission;
        var snapshot = new ProjectQuotePartner(channel.Id, renamed, 15, ["商务推进"]);
        AssertJson(Quotes(pending)[0].GetProperty("partners"), new[] { snapshot });

        await Send(client, $"/api/channels/{channel.Id}", new ChannelInput(renamed + "再次更名", "Core"), true);
        Assert.True(JsonElement.DeepEquals(pending, await Detail(sales, id)));
        using var removed = await client.DeleteAsync($"/api/channels/{channel.Id}", Token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.True(JsonElement.DeepEquals(pending, await Detail(sales, id)));
        var inbox = await Read(c1, "/api/sales-projects/approvals");
        AssertJson(Assert.Single(inbox.GetProperty("items").EnumerateArray()).GetProperty("quote").GetProperty("partners"), new[] { snapshot });
        var rejected = await Send(c1, path + "/decision", new SalesDecisionInput(Version(pending), 0, false, "调整报价"));
        AssertJson(Quotes(rejected)[0].GetProperty("partners"), new[] { snapshot });
        var copy = await Send(client, path + "/copy", new SalesVersionInput(Version(rejected)));
        AssertDraft(Quotes(copy)[1], Quotes(rejected)[0]);
        var copyPath = QuotePath(copy, 1);
        var replacement = await AddChannel(client, renamed);
        await BadRequest(client, copyPath, edit with { Version = Version(copy) }, true);
        await BadRequest(client, copyPath + "/submit", submit with { Version = Version(copy) });
        Assert.True(JsonElement.DeepEquals(copy, await Detail(sales, id)));
        var updated = await Send(client, copyPath, edit with { Version = Version(copy),
            Partners = [edit.Partners[0] with { ChannelId = replacement.Id }] }, true);
        AssertJson(Quotes(updated)[1].GetProperty("partners"), new[] { snapshot with { ChannelId = replacement.Id } });
        Assert.True(JsonElement.DeepEquals(Quotes(rejected)[0], Quotes(updated)[0]));
    }

    [Fact]
    public async Task HiddenQuoteChannelsKeepTheirPositionsAcrossEditsSubmissionAndApproval()
    {
        var admin = await Login(); var owner = await Login(Role.User); var reviewer = await Login(Role.User);
        using var a = admin.Client; using var o = owner.Client; using var r = reviewer.Client;
        await GrantProjectAccess(admin, owner, reviewer);
        await GrantAccess(admin, PermissionCatalog.ProjectsApprove, reviewer);
        var (id, draft) = await ReadyDraft(admin, owner);
        var path = QuotePath(draft);
        var first = await AddChannel(a, $"渠道甲-{id:N}");
        var second = await AddChannel(a, $"渠道乙-{id:N}");
        var edit = QuoteEdit(draft) with { Partners = [new(first.Id, 12, ["商务推进"]), new(second.Id, 14, ["实施交付"])] };
        await ExpectStatus(o, HttpMethod.Put, path, edit, HttpStatusCode.Forbidden);
        var roleId = await GrantAccess(admin, PermissionCatalog.ChannelsAccess, owner);
        var options = ChannelOptions(await Read(o, "/api/channels/options"));
        Assert.Contains(first, options);
        Assert.Contains(second, options);
        var saved = await Send(o, path, edit, true);
        AssertJson(Quotes(saved)[0].GetProperty("partners"), new ProjectQuotePartner[] {
            new(first.Id, first.FullName, 12, ["商务推进"]), new(second.Id, second.FullName, 14, ["实施交付"]) });
        using var revoke = await a.DeleteAsync($"/api/admin/roles/users/{owner.UserId}/{roleId}", Token);
        revoke.EnsureSuccessStatusCode();

        static void AssertHidden(JsonElement quote, SalesQuoteInput input) =>
            AssertJson(quote.GetProperty("partners"), input.Partners.Select(p => new { channelId = (Guid?)null, name = (string?)null, p.Amount, p.Roles }));
        AssertHidden(Quotes(await Detail(owner, id))[0], edit);
        var update = QuoteEdit(saved) with { Partners = [new(null, 13, ["售前支持"]), new(null, 16, ["实施交付", "售后维保"])] };
        foreach (var invalid in new List<SalesQuotePartnerInput>[] {
            [], [update.Partners[0]], [.. update.Partners, new(null, 18, ["商务推进"])],
            [edit.Partners[0], update.Partners[1]], [edit.Partners[1], edit.Partners[0]] })
            await ExpectStatus(o, HttpMethod.Put, path, update with { Partners = invalid }, HttpStatusCode.Forbidden);
        var missing = JsonSerializer.SerializeToNode(update, JsonSerializerOptions.Web)!;
        Assert.True(missing["partners"]![0]!.AsObject().Remove("channelId"));
        await BadRequest(o, path, missing, true);
        Assert.True(JsonElement.DeepEquals(saved, await Detail(admin, id)));

        var edited = await Send(o, path, update, true);
        AssertHidden(Quotes(edited)[0], update);
        var expected = new ProjectQuotePartner[] {
            new(first.Id, first.FullName, 13, ["售前支持"]), new(second.Id, second.FullName, 16, ["实施交付", "售后维保"]) };
        AssertJson(Quotes(await Detail(admin, id))[0].GetProperty("partners"), expected);
        var submitted = await Send(o, path + "/submit", new SalesQuoteSubmitInput(Version(edited), await Configure(admin, reviewer, admin)));
        AssertHidden(Quotes(submitted)[0], update);
        const string inbox = "/api/sales-projects/approvals";
        AssertHidden(Assert.Single((await Read(r, inbox)).GetProperty("items").EnumerateArray()).GetProperty("quote"), update);
        var reviewed = await Send(r, path + "/decision", new SalesDecisionInput(Version(submitted), 0, true, "同意"));
        AssertHidden(Quotes(reviewed)[0], update);
        AssertHidden(Assert.Single((await Read(r, inbox + "?handled=true")).GetProperty("items").EnumerateArray()).GetProperty("quote"), update);
        var approved = await Send(a, path + "/decision", new SalesDecisionInput(Version(reviewed), 1, true, "同意"));
        AssertJson(Quotes(approved)[0].GetProperty("partners"), expected);
        var copy = await Send(o, path + "/copy", new SalesVersionInput(Version(approved)));
        Assert.All(Quotes(copy).EnumerateArray(), q => AssertHidden(q, update));
        AssertJson(Quotes(await Detail(admin, id))[1].GetProperty("partners"), expected);
    }

    [Fact]
    public async Task AllocatedAmountsSurviveCopyAndSubmissionAndAreRecheckedEvenWhenTotalsMatch()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, p) = await ReadyDraft(sales, sales);
        var rates = new ProjectQuoteRates(0.5m, 0.001m, 1);
        var channel = await AddChannel(client, $"分销商-{id:N}");
        var pricing = new SalesQuoteInput(Version(p), "按分项报价", new("categoryTotal", 10, 0, 0, 0, rates),
            ["售前支持"], 1, [new(channel.Id, 15, ["过单垫资"])], [
                new(1, "设备", "gateway", "网关", "", 3, "台", 2, 3.33m, 10, "13%", ""),
                new(2, "云订阅", "cloud", "授权", "", 4, "月", 1, 0, 0, "6%", "")]);
        await BadRequest(client, QuotePath(p), pricing with { Lines = [pricing.Lines[0], pricing.Lines[1] with { UnitPrice = 0.01m }] }, true);
        p = await Send(client, QuotePath(p), pricing, true);
        var original = Quotes(p)[0];
        AssertJson(original.GetProperty("pricing"), pricing.Pricing);
        AssertJson(original.GetProperty("lines"), pricing.Lines);
        Assert.Equal(10m, original.GetProperty("total").GetDecimal());
        p = await Send(client, QuotePath(p) + "/copy", new SalesVersionInput(Version(p)));
        AssertDraft(Quotes(p)[1], original);

        var path = QuotePath(p, 1);
        var gateway = pricing.Lines[0] with { UnitPrice = 2, Amount = 6.01m };
        var cloud = pricing.Lines[1] with { UnitPrice = 1, Amount = 4 };
        var edit = pricing with { Version = Version(p), Note = "整单报价", Pricing = new("total", 0, 0, 0, 10.01m, rates),
            CompanyRoles = ["中标投标"], WinningTier = 0, Partners = [new(channel.Id, 15, ["过单垫资", "商务推进"])], Lines = [gateway, cloud] };
        var forged = edit with { Lines = [gateway with { Amount = 6 }, cloud with { Amount = 4.01m }] };
        await BadRequest(client, path, forged, true);
        await BadRequest(client, path, edit with { Lines = [gateway with { UnitPrice = 2.01m }, cloud] }, true);
        p = await Send(client, path, edit, true);
        var submit = new SalesQuoteSubmitInput(Version(p), await Configure(sales, first, second));

        // A corrupted draft may still have plausible sales totals and rounded unit prices.
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var row = await db.SalesProjects.SingleAsync(x => x.Id == id, Token);
        var content = row.Read();
        foreach (var lines in new List<ProjectQuoteLine>[] { forged.Lines, [gateway, cloud with { UnitPrice = 0.99m }] }) {
            content.Quotes[1].Lines = lines;
            row.Write(content);
            await db.SaveChangesAsync(Token);
            await BadRequest(client, path + "/copy", new SalesVersionInput(Version(p)));
            await BadRequest(client, path + "/submit", submit);
        }
        content.Quotes[1].Lines = edit.Lines;
        content.Quotes[1].WinningTier = 2;
        row.Write(content);
        await db.SaveChangesAsync(Token);
        await BadRequest(client, path + "/copy", new SalesVersionInput(Version(p)));
        await BadRequest(client, path + "/submit", submit);
        content.Quotes[1].WinningTier = 0;
        content.Quotes[1].Partners.Add(content.Quotes[1].Partners[0] with { Name = "同一渠道的旧名称" });
        row.Write(content);
        await db.SaveChangesAsync(Token);
        await BadRequest(client, path + "/copy", new SalesVersionInput(Version(p)));
        await BadRequest(client, path + "/submit", submit);
        p = await Send(client, path, edit with { Version = Version(p) }, true);
        p = await Send(client, path + "/submit", submit with { Version = Version(p) });
        var submitted = Quotes(p)[1];
        Assert.Equal("pending", submitted.GetProperty("status").GetString());
        AssertJson(submitted.GetProperty("pricing"), edit.Pricing);
        AssertJson(submitted.GetProperty("companyRoles"), edit.CompanyRoles);
        Assert.Equal(edit.WinningTier, submitted.GetProperty("winningTier").GetInt32());
        AssertJson(submitted.GetProperty("partners"), new[] {
            new { channelId = channel.Id, name = channel.FullName, edit.Partners[0].Amount, edit.Partners[0].Roles }
        });
        AssertJson(submitted.GetProperty("lines"), edit.Lines);
        Assert.Equal(10.01m, submitted.GetProperty("total").GetDecimal());
        Assert.Equal(10m, submitted.GetProperty("costTotal").GetDecimal());
        Assert.True(JsonElement.DeepEquals(original, Quotes(p)[0]));

        // Approval checks the saved chain without recalculating or rewriting the submitted quote.
        await db.Entry(row).ReloadAsync(Token);
        var snapshot = row.Content;
        var pending = row.Read();
        pending.Quotes[1].Partners[0] = pending.Quotes[1].Partners[0] with { Roles = [] };
        row.Write(pending);
        await db.SaveChangesAsync(Token);
        try {
            await BadRequest(c1, path + "/decision", new SalesDecisionInput(Version(p), 0, true, "通过"));
        }
        finally {
            row.Content = snapshot;
            await db.SaveChangesAsync(Token);
        }
    }

    [Fact]
    public async Task QuoteRejectsIncompleteOrForgedPricingAndSharesTheStageVersion()
    {
        var sales = await Login(); using var client = sales.Client;
        var id = (await Send(client, "/api/sales-projects", await Input(sales))).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var initial = await Draft(sales, id, await Detail(sales, id));
        var path = QuotePath(initial);
        var channel = await AddChannel(client, $"分销商-{id:N}");
        var edit = QuoteEdit(initial) with { Partners = [new(channel.Id, 12, ["过单垫资"])] };
        await BadRequest(client, path, new { edit.Version, edit.Note,
            lines = new[] { new { name = "旧报价", specification = "", quantity = 1, unit = "套", unitPrice = 10 } } }, true);
        var body = JsonSerializer.SerializeToNode(edit, JsonSerializerOptions.Web)!.AsObject();
        Assert.False(body.ContainsKey("contractRows"));
        var rates = body["pricing"]!["rates"]!.AsObject();
        foreach (var section in new[] { body, body["pricing"]!.AsObject(), rates, body["lines"]![0]!.AsObject(), body["partners"]![0]!.AsObject() }) {
            foreach (var (key, value) in section.ToArray()) {
                section.Remove(key);
                await BadRequest(client, path, body, true);
                section[key] = value;
            }
        }
        foreach (var field in new[] { "total", "costTotal", "discountRate" }) {
            body[field] = 1;
            await BadRequest(client, path, body, true);
            body.Remove(field);
        }
        body["winningTier"] = "0";
        await BadRequest(client, path, body, true);
        body["winningTier"] = 0;
        var partner = body["partners"]![0]!.AsObject();
        foreach (var field in new[] { "name", "contribution", "grossProfit" }) {
            partner[field] = "旧字段";
            await BadRequest(client, path, body, true);
            partner.Remove(field);
        }
        partner["amount"] = "12";
        await BadRequest(client, path, body, true);
        partner["amount"] = 12;
        rates["other"] = 1;
        await BadRequest(client, path, body, true);
        rates.Remove("other");
        rates["cloud"] = "1";
        await BadRequest(client, path, body, true);
        rates["cloud"] = 1;
        body["pricing"]!["cloud"] = "0";
        await BadRequest(client, path, body, true);
        body["pricing"]!["cloud"] = 0;
        body["lines"]![0]!["amount"] = "10";
        await BadRequest(client, path, body, true);
        body["lines"]![0]!["amount"] = 10;
        body["lines"]![0]!["listPrice"] = 10;
        await BadRequest(client, path, body, true);
        body["lines"]![0]!.AsObject().Remove("listPrice");
        body["lines"]![0]!["costPrice"] = "0";
        await BadRequest(client, path, body, true);
        await BadRequest(client, path, edit with { Note = new string('注', 4001) }, true);
        await BadRequest(client, path, edit with { Lines = [null!] }, true);
        await BadRequest(client, path, edit with { Partners = [null!] }, true);
        foreach (var invalid in new Guid?[] { null, Guid.Empty, Guid.NewGuid() })
            await BadRequest(client, path, edit with { Partners = [edit.Partners[0] with { ChannelId = invalid }] }, true);
        await BadRequest(client, path, edit with { Partners = [edit.Partners[0], edit.Partners[0] with { Amount = 20 }] }, true);
        await BadRequest(client, path, edit with { CompanyRoles = null! }, true);
        await BadRequest(client, path, edit with { CompanyRoles = ["商务推进", "商务推进"] }, true);
        await BadRequest(client, path, edit with { WinningTier = -1 }, true);
        await BadRequest(client, path, edit with { WinningTier = 2 }, true);
        foreach (var roles in new string[][] { null!, [], ["供货"], ["实施交付", "实施交付"] })
            await BadRequest(client, path, edit with { Partners = [edit.Partners[0] with { Roles = roles }] }, true);
        await BadRequest(client, path, edit with { Lines = [] }, true);
        await BadRequest(client, path, edit with { Pricing = null! }, true);
        await BadRequest(client, path, edit with { Pricing = edit.Pricing with { Service = 80 } }, true);
        foreach (var invalid in new ProjectQuoteRates[] { null!, new(1, 0, 1), new(1, 1, 80), new(0.1234m, 1, 1) })
            await BadRequest(client, path, edit with { Pricing = edit.Pricing with { Rates = invalid } }, true);
        await BadRequest(client, path, edit with { Lines = [edit.Lines[0] with { UnitPrice = 10.001m }] }, true);
        await BadRequest(client, path, edit with { Lines = [edit.Lines[0] with { Amount = 9 }] }, true);
        Assert.True(JsonElement.DeepEquals(initial, await Detail(sales, id)));

        var writes = await Task.WhenAll(client.PutAsJsonAsync(path, edit, Token),
            client.PutAsJsonAsync(root + "/stage", FirstStage(edit.Version), Token));
        using var accepted = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.Conflict);
        var latest = await Detail(sales, id);
        Assert.Equal(edit.Version + 1, Version(latest));
        Assert.True(JsonElement.DeepEquals(await accepted.Content.ReadFromJsonAsync<JsonElement>(Token), latest));
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await BadRequest(client, path, edit with { Version = Version(latest) }, true);
    }

    [Fact]
    public async Task SimplifiedDiscoveryAllowsSavingAndAdvancingWithoutAQuoteButProcurementRequiresApproval()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = (await Input(sales)) with { ProjectType = "renewal" };
        var id = (await Send(client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}";
        var p = await Detail(sales, id);
        p = await Send(client, path + "/stage", FirstStage(Version(p)), true);
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        p = await Draft(sales, id, p);
        p = await DeleteQuote(client, QuotePath(p), p);
        Assert.Empty(Quotes(p).EnumerateArray());
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        p = await Send(client, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/stage", FilledStage(Version(p), 4), true);
        await AssertProcurementBlocked(client, path, p);
        p = await Draft(sales, id, p);
        await AssertProcurementBlocked(client, path, p);
    }

    [Fact]
    public async Task QuoteDraftsCanBeManagedAcrossStagesButOnlyByOwnerOrAdmin()
    {
        var admin = await Login(); var owner = await Login(Role.User); var viewer = await Login(Role.User);
        using var a = admin.Client; using var o = owner.Client; using var other = viewer.Client;
        await GrantProjectAccess(admin, owner, viewer);
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var id = (await Send(a, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var p = await Draft(owner, id, await Detail(owner, id));
        var path = QuotePath(p);
        var version = new SalesVersionInput(Version(p));
        await ExpectStatus(other, HttpMethod.Post, root + "/quotes", version, HttpStatusCode.Forbidden);
        await ExpectStatus(other, HttpMethod.Post, path + "/copy", version, HttpStatusCode.Forbidden);
        await ExpectStatus(other, HttpMethod.Put, path, QuoteEdit(p), HttpStatusCode.Forbidden);
        await ExpectStatus(other, HttpMethod.Delete, path, version, HttpStatusCode.Forbidden);
        var original = Quotes(p)[0];
        Assert.True(JsonElement.DeepEquals(original, Quotes(await Detail(viewer, id))[0]));
        p = await Send(a, path + "/copy", version);
        AssertDraft(Quotes(p)[1], original);
        var copy = QuotePath(p, 1);
        p = await Send(o, copy, QuoteEdit(p), true);
        Assert.Equal(10m, Quotes(p)[1].GetProperty("total").GetDecimal());
        Assert.True(JsonElement.DeepEquals(original, Quotes(p)[0]));
        var edited = Quotes(p)[1];
        p = await Send(o, root + "/stage", FirstStage(Version(p)), true);
        p = await Send(o, root + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(a, path, new SalesQuoteInput(Version(p), "单独计费", ProjectQuotePricing.Default, [], 0, [],
            [new(1, "实施", "service", "服务", "现场", 2, "天", 40, 80, 160, "6%", "")]), true);
        Assert.Equal(160m, Quotes(p)[0].GetProperty("total").GetDecimal());
        Assert.True(JsonElement.DeepEquals(edited, Quotes(p)[1]));
        p = await DeleteQuote(a, path, p);
        Assert.True(JsonElement.DeepEquals(edited, Assert.Single(Quotes(p).EnumerateArray())));
        await BadRequest(o, path + "/copy", new SalesVersionInput(Version(p)));
        await BadRequest(o, path, QuoteEdit(p), true);
        await ExpectStatus(o, HttpMethod.Delete, path, new SalesVersionInput(Version(p)), HttpStatusCode.BadRequest);
        p = await Draft(admin, id, p);
        Assert.Distinct(Quotes(p).EnumerateArray().Select(q => q.GetProperty("code").GetString()));
        p = await Send(o, root + "/stage", FilledStage(Version(p), 2), true);
        p = await Send(o, root + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(o, copy + "/copy", new SalesVersionInput(Version(p)));
        AssertDraft(Quotes(p)[2], edited);
        p = await DeleteQuote(o, copy, p);
        Assert.Equal(2, Quotes(p).GetArrayLength());
        Assert.True(JsonElement.DeepEquals(Quotes(p), Quotes(await Detail(owner, id))));
    }

    [Fact]
    public async Task ConcurrentSubmissionsShareTheProjectVersionAndOnlyOneQuoteCanOccupyProcurement()
    {
        var admin = await Login(); var first = await Login(); var second = await Login(); var viewer = await Login(Role.User);
        using var client = admin.Client; using var c1 = first.Client; using var c2 = second.Client; using var other = viewer.Client;
        await GrantProjectAccess(admin, viewer);
        var (id, draft) = await ReadyDraft(admin, admin);
        var approvalVersion = await Configure(admin, first, second);
        var p = await Draft(admin, id, draft);
        var paths = new[] { QuotePath(p), QuotePath(p, 1) };
        var submit = new SalesQuoteSubmitInput(Version(p), approvalVersion);
        await ExpectStatus(other, HttpMethod.Post, paths[0] + "/submit", submit, HttpStatusCode.Forbidden);
        await BadRequest(client, $"/api/sales-projects/{id}/quotes/{Guid.NewGuid()}/submit", submit);
        var writes = await Task.WhenAll(paths.Select(path => client.PostAsJsonAsync(path + "/submit", submit, Token)));
        using var accepted = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.Conflict);
        var winner = writes[0].IsSuccessStatusCode ? 0 : 1;
        var loser = 1 - winner;
        var pending = await Detail(admin, id);
        Assert.Equal(Version(p) + 1, Version(pending));
        Assert.True(JsonElement.DeepEquals(Quotes(await accepted.Content.ReadFromJsonAsync<JsonElement>(Token)), Quotes(pending)));
        Assert.Equal("pending", Quotes(pending)[winner].GetProperty("status").GetString());
        Assert.True(JsonElement.DeepEquals(Quotes(p)[loser], Quotes(pending)[loser]));
        var stale = new SalesVersionInput(Version(p));
        await ExpectStatus(client, HttpMethod.Put, paths[loser], QuoteEdit(p), HttpStatusCode.Conflict);
        await ExpectStatus(client, HttpMethod.Delete, paths[loser], stale, HttpStatusCode.Conflict);
        await ExpectStatus(client, HttpMethod.Post, paths[loser] + "/copy", stale, HttpStatusCode.Conflict);
        await ExpectStatus(client, HttpMethod.Post, paths[winner] + "/withdraw", stale, HttpStatusCode.Conflict);
        await BadRequest(client, paths[loser] + "/submit", submit with { Version = Version(pending) });
        await BadRequest(c1, paths[loser] + "/decision", new SalesDecisionInput(Version(pending), 0, true, ""));
        await BadRequest(client, paths[loser] + "/withdraw", new SalesVersionInput(Version(pending)));
        await ExpectStatus(other, HttpMethod.Post, paths[winner] + "/withdraw", new SalesVersionInput(Version(pending)), HttpStatusCode.Forbidden);
        p = await Send(c1, paths[winner] + "/decision", new SalesDecisionInput(Version(pending), 0, true, "核对无误"));
        p = await Send(c2, paths[winner] + "/decision", new SalesDecisionInput(Version(p), 1, true, "确认"));
        await BadRequest(client, paths[loser] + "/submit", submit with { Version = Version(p) });
        await AssertSubmittedReadOnly(client, paths[winner], p, approvalVersion);
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        var withdrawn = await Send(client, paths[winner] + "/withdraw", new SalesVersionInput(Version(p)));
        AssertWithdrawn(Quotes(p)[winner], Quotes(withdrawn)[winner], admin);
        await AssertProcurementBlocked(client, $"/api/sales-projects/{id}", withdrawn);
        p = await Send(client, paths[loser] + "/submit", submit with { Version = Version(withdrawn) });
        Assert.Equal("pending", Quotes(p)[loser].GetProperty("status").GetString());
        Assert.True(JsonElement.DeepEquals(Quotes(withdrawn)[winner], Quotes(p)[winner]));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OriginalSubmitterCanWithdrawAfterReassignmentAndAloneCanWithdrawApprovedQuotes(bool approve)
    {
        var admin = await Login(); var owner = await Login(Role.User); var replacement = await Login(Role.User);
        var first = await Login(); var second = await Login(); var third = await Login();
        using var a = admin.Client; using var o = owner.Client; using var current = replacement.Client;
        using var c1 = first.Client; using var c2 = second.Client; using var c3 = third.Client;
        await GrantProjectAccess(admin, owner, replacement);
        var input = (await Input(admin)) with { OwnerId = owner.UserId };
        var id = (await Send(a, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var root = $"/api/sales-projects/{id}";
        var p = await MoveToProcurement(owner, id);
        var path = QuotePath(p);
        var approvalVersion = await Configure(admin, first, second, third);
        p = await Send(o, path + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        var submitted = Quotes(p)[0];
        Assert.Equal(input.Name, submitted.GetProperty("projectName").GetString());
        Assert.Equal(p.GetProperty("customerName").GetString(), submitted.GetProperty("customerName").GetString());
        Assert.Equal(p.GetProperty("ownerName").GetString(), submitted.GetProperty("submittedByName").GetString());
        Assert.Equal(owner.UserId, submitted.GetProperty("submittedBy").GetGuid());
        Assert.All(submitted.GetProperty("steps").EnumerateArray(), s => Assert.False(string.IsNullOrWhiteSpace(s.GetProperty("userName").GetString())));
        p = await Send(c1, path + "/decision", new SalesDecisionInput(Version(p), 0, true, "  明细已核对  "));
        if (approve) {
            p = await Send(c2, path + "/decision", new SalesDecisionInput(Version(p), 1, true, "复核通过"));
            p = await Send(c3, path + "/decision", new SalesDecisionInput(Version(p), 2, true, "准予执行"));
        }
        var before = Quotes(p)[0];
        Assert.Equal(approve ? "approved" : "pending", before.GetProperty("status").GetString());
        Assert.Equal("明细已核对", before.GetProperty("steps")[0].GetProperty("opinion").GetString());
        var changed = input with { OwnerId = replacement.UserId, Name = "移交后的项目" };
        p = await Send(a, root + "/basic", new SalesProjectEdit(Version(p), changed), true);
        Assert.True(JsonElement.DeepEquals(before, Quotes(p)[0]));
        var version = new SalesVersionInput(Version(p));
        if (approve) {
            await ExpectStatus(a, HttpMethod.Post, path + "/withdraw", version, HttpStatusCode.Forbidden);
            await ExpectStatus(current, HttpMethod.Post, path + "/withdraw", version, HttpStatusCode.Forbidden);
        }
        p = await Send(o, path + "/withdraw", version);
        var withdrawn = Quotes(p)[0];
        AssertWithdrawn(before, withdrawn, owner);
        Assert.Equal(submitted.GetProperty("submittedByName").GetString(), withdrawn.GetProperty("withdrawnByName").GetString());
        await AssertProcurementBlocked(current, root, p);
        await AssertSubmittedReadOnly(current, path, p, approvalVersion);
        await BadRequest(a, path + "/withdraw", new SalesVersionInput(Version(p)));
        await BadRequest(c2, path + "/decision", new SalesDecisionInput(Version(p), 1, true, "过期决定"));
        const string inbox = "/api/sales-projects/approvals";
        var handled = await Read(c1, inbox + "?handled=true");
        Assert.True(JsonElement.DeepEquals(withdrawn, Assert.Single(handled.GetProperty("items").EnumerateArray()).GetProperty("quote")));
        Assert.Empty((await Read(c2, inbox)).GetProperty("items").EnumerateArray());
        if (!approve) Assert.Empty((await Read(c2, inbox + "?handled=true")).GetProperty("items").EnumerateArray());
        p = await Send(current, path + "/copy", new SalesVersionInput(Version(p)));
        AssertDraft(Quotes(p)[1], withdrawn);
        var copy = QuotePath(p, 1);
        p = await Send(current, copy, QuoteEdit(p), true);
        p = await Send(current, copy + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        Assert.Equal(changed.Name, Quotes(p)[1].GetProperty("projectName").GetString());
        Assert.Equal(replacement.UserId, Quotes(p)[1].GetProperty("submittedBy").GetGuid());
        Assert.Equal(10m, Quotes(p)[1].GetProperty("total").GetDecimal());
        Assert.Equal("pending", Quotes(p)[1].GetProperty("steps")[0].GetProperty("status").GetString());
        Assert.True(JsonElement.DeepEquals(withdrawn, Quotes(p)[0]));
    }

    [Fact]
    public async Task OwnerAndAdminMayWithdrawEachOthersPendingQuotes()
    {
        var admin = await Login(); var owner = await Login(Role.User); var first = await Login(); var second = await Login();
        using var a = admin.Client; using var o = owner.Client; using var c1 = first.Client; using var c2 = second.Client;
        await GrantProjectAccess(admin, owner);
        var (id, p) = await ReadyDraft(admin, owner);
        var approvalVersion = await Configure(admin, first, second);
        var path = QuotePath(p);
        p = await Draft(owner, id, p);
        p = await Send(a, path + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        var pending = Quotes(p)[0];
        Assert.Equal("pending", pending.GetProperty("status").GetString());
        Assert.Equal("draft", Quotes(p)[1].GetProperty("status").GetString());
        p = await Send(o, path + "/withdraw", new SalesVersionInput(Version(p)));
        AssertWithdrawn(pending, Quotes(p)[0], owner);
        Assert.Equal(p.GetProperty("ownerName").GetString(), Quotes(p)[0].GetProperty("withdrawnByName").GetString());
        path = QuotePath(p, 1);
        p = await Send(o, path + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        pending = Quotes(p)[1];
        p = await Send(a, path + "/withdraw", new SalesVersionInput(Version(p)));
        AssertWithdrawn(pending, Quotes(p)[1], admin);
        Assert.Empty((await Read(c1, "/api/sales-projects/approvals")).GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task OnlyProcurementAllowsSubmissionDecisionsAndWithdrawal()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var id = (await Send(client, "/api/sales-projects", await Input(sales))).GetProperty("id").GetGuid();
        var p = await MoveToProcurement(sales, id);
        var path = QuotePath(p);
        var approvalVersion = await Configure(sales, first, second);

        // Change only the stage: a real rollback cannot put a pending quote outside procurement.
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var project = db.SalesProjects.Where(x => x.Id == id);
        async Task RejectOutsideProcurement(Func<Task> check)
        {
            foreach (var stage in new[] { 1, 2, 3, 5, 6 }) {
                Assert.Equal(1, await project.ExecuteUpdateAsync(s => s.SetProperty(x => x.Stage, stage), Token));
                await check();
            }
            Assert.Equal(1, await project.ExecuteUpdateAsync(s => s.SetProperty(x => x.Stage, 4), Token));
            var saved = await Detail(sales, id);
            Assert.Equal(Version(p), Version(saved));
            Assert.True(JsonElement.DeepEquals(Quotes(p), Quotes(saved)));
        }

        await RejectOutsideProcurement(() => BadRequest(client, path + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion)));
        p = await Send(client, path, QuoteEdit(p), true);
        p = await Send(client, path + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        var decision = new SalesDecisionInput(Version(p), 0, true, "已核对");
        await BadRequest(c1, path + "/decision", new { decision.Version, decision.Approve, decision.Opinion });
        await BadRequest(c1, path + "/decision", new { decision.Version, decision.Step, decision.Opinion });
        await BadRequest(c1, path + "/decision", new { decision.Version, decision.Step, decision.Approve, decision.Opinion, revision = 1 });
        await BadRequest(c1, path + "/decision", decision with { Step = 1 });
        await BadRequest(c1, path + "/decision", decision with { Approve = false, Opinion = " " });
        await RejectOutsideProcurement(async () => {
            await BadRequest(c1, path + "/decision", decision);
            await BadRequest(c1, path + "/decision", decision with { Approve = false });
            await BadRequest(client, path + "/withdraw", new SalesVersionInput(Version(p)));
        });
        p = await Send(c1, path + "/decision", decision);
        p = await Send(c2, path + "/decision", new SalesDecisionInput(Version(p), 1, true, "通过"));
        Assert.Equal("approved", Quotes(p)[0].GetProperty("status").GetString());
        await RejectOutsideProcurement(() => BadRequest(client, path + "/withdraw", new SalesVersionInput(Version(p))));
    }

    [Fact]
    public async Task ClosingStoresOnlyTheDraftOutcomeAndRegistersTheConfirmingUserAndBusinessDay()
    {
        var admin = await Login(); var owner = await Login(Role.User); var viewer = await Login(Role.User);
        using var manager = admin.Client; using var client = owner.Client; using var other = viewer.Client;
        await GrantProjectAccess(admin, owner, viewer);
        var row = ProjectRow((await Input(admin)) with { OwnerId = owner.UserId }, 6);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var partial = ClosingInput(row.Version, "");
        await ExpectStatus(other, HttpMethod.Put, path + "/stage", partial, HttpStatusCode.Forbidden);
        var saved = await Send(client, path + "/stage", partial, true);
        Assert.Equal(partial.Version + 1, Version(saved));
        AssertClosing(saved, false);
        AssertClosingData(await Detail(owner, row.Id), partial);
        await BadRequest(client, path + "/complete", new SalesCompletionInput(Version(saved)));

        var grant = await GrantAccess(admin, PermissionCatalog.SalesOrdersAccess, owner);
        var won = await WinningInput(saved);
        Task Reject(SalesStageInput input) => BadRequest(client, path + "/stage", input, true);
        await Reject(ClosingInput(Version(saved), "open"));
        await Reject(won with { Fields = new(won.Fields) { ["完结日期"] = BeijingToday.ToString("O") } });
        await Reject(won with { Fields = new(won.Fields) { ["实际签约金额"] = "1" } });
        await Reject(won with { Fields = new(won.Fields) { ["项目总结"] = "客户确认" } });
        await Reject(won with { CompletedTasks = ["确认供货回款细节"] });
        var unchanged = await Detail(owner, row.Id);
        Assert.Equal(Version(saved), Version(unchanged));
        AssertClosingData(unchanged, partial);

        var ready = await Send(client, path + "/stage", won, true);
        AssertClosing(ready, true);
        AssertClosingData(ready, won);
        using var revoke = await manager.DeleteAsync($"/api/admin/roles/users/{owner.UserId}/{grant}", Token);
        revoke.EnsureSuccessStatusCode();
        var lost = ClosingInput(Version(ready), "lost");
        var changed = await Send(client, path + "/stage", lost, true);
        AssertClosing(changed, true);
        var confirm = new SalesCompletionInput(Version(changed));
        await ExpectStatus(other, HttpMethod.Post, path + "/complete", confirm, HttpStatusCode.Forbidden);
        await BadRequest(client, path + "/complete", new { confirm.Version, completedDate = BeijingToday.AddDays(-1) });
        var today = BeijingToday;
        var closed = await Send(manager, path + "/complete", confirm);
        Assert.Equal("lost", closed.GetProperty("result").GetString());
        Assert.InRange(closed.GetProperty("completedDate").Deserialize<DateOnly>(), today, BeijingToday);
        Assert.Equal(admin.UserId, closed.GetProperty("content").GetProperty("completedBy").GetGuid());
        AssertClosingData(await Detail(owner, row.Id), lost);
        Assert.Empty(closed.GetProperty("salesOrders").EnumerateArray());
        await AssertNoOrderLinks(row.Id);
    }

    [Theory]
    [InlineData("won")]
    [InlineData("lost")]
    [InlineData("invalid")]
    public async Task CompleteWorkflowRequiresEveryApprovalAndPersistsImmutableQuotes(string finalResult)
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var c1 = sales.Client; using var c2 = first.Client; using var c3 = second.Client;
        var input = await Input(sales);
        var created = await Send(c1, "/api/sales-projects", input); var id = created.GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}";
        var p = await Detail(sales, id);
        await BadRequest(c1, path + "/advance", new SalesVersionInput(Version(p)));
        p = await MoveToProcurement(sales, id);
        await AssertProcurementBlocked(c1, path, p);
        var approvalVersion = await Configure(sales, first, second);
        p = await Send(c1, QuotePath(p) + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        await AssertProcurementBlocked(c1, path, p);
        var inbox = await Read(c2, "/api/sales-projects/approvals");
        var pending = Assert.Single(inbox.GetProperty("items").EnumerateArray(), x => x.GetProperty("id").GetGuid() == id);
        Assert.True(JsonElement.DeepEquals(Quotes(p)[0], pending.GetProperty("quote")));
        var decide = QuotePath(p) + "/decision";
        await BadRequest(c3, decide, new SalesDecisionInput(Version(p), 0, true, ""));
        await AssertSubmittedReadOnly(c1, QuotePath(p), p, approvalVersion);
        var decision = new SalesDecisionInput(Version(p), 0, true, "通过");
        var concurrent = await Task.WhenAll(c2.PostAsJsonAsync(decide, decision, Token), c2.PostAsJsonAsync(decide, decision, Token));
        Assert.Single(concurrent, r => r.IsSuccessStatusCode);
        Assert.Single(concurrent, r => r.StatusCode == HttpStatusCode.Conflict);
        foreach (var response in concurrent) response.Dispose();
        p = await Detail(sales, id);
        await AssertProcurementBlocked(c1, path, p);
        var decided = Quotes(p)[0].GetProperty("steps")[0];
        var distributor = await AddChannel(c1, $"分销商-{id:N}");
        var integrator = await AddChannel(c1, $"集成商-{id:N}");
        p = await Draft(sales, id, p, new(distributor.Id, 27, ["过单垫资"]), new(integrator.Id, 32, ["实施交付", "售后维保"]));
        var alternative = Quotes(p)[1];
        p = await Send(c3, decide, new SalesDecisionInput(Version(p), 1, false, "补充说明"));
        await AssertProcurementBlocked(c1, path, p);
        var rejected = Quotes(p)[0];
        Assert.True(JsonElement.DeepEquals(decided, rejected.GetProperty("steps")[0]));
        Assert.Equal("补充说明", rejected.GetProperty("steps")[1].GetProperty("opinion").GetString());
        Assert.True(JsonElement.DeepEquals(alternative, Quotes(p)[1]));
        var quote = QuotePath(p, 1);
        p = await Send(c1, quote + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        await BadRequest(c2, decide, new SalesDecisionInput(Version(p), 0, true, "错误单据"));
        p = await Send(c2, quote + "/decision", new SalesDecisionInput(Version(p), 0, true, "通过"));
        p = await Send(c3, quote + "/decision", new SalesDecisionInput(Version(p), 1, true, "通过"));
        Assert.Equal(4, p.GetProperty("stage").GetInt32());
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        p = await Draft(sales, id, p);
        var quotes = Quotes(p);
        Assert.True(JsonElement.DeepEquals(rejected, quotes[0]));
        Assert.Equal("rejected", quotes[0].GetProperty("status").GetString());
        Assert.Equal("approved", quotes[1].GetProperty("status").GetString());
        Assert.Equal(24.70m, quotes[1].GetProperty("total").GetDecimal());
        Assert.Equal(16m, quotes[1].GetProperty("costTotal").GetDecimal());
        foreach (var field in new[] { "note", "pricing", "companyRoles", "winningTier", "partners", "lines", "total", "costTotal" })
            Assert.True(JsonElement.DeepEquals(alternative.GetProperty(field), quotes[1].GetProperty(field)));
        await BadRequest(c1, path + "/complete", new SalesVersionInput(Version(p)));
        p = await Send(c1, path + "/advance", new SalesVersionInput(Version(p)));
        Assert.Equal(5, p.GetProperty("stage").GetInt32());
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        await BadRequest(c1, path + "/complete", new SalesVersionInput(Version(p)));
        await BadRequest(c1, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Send(c1, path + "/stage", FilledStage(Version(p), 5), true);
        var resultInput = finalResult == "won" ? await WinningInput(p, 2) : ClosingInput(Version(p), finalResult);
        await BadRequest(c1, path + "/stage", resultInput, true);
        await BadRequest(c1, path + "/complete", new SalesVersionInput(Version(p)));
        p = await AdvanceToClosing(c1, path, p);
        await BadRequest(c1, path + "/complete", new SalesVersionInput(Version(p)));
        await BadRequest(c1, path + "/stage", FilledStage(Version(p), 5), true);
        var closing = resultInput with { Version = Version(p) };
        p = await Send(c1, path + "/stage", closing, true);
        AssertClosing(p, true);
        AssertClosingData(await Detail(sales, id), closing);
        Assert.Equal(Version(p), Version(await Read(c1, path + "/follow-up-options")));
        await BadRequest(c1, path + "/advance", new SalesVersionInput(Version(p)));
        await ExpectStatus(c1, HttpMethod.Post, path + "/complete", new SalesVersionInput(closing.Version), HttpStatusCode.Conflict);
        var today = BeijingToday;
        p = await Send(c1, path + "/complete", new SalesVersionInput(Version(p)));
        Assert.True(JsonElement.DeepEquals(quotes, Quotes(p)));
        Assert.Equal(7, p.GetProperty("stage").GetInt32());
        Assert.Equal(finalResult, p.GetProperty("result").GetString());
        Assert.InRange(p.GetProperty("completedDate").Deserialize<DateOnly>(), today, BeijingToday);
        Assert.Equal(sales.UserId, p.GetProperty("content").GetProperty("completedBy").GetGuid());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        AssertClosingData(p, closing);
        Assert.Equal((closing.SalesOrderIds ?? []).Order(), OptionIds(p.GetProperty("salesOrders")));
        AssertProjectFields(p, input);
        var closed = new SalesVersionInput(Version(p));
        await ExpectStatus(c1, HttpMethod.Put, path + "/stage", closing with { Version = closed.Version }, HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Put, path + "/basic", new SalesProjectEdit(closed.Version, input), HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Post, path + "/complete", closed, HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Post, path + "/advance", closed, HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Post, path + "/quotes", closed, HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Post, quote + "/copy", closed, HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Post, quote + "/withdraw", closed, HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Put, QuotePath(p, 2), QuoteEdit(p), HttpStatusCode.Conflict);
        await ExpectStatus(c1, HttpMethod.Delete, QuotePath(p, 2), closed, HttpStatusCode.Conflict);
        using var options = await c1.GetAsync(path + "/follow-up-options", Token);
        Assert.Equal(HttpStatusCode.Conflict, options.StatusCode);
        using var followUp = await c1.PostAsJsonAsync(path + "/follow-ups",
            new SalesFollowUpInput(Version(p), Expected, "完结后补录", ContactIds: input.ContactIds), Token);
        Assert.Equal(HttpStatusCode.Conflict, followUp.StatusCode);
        using var rollback = await c1.PostAsJsonAsync(path + "/rollback", new SalesRollbackInput(Version(p), 5), Token);
        Assert.Equal(HttpStatusCode.Conflict, rollback.StatusCode);
    }

    [Fact]
    public async Task SimplifiedProcurementKeepsApprovalAfterRollbackAndRequiresReplacementAfterWithdrawal()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var input = (await Input(sales)) with { ProjectType = "under100k", OpportunityAmount = 100_000 };
        var id = (await Send(client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var path = $"/api/sales-projects/{id}";
        var p = await Detail(sales, id);
        AssertStagePath(p, 1, 4, 6);
        await BadRequest(client, path + "/advance", new SalesVersionInput(Version(p)));
        await BadRequest(client, path + "/stage", FilledStage(Version(p), 4), true);
        p = await Send(client, path + "/stage", FirstStage(Version(p)), true);
        p = await Send(client, path + "/advance", new SalesVersionInput(Version(p)));
        p = await Draft(sales, id, p);
        Assert.Equal(4, p.GetProperty("stage").GetInt32());
        var list = await Read(client, $"/api/sales-projects?search={p.GetProperty("code").GetString()}&stage=4");
        AssertStagePath(Assert.Single(list.GetProperty("items").EnumerateArray()), 1, 4, 6);
        foreach (var target in new[] { 2, 3 })
            await BadRequest(client, path + "/rollback", new SalesRollbackInput(Version(p), target));
        await BadRequest(client, path + "/stage", FilledStage(Version(p), 5), true);
        AssertAllowedTypes(p, "under100k", "renewal");
        var standard = input with { ProjectType = "initialContact" };
        await BadRequest(client, path + "/basic", new SalesProjectEdit(Version(p), standard), true);
        var renewal = input with { ProjectType = "renewal" };
        p = await Send(client, path + "/basic", new SalesProjectEdit(Version(p), renewal), true);
        AssertProjectFields(p, renewal);
        p = await Send(client, path + "/stage", FilledStage(Version(p), 4), true);

        var approvalVersion = await Configure(sales, first, second);
        async Task<JsonElement> Approve(JsonElement draft, int index)
        {
            var quote = QuotePath(draft, index);
            var submitted = await Send(client, quote + "/submit", new SalesQuoteSubmitInput(Version(draft), approvalVersion));
            var reviewed = await Send(c1, quote + "/decision", new SalesDecisionInput(Version(submitted), 0, true, "初审通过"));
            await BadRequest(client, path + "/rollback", new SalesRollbackInput(Version(reviewed), 1));
            await AssertProcurementBlocked(client, path, reviewed);
            await BadRequest(client, path + "/complete", new SalesVersionInput(Version(reviewed)));
            return await Send(c2, quote + "/decision", new SalesDecisionInput(Version(reviewed), 1, true, "终审通过"));
        }

        p = await Approve(p, 0);
        var approved = Quotes(p);
        Assert.Equal(4, p.GetProperty("stage").GetInt32());
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        await BadRequest(client, path + "/complete", new SalesVersionInput(Version(p)));
        var win = await WinningInput(p);
        await BadRequest(client, path + "/stage", win, true);
        p = await Send(client, path + "/rollback", new SalesRollbackInput(Version(p), 1));
        Assert.Equal(1, p.GetProperty("stage").GetInt32());
        AssertAllowedTypes(p, "under100k", "renewal");
        await BadRequest(client, path + "/basic", new SalesProjectEdit(Version(p), standard), true);
        Assert.True(JsonElement.DeepEquals(approved, Quotes(p)));
        await BadRequest(client, QuotePath(p) + "/withdraw", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/advance", new SalesVersionInput(Version(p)));
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        p = await Draft(sales, id, p);
        p = await AdvanceToClosing(client, path, p);
        var closing = win with { Version = Version(p) };
        p = await Send(client, path + "/stage", closing, true);
        AssertClosing(p, true);
        await BadRequest(client, path + "/rollback", new SalesRollbackInput(Version(p), 5));
        await BadRequest(client, QuotePath(p) + "/withdraw", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/rollback", new SalesRollbackInput(Version(p), 4));
        AssertClosingData(p, closing);
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        await BadRequest(client, path + "/complete", new SalesVersionInput(Version(p)));
        p = await Send(client, QuotePath(p) + "/withdraw", new SalesVersionInput(Version(p)));
        await AssertProcurementBlocked(client, path, p);
        await BadRequest(client, path + "/complete", new SalesVersionInput(Version(p)));
        p = await Approve(p, 1);
        p = await Send(client, path + "/stage", FilledStage(Version(p), 4) with { CompletedTasks = [] }, true);
        await AssertProcurementBlocked(client, path, p);
        await BadRequest(client, path + "/complete", new SalesVersionInput(Version(p)));
        p = await Send(client, path + "/stage", FilledStage(Version(p), 4), true);
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        p = await Send(client, path + "/advance", new SalesVersionInput(Version(p)));
        AssertClosingData(p, closing);
        AssertClosing(p, true);
        p = await Send(client, path + "/complete", new SalesVersionInput(Version(p)));
        Assert.Equal(7, p.GetProperty("stage").GetInt32());
        Assert.Equal("won", p.GetProperty("result").GetString());
        AssertClosingData(p, closing);
        Assert.Equal(closing.SalesOrderIds!, OptionIds(p.GetProperty("salesOrders")));
        AssertStagePath(p, 1, 4, 6);
    }

    [Fact]
    public async Task RollbackProtectsPendingReviewsAndKeepsApprovedAndRejectedQuotesIntact()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, original) = await ReadyDraft(sales, sales);
        var approvalVersion = await Configure(sales, first, second);
        var path = $"/api/sales-projects/{id}";
        var quote = QuotePath(original);
        var rollback = path + "/rollback";
        var p = await Send(client, quote + "/submit", new SalesQuoteSubmitInput(Version(original), approvalVersion));
        p = await Draft(sales, id, p);
        p = await Send(c1, quote + "/decision", new SalesDecisionInput(Version(p), 0, true, "初审通过"));
        await BadRequest(client, rollback, new SalesRollbackInput(Version(p), 3));
        var inbox = await Read(c2, "/api/sales-projects/approvals");
        var pending = Assert.Single(inbox.GetProperty("items").EnumerateArray(), item => item.GetProperty("id").GetGuid() == id);
        Assert.Equal(Version(p), Version(pending));
        Assert.True(JsonElement.DeepEquals(Quotes(p)[0], pending.GetProperty("quote")));
        var approved = await Send(c2, quote + "/decision", new SalesDecisionInput(Version(p), 1, true, "终审通过"));
        Assert.True(approved.GetProperty("stageReady").GetBoolean());
        Assert.False(approved.GetProperty("canComplete").GetBoolean());

        p = await Send(client, rollback, new SalesRollbackInput(Version(approved), 3));
        Assert.Equal(Version(approved) + 1, Version(p));
        Assert.Equal(3, p.GetProperty("stage").GetInt32());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        var quotes = Quotes(p);
        Assert.Equal(2, quotes.GetArrayLength());
        Assert.True(JsonElement.DeepEquals(Quotes(approved), quotes));
        var audit = p.GetProperty("content").GetProperty("events").EnumerateArray().Last();
        Assert.Equal("rollback", audit.GetProperty("type").GetString());
        Assert.DoesNotContain("草稿", audit.GetProperty("description").GetString());
        var next = QuotePath(p, 1);
        await BadRequest(client, next + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        p = await Send(client, rollback, new SalesRollbackInput(Version(p), 2));
        Assert.True(JsonElement.DeepEquals(quotes, Quotes(p)));
        for (var stage = 3; stage <= 4; stage++) {
            p = await Send(client, path + "/advance", new SalesVersionInput(Version(p)));
            Assert.Equal(stage, p.GetProperty("stage").GetInt32());
        }
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        p = await Send(client, quote + "/withdraw", new SalesVersionInput(Version(p)));
        await AssertProcurementBlocked(client, path, p);
        await BadRequest(client, path + "/complete", new SalesVersionInput(Version(p)));
        p = await Send(client, next + "/submit", new SalesQuoteSubmitInput(Version(p), approvalVersion));
        Assert.Equal("pending", Quotes(p)[1].GetProperty("steps")[0].GetProperty("status").GetString());
        p = await Send(c1, next + "/decision", new SalesDecisionInput(Version(p), 0, false, "请调整"));
        await AssertProcurementBlocked(client, path, p);
        var rejected = await Send(client, rollback, new SalesRollbackInput(Version(p), 3));
        Assert.True(JsonElement.DeepEquals(Quotes(p), Quotes(rejected)));
    }

    [Fact]
    public async Task BiddingAllowsDraftsButWithdrawalRequiresRollbackToProcurement()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var client = sales.Client; using var c1 = first.Client; using var c2 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var approvalVersion = await Configure(sales, first, second);
        var path = $"/api/sales-projects/{id}";
        var p = await ApproveAndAdvance(client, c1, c2, draft, approvalVersion);
        p = await Send(client, path + "/stage", FilledStage(Version(p), 5), true);
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        var quote = QuotePath(p);
        var approved = Quotes(p)[0];
        await BadRequest(client, quote + "/withdraw", new SalesVersionInput(Version(p)));
        p = await Draft(sales, id, p);
        p = await DeleteQuote(client, QuotePath(p, 1), p);
        p = await Send(client, quote + "/copy", new SalesVersionInput(Version(p)));
        AssertDraft(Quotes(p)[1], approved);
        p = await Send(client, QuotePath(p, 1), QuoteEdit(p), true);
        Assert.True(JsonElement.DeepEquals(approved, Quotes(p)[0]));
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.False(p.GetProperty("canComplete").GetBoolean());
        var rolled = await Send(client, path + "/rollback", new SalesRollbackInput(Version(p), 4));
        Assert.True(rolled.GetProperty("stageReady").GetBoolean());
        Assert.True(JsonElement.DeepEquals(Quotes(p), Quotes(rolled)));
        rolled = await Send(client, quote + "/withdraw", new SalesVersionInput(Version(rolled)));
        await AssertProcurementBlocked(client, path, rolled);
        var restored = await ApproveAndAdvance(client, c1, c2, rolled, approvalVersion, 1);
        Assert.Equal(5, restored.GetProperty("stage").GetInt32());
        Assert.True(restored.GetProperty("stageReady").GetBoolean());
        Assert.False(restored.GetProperty("canComplete").GetBoolean());
        Assert.True(JsonElement.DeepEquals(p.GetProperty("content").GetProperty("stages"), restored.GetProperty("content").GetProperty("stages")));
    }

    [Fact]
    public async Task NewDraftsDoNotBlockAdvancementAndSettingsDoNotChangeSubmittedChain()
    {
        var sales = await Login(); var first = await Login(); var second = await Login();
        using var c1 = sales.Client; using var c2 = first.Client; using var c3 = second.Client;
        var (id, draft) = await ReadyDraft(sales, sales);
        var path = $"/api/sales-projects/{id}";
        var approvalVersion = await Configure(sales, first, second);
        var quote = QuotePath(draft);
        var p = await Send(c1, quote + "/submit", new SalesQuoteSubmitInput(Version(draft), approvalVersion));
        await Configure(sales, second, first);
        p = await Send(c2, quote + "/decision", new SalesDecisionInput(Version(p), 0, true, ""));
        p = await Send(c3, quote + "/decision", new SalesDecisionInput(Version(p), 1, true, ""));
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        var approved = Quotes(p)[0];
        p = await Send(c1, path + "/quotes", new SalesVersionInput(Version(p)));
        Assert.True(p.GetProperty("stageReady").GetBoolean());
        Assert.True(JsonElement.DeepEquals(approved, Quotes(p)[0]));
        Assert.Equal("approved", Quotes(p)[0].GetProperty("status").GetString());
        Assert.Equal("draft", Quotes(p)[1].GetProperty("status").GetString());
        await BadRequest(c1, path + "/complete", new SalesVersionInput(Version(p)));
        p = await Send(c1, path + "/advance", new SalesVersionInput(Version(p)));
        Assert.Equal(5, p.GetProperty("stage").GetInt32());
        Assert.True(JsonElement.DeepEquals(approved, Quotes(p)[0]));
    }

    [Fact]
    public async Task ConcurrentStageUpdatesHaveSingleWinner()
    {
        var sales = await Login(); using var client = sales.Client;
        var input = (await Input(sales)) with {
            OpportunityAmount = 876, ProjectStatus = "highRisk", ProjectType = "renewal", ExpectedSigningDate = Expected.AddDays(14) };
        var id = (await Send(client, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var p = await Detail(sales, id);
        AssertRequirements(p, "", "");
        AssertProjectFields(p, input);
        AssertStagePath(p, 1, 4, 6);
        AssertLinks(p, [(input.ContactIds[0], "张工")], []);
        Assert.False(p.GetProperty("stageReady").GetBoolean());
        p = await Draft(sales, id, p);
        var update = FirstStage(Version(p));
        var alternative = update with { Requirement = "另一需求", Budget = "待定", CompletedTasks = [] };
        var stagePath = $"/api/sales-projects/{id}/stage";
        var updates = await Task.WhenAll(client.PutAsJsonAsync(stagePath, update, Token), client.PutAsJsonAsync(stagePath, alternative, Token));
        var winner = updates[0].IsSuccessStatusCode ? update : alternative;
        Assert.Single(updates, r => r.IsSuccessStatusCode); Assert.Single(updates, r => r.StatusCode == HttpStatusCode.Conflict);
        foreach (var r in updates) r.Dispose();
        var persisted = await Detail(sales, id);
        Assert.Equal(1, persisted.GetProperty("stage").GetInt32());
        Assert.Equal(Version(p) + 1, Version(persisted));
        AssertRequirements(persisted, winner.Requirement!, winner.Budget!);
        AssertProjectFields(persisted, input);
        Assert.Equal(winner == update, persisted.GetProperty("stageReady").GetBoolean());
    }

    [Fact]
    public async Task SalesPermissionGrantsOwnerWritesButNotOtherOwnersOrSettingsAndRevocationIsImmediate()
    {
        var admin = await Login(); var sales = await Login(Role.User); var other = await Login(Role.User);
        using var a = admin.Client; using var s = sales.Client; using var o = other.Client;
        var roleId = await GrantProjectAccess(admin, sales, other);
        var input = (await Input(admin)) with { OwnerId = sales.UserId };
        await BadRequest(s, "/api/sales-projects", input with { OwnerId = other.UserId });
        var created = await Send(s, "/api/sales-projects", input); var id = created.GetProperty("id").GetGuid();
        var p = await Detail(sales, id);
        using var forbidden = await o.PutAsJsonAsync($"/api/sales-projects/{id}/basic", new { version = Version(p), input }, Token);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        var options = $"/api/sales-projects/{id}/follow-up-options";
        using var deniedOptions = await o.GetAsync(options, Token);
        Assert.Equal(HttpStatusCode.Forbidden, deniedOptions.StatusCode);
        Assert.Equal(Version(p), Version(await Read(a, options)));
        var path = $"/api/sales-projects/{id}/follow-ups";
        var followUp = new SalesFollowUpInput(Version(p), Expected, "确认需求", ContactIds: input.ContactIds);
        using var denied = await o.PostAsJsonAsync(path, followUp, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        p = await Send(s, path, followUp);
        Assert.Equal(sales.UserId, Assert.Single(FollowUps(p).EnumerateArray()).GetProperty("userId").GetGuid());
        p = await Send(a, path, followUp with { Version = Version(p), Content = "管理员补充" });
        Assert.Equal(admin.UserId, FollowUps(p)[0].GetProperty("userId").GetGuid());
        var route = Route("未授权的设置", admin, other);
        var settings = new SalesConfigurationInput(Version(await Read(s, SettingsPath)), [route], route.Id, []);
        using var config = await s.PutAsJsonAsync(SettingsPath, settings, Token);
        Assert.Equal(HttpStatusCode.Forbidden, config.StatusCode);
        using var revoke = await a.DeleteAsync($"/api/admin/roles/users/{sales.UserId}/{roleId}", Token); revoke.EnsureSuccessStatusCode();
        using var blocked = await s.GetAsync($"/api/sales-projects/{id}", Token); Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        using var revokedOptions = await s.GetAsync(options, Token); Assert.Equal(HttpStatusCode.Forbidden, revokedOptions.StatusCode);
        using var hidden = await s.GetAsync(SettingsPath, Token); Assert.Equal(HttpStatusCode.Forbidden, hidden.StatusCode);
    }

    [Fact]
    public async Task UnprivilegedUserAndMissingAntiforgeryCannotMutateProjects()
    {
        var regular = await Login(Role.User); using var client = regular.Client;
        using var denied = await client.GetAsync("/api/sales-projects", Token); Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        var admin = await Login(); using var a = admin.Client;
        var input = await Input(admin);
        using var contacts = await client.GetAsync($"/api/sales-projects/contacts?customerId={input.CustomerId}", Token);
        Assert.Equal(HttpStatusCode.Forbidden, contacts.StatusCode);
        var id = (await Send(a, "/api/sales-projects", input)).GetProperty("id").GetGuid();
        var followUp = new SalesFollowUpInput(Version(await Detail(admin, id)), Expected, "确认需求", ContactIds: input.ContactIds);
        a.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await BadRequest(a, $"/api/sales-projects/{id}/follow-ups", followUp);
        using var csrf = await a.PostAsJsonAsync("/api/sales-projects", input, Token);
        Assert.Equal(HttpStatusCode.BadRequest, csrf.StatusCode);
    }
}
