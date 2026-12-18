using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed partial class ChannelsTests(WebApplicationTestFactory factory)
{
    private const string Url = "/api/channels";
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static async Task<ChannelListModel> List(HttpClient client, string query = "") =>
        (await client.GetFromJsonAsync<ChannelListModel>(Url + query, Token))!;

    private static async Task<ChannelFollowUpsModel> FollowUps(HttpClient client, Guid id) =>
        (await client.GetFromJsonAsync<ChannelFollowUpsModel>($"{Url}/{id}/follow-ups", IntegrationTestClient.JsonOptions, Token))!;

    private static async Task<ChannelFollowUpModel> Append(HttpClient client, Guid id, DateOnly date, string content)
    {
        using var response = await client.PostAsJsonAsync($"{Url}/{id}/follow-ups", new { date, content }, Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadJsonAsync<ChannelFollowUpModel>())!;
    }

    private async Task<HttpClient> Admin()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await List(client)).RequestToken);
        return client;
    }

    private static async Task<ChannelModel> Create(HttpClient client, ChannelInput input)
    {
        using var response = await client.PostAsJsonAsync(Url, input, Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ChannelModel>(Token))!;
    }

    [Fact]
    public async Task ChannelGrantControlsAllOperationsAndRevocationIsImmediate()
    {
        using var anonymous = factory.CreateClient();
        using var unauthorized = await anonymous.GetAsync(Url, Token);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
        using var admin = await Admin();
        var (employee, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = employee;
        using var denied = await client.GetAsync(Url, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);

        const string roles = "/api/admin/roles";
        using var grant = await admin.PostAsJsonAsync(roles,
            new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.ChannelsAccess } }, Token);
        grant.EnsureSuccessStatusCode();
        var role = (await grant.Content.ReadFromJsonAsync<BusinessRoleModel>(Token))!;
        var assignment = $"{roles}/users/{user.Id}/{role.Id}";
        using var assigned = await admin.PutAsync(assignment, null, Token);
        assigned.EnsureSuccessStatusCode();
        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile", IntegrationTestClient.JsonOptions, Token);
        Assert.Equal(["channels.access"], profile!.Permissions);
        using var projects = await client.GetAsync("/api/sales-projects", Token);
        Assert.Equal(HttpStatusCode.Forbidden, projects.StatusCode);

        var input = new ChannelInput($"渠道{Guid.NewGuid():N}", "Core");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await List(client)).RequestToken);
        var channel = await Create(client, input);
        var url = $"{Url}/{channel.Id}";
        var contact = await AddContact(client, channel.Id);
        Assert.Equal(contact.Id, Assert.Single((await Contacts(client, channel.Id)).Items).Id);
        using var anonymousContacts = await anonymous.GetAsync($"{url}/contacts", Token);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousContacts.StatusCode);
        var contactUrl = $"{url}/contacts/{contact.Id}";
        using var updatedContact = await client.PutAsJsonAsync(contactUrl, new { name = "更名", contact.Phones }, Token);
        using var deletedContact = await client.DeleteAsync(contactUrl, Token);
        Assert.Equal(HttpStatusCode.OK, updatedContact.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, deletedContact.StatusCode);
        var followUp = await Append(client, channel.Id, new DateOnly(2026, 1, 2), "已联系");
        Assert.Equal(user.Id, followUp.UserId);
        Assert.Equal(user.UserName, followUp.UserName);
        Assert.Equal(followUp.Id, Assert.Single((await FollowUps(client, channel.Id)).Items).Id);
        using var edited = await client.PutAsJsonAsync(url, input with { ChannelType = "Standard" }, Token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        using var deleted = await client.DeleteAsync(url, Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);

        using var revoked = await admin.DeleteAsync(assignment, Token);
        revoked.EnsureSuccessStatusCode();
        using var read = await client.GetAsync(Url, Token);
        using var create = await client.PostAsJsonAsync(Url, input, Token);
        using var edit = await client.PutAsJsonAsync(url, input, Token);
        using var delete = await client.DeleteAsync(url, Token);
        Assert.Equal(HttpStatusCode.Forbidden, read.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, create.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, edit.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, delete.StatusCode);
        using var history = await client.GetAsync($"{url}/follow-ups", Token);
        using var append = await client.PostAsJsonAsync($"{url}/follow-ups", new { followUp.Date, followUp.Content }, Token);
        Assert.Equal(HttpStatusCode.Forbidden, history.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, append.StatusCode);
        using var contacts = await client.GetAsync($"{url}/contacts", Token);
        Assert.Equal(HttpStatusCode.Forbidden, contacts.StatusCode);
        await AssertContactWritesRejected(client, contact, HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task EvenAdministratorsNeedAntiforgeryTokensForWrites()
    {
        using var client = await Admin();
        var input = new ChannelInput($"渠道{Guid.NewGuid():N}", "Core");
        var channel = await Create(client, input);
        var url = $"{Url}/{channel.Id}";
        var contact = await AddContact(client, channel.Id);
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await AssertContactWritesRejected(client, contact, HttpStatusCode.BadRequest);
        Assert.Equal(contact.Name, Assert.Single((await Contacts(client, channel.Id)).Items).Name);
        using var create = await client.PostAsJsonAsync(Url, input, Token);
        using var edit = await client.PutAsJsonAsync(url, input, Token);
        using var delete = await client.DeleteAsync(url, Token);
        Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, delete.StatusCode);
        using var append = await client.PostAsJsonAsync($"{url}/follow-ups", new { date = "2026-01-02", content = "无令牌" }, Token);
        Assert.Equal(HttpStatusCode.BadRequest, append.StatusCode);
        Assert.Empty((await FollowUps(client, channel.Id)).Items);
        Assert.Equal(channel, Assert.Single((await List(client, $"?search={input.FullName}")).Items));
    }

    [Fact]
    public async Task DirectFollowUpsHaveTheirOwnTokenAndKeepConcurrentEntriesInDateOrder()
    {
        using var admin = await Admin();
        var channel = await Create(admin, new ChannelInput($"跟进{Guid.NewGuid():N}", "Core"));
        var other = await Create(admin, new ChannelInput($"其他{Guid.NewGuid():N}", "Standard"));
        var (session, actor, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var client = session;
        var history = await FollowUps(client, channel.Id);
        Assert.Equal(channel.Id, history.ChannelId);
        Assert.Equal(channel.FullName, history.FullName);
        Assert.Empty(history.Items);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", history.RequestToken);
        var date = new DateOnly(2026, 2, 28);
        var first = await Append(client, channel.Id, date, "  到访\n交流  ");
        Assert.Equal(actor.Id, first.UserId);
        Assert.Equal("到访\n交流", first.Content);
        var parallel = await Task.WhenAll(Append(client, channel.Id, date, "厂商沟通"),
            Append(client, channel.Id, date, "提交材料"));
        var earlier = await Append(client, channel.Id, date.AddDays(-1), new string('字', 4000));
        var updated = new ChannelInput(channel.FullName + "更名", "HighValue");
        using var edit = await admin.PutAsJsonAsync($"{Url}/{channel.Id}", updated, Token);
        edit.EnsureSuccessStatusCode();
        var stored = await FollowUps(client, channel.Id);
        Assert.Equal(updated.FullName, stored.FullName);
        Assert.Equal(4, stored.Items.Length);
        Assert.Equal(parallel.Select(f => f.Id).Order(), stored.Items.Take(2).Select(f => f.Id).Order());
        Assert.True(stored.Items[0].CreatedAt >= stored.Items[1].CreatedAt);
        Assert.Equal(first.Id, stored.Items[2].Id);
        Assert.Equal(first.Content, stored.Items[2].Content);
        Assert.Equal(earlier.Id, stored.Items[3].Id);
        Assert.Equal(date.AddDays(-1), stored.Items[3].Date);
        Assert.Empty((await FollowUps(client, other.Id)).Items);
    }

    [Fact]
    public async Task InvalidFollowUpsAndForgedMetadataNeverWrite()
    {
        using var client = await Admin();
        var channel = await Create(client, new ChannelInput($"校验{Guid.NewGuid():N}", "Core"));
        const string date = "2026-03-01", content = "正常正文";
        object[] invalid = [new { date }, new { content }, new { date = "2026-02-29", content },
            new { date = DateOnly.MinValue, content }, new { date = DateOnly.MaxValue, content },
            new { date, content = " \n\t " }, new { date, content = "异常\0字符" },
            new { date, content = new string('字', 4001) }, new { date, content, userId = Guid.NewGuid() },
            new { date, content, channelId = Guid.NewGuid() }, new { date, content, createdAt = DateTimeOffset.UtcNow }];
        foreach (var body in invalid)
        {
            using var response = await client.PostAsJsonAsync($"{Url}/{channel.Id}/follow-ups", body, Token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        Assert.Empty((await FollowUps(client, channel.Id)).Items);
    }

    [Fact]
    public async Task DeletionCascadesAndConcurrentAppendCannotLeaveOrphans()
    {
        using var client = await Admin();
        var channel = await Create(client, new ChannelInput($"删除{Guid.NewGuid():N}", "Standard"));
        await Append(client, channel.Id, new DateOnly(2026, 3, 1), "已有记录");
        var url = $"{Url}/{channel.Id}/follow-ups";
        var input = new { date = "2026-03-02", content = "追加" };
        var append = client.PostAsJsonAsync(url, input, Token);
        using var deleted = await client.DeleteAsync($"{Url}/{channel.Id}", Token);
        using var racing = await append;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(racing.StatusCode is HttpStatusCode.Created or HttpStatusCode.NotFound);
        using var missing = await client.GetAsync(url, Token);
        using var late = await client.PostAsJsonAsync(url, input, Token);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, late.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.ChannelFollowUps.AnyAsync(f => f.ChannelId == channel.Id, Token));
    }

    [Fact]
    public async Task WritesNormalizeAllFieldsAndClearingOptionalFieldsPersists()
    {
        using var client = await Admin();
        var name = $"渠道{Guid.NewGuid():N}";
        var query = $"?search={name}";
        var created = await Create(client, new ChannelInput($"  {name}  ", " Core ", "  华南区  ", " 厂商甲\n厂商乙 ",
            "  协同销售 ", " 技术支持  ", " 合作意愿强 "));
        Assert.NotEqual(Guid.Empty, created.Id);
        Assert.Equal(new ChannelModel(created.Id, name, "Core", "华南区", "厂商甲\n厂商乙", "协同销售", "技术支持", "合作意愿强"), created);
        Assert.Equal(created, Assert.Single((await List(client, query)).Items));

        var url = $"{Url}/{created.Id}";
        var input = new { fullName = $" {name}新 ", channelType = "HighValue", scale = " \t ", mainVendors = "", cooperationNeeds = "  新诉求 " };
        using var edited = await client.PutAsJsonAsync(url, input, Token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        var updated = await edited.Content.ReadFromJsonAsync<ChannelModel>(Token);
        Assert.Equal(new ChannelModel(created.Id, name + "新", "HighValue", null, null, "新诉求", null, null), updated);
        Assert.Equal(updated, Assert.Single((await List(client, query)).Items));

        using var deleted = await client.DeleteAsync(url, Token);
        using var repeated = await client.DeleteAsync(url, Token);
        using var missing = await client.PutAsJsonAsync(url, input, Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        using var emptyId = await client.PutAsJsonAsync($"{Url}/{Guid.Empty}", input, Token);
        Assert.Equal(HttpStatusCode.NotFound, emptyId.StatusCode);
        Assert.Empty((await List(client, query)).Items);
    }

    [Fact]
    public async Task ValidatesRequiredFieldsExactTypesAndLengthLimitsBeforeWriting()
    {
        using var client = await Admin();
        var prefix = Guid.NewGuid().ToString("N");
        var text = new string('字', 2000);
        var input = new ChannelInput(prefix.PadRight(200, '名'), "Standard", text[..200], text[..1000], text, text, text);
        var channel = await Create(client, input);
        var url = $"{Url}/{channel.Id}";
        object[] invalid = [
            new { channelType = "Core" }, new { fullName = prefix }, new { fullName = prefix, channelType = 1 },
            new { fullName = prefix, channelType = "Core", scale = 1 },
            input with { FullName = " \t " }, input with { FullName = input.FullName + "字" },
            input with { ChannelType = " " }, input with { ChannelType = "core" }, input with { ChannelType = "1" },
            input with { ChannelType = "invalid" }, input with { Scale = input.Scale + "字" },
            input with { MainVendors = input.MainVendors + "字" }, input with { CooperationNeeds = text + "字" },
            input with { CooperationOpportunities = text + "字" }, input with { CooperationRecognition = text + "字" },
            input with { MainVendors = "厂\0商" }
        ];
        foreach (var body in invalid)
        {
            using var create = await client.PostAsJsonAsync(Url, body, Token);
            using var edit = await client.PutAsJsonAsync(url, body, Token);
            Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
        }
        foreach (var query in new[] { "page=0", "pageSize=0", "pageSize=101", "channelType=1", "channelType=core", "channelType=unknown" })
        {
            using var response = await client.GetAsync($"{Url}?{query}", Token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        Assert.Equal(channel, Assert.Single((await List(client, $"?search={prefix}")).Items));
    }

    [Fact]
    public async Task ConcurrentCreatesAndRenamesRespectUniqueTrimmedFullName()
    {
        using var client = await Admin();
        var name = $"并发{Guid.NewGuid():N}";
        var input = new ChannelInput(name, "Core");
        var responses = await Task.WhenAll(client.PostAsJsonAsync(Url, input, Token),
            client.PostAsJsonAsync(Url, input with { FullName = $" {name} " }, Token));
        using var created = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Created);
        using var conflict = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Conflict);
        var other = await Create(client, new ChannelInput(name + "分公司", "Standard"));
        using var duplicate = await client.PutAsJsonAsync($"{Url}/{other.Id}", input, Token);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        var list = await List(client, $"?search={name}");
        Assert.Equal(2, list.Total);
        Assert.Contains(other, list.Items);
    }

    [Fact]
    public async Task LiteralSearchAndTypeIntersectBeforeCountingAndPagingInCreationOrder()
    {
        using var client = await Admin();
        var prefix = $"Acme{Guid.NewGuid():N}";
        var company = new ChannelInput($"甲{prefix}集团", "Core");
        var first = await Create(client, company);
        var second = await Create(client, new ChannelInput($"乙{prefix}_Xy\\分部", "Core"));
        var third = await Create(client, new ChannelInput($"丙{Guid.NewGuid():N}", "HighValue", MainVendors: $"供应商{prefix}%_\\总厂"));
        await Create(client, new ChannelInput($"丁{Guid.NewGuid():N}", "Core", CooperationRecognition: prefix));
        using var edit = await client.PutAsJsonAsync($"{Url}/{first.Id}", company with { Scale = "新规模" }, Token);
        edit.EnsureSuccessStatusCode();

        var query = $"?search={prefix.ToLowerInvariant()}";
        var all = await List(client, query + "&page=1&pageSize=30");
        Assert.Equal(3, all.Total);
        Assert.Equal([third.Id, second.Id, first.Id], all.Items.Select(c => c.Id));
        Assert.Equal(second, Assert.Single((await List(client, query + "_")).Items));
        Assert.Equal(third, Assert.Single((await List(client, query + "%25")).Items));
        Assert.Equal(third, Assert.Single((await List(client, query + "%25_%5C")).Items));
        Assert.Empty((await List(client, query + "%25_%5C&channelType=Core")).Items);
        var filtered = query + "&channelType=Core&pageSize=1";
        var page = await List(client, filtered);
        Assert.Equal(2, page.Total);
        Assert.Equal(second, Assert.Single(page.Items));
        Assert.Equal(first with { Scale = "新规模" }, Assert.Single((await List(client, filtered + "&page=2")).Items));
        var last = await List(client, filtered + "&page=3");
        Assert.Equal(2, last.Total);
        Assert.Empty(last.Items);
    }

    [Fact]
    public async Task ExistingDatabaseGetsChannelConstraintsWithoutLosingDataOnRestart()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        await db.Database.ExecuteSqlRawAsync("""
            CREATE SCHEMA channel_upgrade_test;
            SET LOCAL search_path TO channel_upgrade_test, pg_catalog;
            CREATE TABLE "Customers" ("FullName" text NOT NULL);
            INSERT INTO "Customers" VALUES ('原客户');
            """, Token);
        await ChannelSchema.EnsureAsync(db);
        var channel = new Channel { FullName = "原渠道", ChannelType = "HighValue", MainVendors = "原厂商" };
        db.Channels.Add(channel);
        await db.SaveChangesAsync(Token);
        // Simulate the installation immediately before channel follow-ups shipped.
        await db.Database.ExecuteSqlRawAsync("DROP TABLE channel_upgrade_test.\"ChannelFollowUps\"", Token);
        await ChannelSchema.EnsureAsync(db);
        var entry = new ChannelFollowUp { ChannelId = channel.Id, Date = new DateOnly(2026, 3, 2),
            Content = "原记录", UserName = "原用户", UserId = Guid.NewGuid() };
        db.ChannelFollowUps.Add(entry);
        await db.SaveChangesAsync(Token);
        // Upgrade a database with channels and follow-ups but no channel contacts yet.
        await db.Database.ExecuteSqlRawAsync("DROP TABLE channel_upgrade_test.\"ChannelContacts\"", Token);
        await ChannelSchema.EnsureAsync(db);
        var contact = new ChannelContact { ChannelId = channel.Id, Name = "渠道联系人", Phones = ["13800138000"] };
        db.ChannelContacts.Add(contact);
        await db.SaveChangesAsync(Token);
        await ChannelSchema.EnsureAsync(db);
        Assert.Equal(contact.Id, await db.ChannelContacts.Select(c => c.Id).SingleAsync(Token));
        await CheckContactConstraints(db, channel.Id);
        Assert.Equal(entry.Id, await db.ChannelFollowUps.Select(f => f.Id).SingleAsync(Token));
        Assert.Equal("原客户", await db.Customers.Select(c => c.FullName).SingleAsync(Token));
        var stored = await db.Channels.AsNoTracking().SingleAsync(Token);
        Assert.Equal(channel.Id, stored.Id);
        Assert.Equal("原厂商", stored.MainVendors);

        async Task CheckConstraint(string name, string type, string constraint)
        {
            var invalid = new Channel { FullName = name, ChannelType = type };
            db.Channels.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
        await CheckConstraint("原渠道", "Standard", "IX_Channels_FullName");
        await CheckConstraint("  ", "Core", "CK_Channels_FullName");
        await CheckConstraint("渠道", "unknown", "CK_Channels_ChannelType");
        entry.Content = "\t \n";
        var blank = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
        Assert.Equal("CK_ChannelFollowUps_Content", Assert.IsType<PostgresException>(blank.InnerException).ConstraintName);
        await db.Channels.ExecuteDeleteAsync(Token);
        Assert.False(await db.ChannelFollowUps.AnyAsync(Token));
        Assert.False(await db.ChannelContacts.AnyAsync(Token));
    }
}
