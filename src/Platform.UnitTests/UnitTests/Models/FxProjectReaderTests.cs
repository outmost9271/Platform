using System;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Platform.Web.Features.DirectorySync;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class FxProjectReaderTests
{
    private const string Projects = "NewOpportunityObj";
    private const string Contacts = "NewOpportunityContactsObj";
    private static readonly string[] ProjectFields = (
        "_id name owner account_id cooperation_channel__c life_status create_time last_modified_time " +
        "project_type__c risk_status__c pre_sign_time__c sales_stage sales_status sales_process_id " +
        "my_company_budget_w__c amount field_2S1ZG__c understand_project_plan__c project_budget_clearance__c " +
        "winning_strategy_or_purcha__c obstacle__c risk_plan__c project_source__c lost_reason invalid_reason__c " +
        "funding_source__c purchase_type__c").Split(' ');
    private static readonly string[] ContactFields = ["_id", "new_opportunity_id", "contact_id", "life_status"];
    private const int Approved = 14;
    private static string[] Owners() => Enumerable.Range(101, Approved).Select(n => n.ToString()).ToArray();

    [Theory]
    [InlineData("接触类", "接触类")]
    [InlineData("服务续费", "续费")]
    [InlineData("五万以下", "10W以下")]
    [InlineData("无接触类", "其他")]
    [InlineData("重大项目类", "其他")]
    [InlineData("安服项目【MSS/高服】", "其他")]
    [InlineData("售前项目", "其他")]
    [InlineData("其他", "其他")]
    [InlineData(null, "未填写")]
    public void TypesAreIndependentOfAmounts(string? type, string expected) => Assert.Equal(expected, ProjectValues.Classify(type));

    [Fact]
    public void SourceAmountNeverGuessesAnotherMoneyOrRounds()
    {
        Assert.Equal(0.01m, ProjectValues.Amount("0.01"));
        Assert.Equal(9999999999.99m, ProjectValues.Amount("9999999999.99"));
        foreach (var v in new[] { "", "0", "0.005", "1.234", "1e3", "-1", "10000000000", null })
            Assert.Null(ProjectValues.Amount(v));
        Assert.Equal("2026-01-01", ProjectValues.SigningDate("2026-01-01"));
        Assert.Null(ProjectValues.SigningDate("2026-02-29"));
        var row = new ProjectValues(JsonSerializer.SerializeToElement(new { amount = 2700, sales_stage = "9" }),
            new() { ["sales_stage"] = new() { ["9"] = "已签约" } });
        var p = new ImportedProject { SourceOwnerId = "101", SourceId = "first", Tenant = "test" };
        var details = row.Describe(p, new ProjectOwner(Guid.NewGuid(), "测试"), [], []);
        Assert.Null(p.OpportunityAmount);
        Assert.Equal("已签约", p.Stage);
        Assert.Contains("2700", details.Fields.Values);
    }

    [Fact]
    public void ChangingEitherSideOfARosterRequiresNewApproval()
    {
        var map = Owners().ToDictionary(x => x, _ => Guid.NewGuid());
        ProjectRoster? Read() => ProjectRoster.Load(JsonSerializer.SerializeToElement(new { projectOwners = map, projectOwnerCount = Approved }));
        Assert.Null(ProjectRoster.Load(JsonSerializer.SerializeToElement(new { projectOwners = map })));
        Assert.Null(ProjectRoster.Load(JsonSerializer.SerializeToElement(new { projectOwners = map, projectOwnerCount = 7 })));
        var initial = Read()!.Fingerprint;
        map["107"] = map["101"];
        Assert.Null(Read());
        map["107"] = Guid.NewGuid();
        Assert.NotEqual(initial, Read()!.Fingerprint);
        map.Remove("107");
        Assert.Null(Read());
    }

    [Fact]
    public void AuthorizationRequiresAllConfirmedOwnersAndNoExtraIds()
    {
        Assert.Throws<SyncGuardException>(() => new FxReader.ProjectScope(null!, Approved));
        Assert.Throws<SyncGuardException>(() => new FxReader.ProjectScope([], 0));
        Assert.Throws<SyncGuardException>(() => new FxReader.ProjectScope(Owners()[..7], Approved));
        Assert.Throws<SyncGuardException>(() => new FxReader.ProjectScope(Owners()[..^1], Approved));
        Assert.Throws<SyncGuardException>(() => new FxReader.ProjectScope([.. Owners(), "115"], Approved));
        foreach (var id in new[] { null, "", " ", " 107", "107\n", "101", "0101", "0", "FSUID_107", "１", "+107", "1e2" })
            Assert.Throws<SyncGuardException>(() => new FxReader.ProjectScope([.. Owners()[..^1], id!], Approved));
    }

    [Theory]
    [InlineData("\"101\"", "101")]
    [InlineData("[\"101\"]", "101")]
    [InlineData("[101]", "101")]
    [InlineData("\"00101\"", "00101")]
    [InlineData("123456789012345678901", "123456789012345678901")]
    public void ExtractsOneCrmIdWithoutNumericConversion(string owner, string expected)
    {
        using var document = JsonDocument.Parse($"{{\"owner\":{owner}}}");
        Assert.Equal(expected, FxReader.ProjectOwner(document.RootElement));
    }

    [Fact]
    public async Task BothObjectsKeepExactProjectionAndScopeAcrossCursorsAndBatches()
    {
        var owners = Owners();
        var scope = new FxReader.ProjectScope(owners, Approved);
        owners[0] = "999";
        var ids = Enumerable.Range(1, 101).Select(i => $"p{i:000}").ToArray();
        var calls = 0;
        var result = await ReadAsync((api, query) =>
        {
            switch (++calls)
            {
                case 1:
                    Assert.Equal(Projects, api);
                    AssertFilters(query, "owner", Owners());
                    return Page(101, ids[..100].Select(id => new { _id = id, owner = new[] { 101 }, extra = 1 }).ToArray());
                case 2:
                    Assert.Equal(Projects, api);
                    AssertFilters(query, "owner", Owners(), ids[99]);
                    return Page(1, new { _id = ids[100], owner = "102" });
                case 3:
                    Assert.Equal(Contacts, api);
                    AssertFilters(query, "new_opportunity_id", ids[..100]);
                    return Page(2, new { _id = "r1", new_opportunity_id = ids[0], extra = 1 });
                case 4:
                    Assert.Equal(Contacts, api);
                    AssertFilters(query, "new_opportunity_id", ids[..100], "r1");
                    return Page(1, new { _id = "r2", new_opportunity_id = ids[99] });
                case 5:
                    Assert.Equal(Contacts, api);
                    AssertFilters(query, "new_opportunity_id", ids[100..]);
                    return Page(1, new { _id = "r3", new_opportunity_id = ids[100] });
                default: throw new InvalidOperationException("意外的额外查询");
            }
        }, scope);

        Assert.Equal(5, calls);
        Assert.Equal(new[] { Projects, Contacts }, result.Rows.Keys);
        Assert.Equal(ids, result.Rows[Projects].Select(row => row.GetProperty("_id").GetString()));
        Assert.Equal(new[] { "r1", "r2", "r3" }, result.Rows[Contacts].Select(row => row.GetProperty("_id").GetString()));
        Assert.All(result.Rows.Values.SelectMany(rows => rows), row => Assert.False(row.TryGetProperty("extra", out _)));
        foreach (var field in new[] { "project_type__c", "risk_status__c", "sales_stage" })
            Assert.Equal("示例选项", result.Options[Projects][field]["1"]);
    }

    [Fact]
    public async Task NoProjectsMeansNoContactQuery()
    {
        var snapshot = await ReadAsync((api, query) =>
        {
            Assert.Equal(Projects, api);
            AssertFilters(query, "owner", Owners());
            return Page(0);
        });
        Assert.Empty(snapshot.Rows[Projects]);
        Assert.Empty(snapshot.Rows[Contacts]);
    }

    [Theory]
    [InlineData("owner")]
    [InlineData("field_2S1ZG__c")]
    [InlineData("last_modified_time")]
    [InlineData("contact_id")]
    public async Task DisabledFieldStopsBeforeEitherDataQuery(string field) =>
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            ReadAsync((_, _) => throw new Exception("不应查询业务记录"), disabled: field));

    [Theory]
    [InlineData("""{"_id":"p2"}""")]
    [InlineData("""{"_id":"p2","owner":null}""")]
    [InlineData("""{"_id":"p2","owner":999}""")]
    [InlineData("""{"_id":"p2","owner":"0101"}""")]
    [InlineData("""{"_id":"p2","owner":"FSUID_101"}""")]
    [InlineData("""{"_id":"p2","owner":1.01e2}""")]
    [InlineData("""{"_id":"p2","owner":[]}""")]
    [InlineData("""{"_id":"p2","owner":[101,102]}""")]
    [InlineData("""{"_id":"p2","owner":[101,101]}""")]
    [InlineData("""{"_id":"p2","owner":[[101]]}""")]
    public async Task BadOwnerOnLaterPageRejectsAllRowsBeforeReadingRelations(string json)
    {
        using var row = JsonDocument.Parse(json);
        var calls = 0;
        var error = await Assert.ThrowsAsync<SyncGuardException>(() => ReadAsync((api, _) =>
        {
            Assert.Equal(Projects, api);
            return ++calls == 1 ? Page(2, new { _id = "p1", owner = 101 }) : Page(1, row.RootElement);
        }));
        Assert.Equal(2, calls);
        Assert.DoesNotContain("999", error.Message);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("p102")]
    [InlineData("p101")]
    public async Task RelationMustBelongToThisChunkEvenIfAnotherChunkOwnsTheProject(string? reference)
    {
        var projects = Enumerable.Range(1, 101).Select(i => new { _id = $"p{i:000}", owner = 101 }).ToArray();
        var calls = 0;
        await Assert.ThrowsAsync<SyncGuardException>(() => ReadAsync((api, _) =>
        {
            if (api == Projects)
                return ++calls == 1 ? Page(101, projects[..100]) : Page(1, projects[100]);
            return Page(1, new { _id = $"r{++calls}", new_opportunity_id = reference });
        }));
        Assert.Equal(3, calls);
    }

    private static object Page(int total, params object[] dataList) => new { total, dataList };

    private static void AssertFilters(JsonElement query, string field, string[] ids, string? cursor = null)
    {
        var filters = query.GetProperty("filters");
        Assert.Equal(cursor == null ? 1 : 2, filters.GetArrayLength());
        Check(filters[0], "IN", field, ids);
        if (cursor != null) Check(filters[1], "GT", "_id", [cursor]);

        static void Check(JsonElement filter, string op, string name, string[] values)
        {
            Assert.Equal(op, filter.GetProperty("operator").GetString());
            Assert.Equal(name, filter.GetProperty("field_name").GetString());
            Assert.Equal(values, filter.GetProperty("field_values").EnumerateArray().Select(v => v.GetString()));
        }
    }

    // Exercise the real description and paging code without loading credentials or constructing an HTTP client.
    private static Task<FxSnapshot> ReadAsync(Func<string, JsonElement, object> queryPage,
        FxReader.ProjectScope? scope = null, string? disabled = null)
    {
        return (scope ?? new FxReader.ProjectScope(Owners(), Approved)).ReadAsync("test", Post, TestContext.Current.CancellationToken);

        Task<JsonDocument> Post(string api, string path, object body, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var projection = api switch
            {
                Projects => ProjectFields,
                Contacts => ContactFields,
                _ => throw new InvalidOperationException("意外的对象")
            };
            var data = JsonSerializer.SerializeToElement(body).GetProperty("data");
            if (path == "/cgi/crm/v2/object/describe")
            {
                Assert.Equal(api, data.GetProperty("apiName").GetString());
                var fields = projection.ToDictionary(name => name, name => name is "create_time" or "last_modified_time" && name != disabled
                    ? (object)new { type = "date_time" }
                    : new
                {
                    type = "date_time",
                    is_active = name != disabled,
                    options = name is "project_type__c" or "risk_status__c" or "sales_stage"
                        ? new[] { new { value = 1, label = "示例选项" } } : null
                });
                return Task.FromResult(JsonSerializer.SerializeToDocument(new { data = new { describe = new { fields } } }));
            }
            Assert.Equal("/cgi/crm/v2/data/query", path);
            Assert.Equal(api, data.GetProperty("dataObjectApiName").GetString());
            Assert.True(data.GetProperty("find_explicit_total_num").GetBoolean());
            var query = data.GetProperty("search_query_info");
            Assert.Equal(projection, query.GetProperty("fieldProjection").EnumerateArray().Select(v => v.GetString()));
            return Task.FromResult(JsonSerializer.SerializeToDocument(new { data = queryPage(api, query) }));
        }
    }
}
