using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class CustomerFollowUpsTests(WebApplicationTestFactory factory)
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private static readonly DateOnly Date = new(2026, 3, 1);

    private async Task<(HttpClient Client, TestDataSeeder.SeededUser Actor, Guid CustomerId)> Setup()
    {
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var list = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", Token))!;
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", list.RequestToken);
        using var created = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"跟进{Guid.NewGuid():N}", null), Token);
        created.EnsureSuccessStatusCode();
        return (client, user, (await created.Content.ReadFromJsonAsync<CustomerModel>(Token))!.Id);
    }

    private static async Task<Guid> CreateContact(HttpClient client, Guid customerId, CustomerContactInput input)
    {
        using var response = await client.PostAsJsonAsync($"/api/customers/{customerId}/contacts", input, Token);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<CustomerContactModel>(Token))!.Id;
    }

    private static async Task<CustomerFollowUpsModel> History(HttpClient client, Guid customerId, string query = "") =>
        (await client.GetFromJsonAsync<CustomerFollowUpsModel>($"/api/customers/{customerId}/follow-ups{query}",
            IntegrationTestClient.JsonOptions, Token))!;

    private static async Task<CustomerFollowUpModel> Append(HttpClient client, Guid customerId, CustomerFollowUpInput input)
    {
        using var response = await client.PostAsJsonAsync($"/api/customers/{customerId}/follow-ups", input, Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadJsonAsync<CustomerFollowUpModel>())!;
    }

    [Fact]
    public async Task LoginAntiforgeryAndInputValidationProtectHistory()
    {
        var (session, _, id) = await Setup();
        using var client = session;
        var url = $"/api/customers/{id}/follow-ups";
        var contacts = $"/api/customers/{id}/follow-up-contacts";
        var valid = new CustomerFollowUpInput(Date, "已联系", "opportunitySource");
        using var anonymous = factory.CreateClient();
        using var deniedHistory = await anonymous.GetAsync(url, Token);
        using var deniedContacts = await anonymous.GetAsync(contacts, Token);
        using var deniedWrite = await anonymous.PostAsJsonAsync(url, valid, Token);
        Assert.Equal(HttpStatusCode.Unauthorized, deniedHistory.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, deniedContacts.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, deniedWrite.StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<CustomerFollowUpContactModel[]>(contacts, Token))!);

        var contactId = await CreateContact(client, id, new("联系人", ["13800138000"]));
        var breakthrough = valid with { FollowUpType = "keyContactBreakthrough" };
        object[] invalid = [new { valid.Date, valid.FollowUpType }, new { valid.Content, valid.FollowUpType },
            new { date = "2026-02-29", valid.Content, valid.FollowUpType },
            valid with { Date = DateOnly.MinValue }, valid with { Date = DateOnly.MaxValue },
            valid with { Content = " \n\t " }, valid with { Content = "正文\0" }, valid with { NextPlan = "计划\0" },
            valid with { Content = new string('字', 4001) }, valid with { NextPlan = new string('字', 4001) },
            new { valid.Date, valid.Content }, valid with { FollowUpType = "" }, valid with { FollowUpType = "OpportunitySource" },
            new { valid.Date, valid.Content, valid.FollowUpType, method = "phone" },
            new { valid.Date, valid.Content, valid.FollowUpType, contactId },
            new { valid.Date, valid.Content, valid.FollowUpType, channelIds = (Guid[]?)null },
            new { valid.Date, valid.Content, valid.FollowUpType, channelIds = new[] { "invalid" } },
            valid with { ContactIds = [] }, valid with { ContactIds = [contactId] },
            breakthrough, breakthrough with { ContactIds = [] }, breakthrough with { ContactIds = [Guid.Empty] },
            breakthrough with { ContactIds = [contactId, contactId] }, breakthrough with { ContactIds = [contactId, Guid.NewGuid()] },
            breakthrough with { ContactIds = [contactId], ChannelIds = [] },
            breakthrough with { ContactIds = [contactId], ChannelIds = [Guid.NewGuid()] },
            new { valid.Date, valid.Content, valid.FollowUpType, customerId = id },
            new { valid.Date, valid.Content, valid.FollowUpType, contactName = "伪造" },
            new { valid.Date, valid.Content, valid.FollowUpType, authorName = "伪造" },
            new { valid.Date, valid.Content, valid.FollowUpType, authorId = Guid.NewGuid() },
            new { valid.Date, valid.Content, valid.FollowUpType, createdAt = 0 }];
        foreach (var body in invalid)
        {
            using var response = await client.PostAsJsonAsync(url, body, Token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        using var noToken = await client.PostAsJsonAsync(url, valid, Token);
        Assert.Equal(HttpStatusCode.BadRequest, noToken.StatusCode);
        var empty = await History(client, id, "?page=2");
        Assert.Empty(empty.Items);
        Assert.Equal(0, empty.Total);
        Assert.Equal(1, empty.Page);
    }

    [Fact]
    public async Task ContactAndAuthorSnapshotsSurviveRenamesAndConcurrentContactDeletion()
    {
        var (session, actor, id) = await Setup();
        using var client = session;
        var url = $"/api/customers/{id}";
        var contact = new CustomerContactInput("原联系人", ["13800138000"]);
        var contactId = await CreateContact(client, id, contact);
        var anotherId = await CreateContact(client, id, contact with { Name = "另一位" });
        var input = new CustomerFollowUpInput(Date, "  到访\n交流  ", "keyContactBreakthrough", "  发送材料\n再约时间  ")
            { ContactIds = [anotherId, contactId] };
        var first = await Append(client, id, input);
        Assert.NotEqual(Guid.Empty, first.Id);
        Assert.Equal(Date, first.Date);
        Assert.Equal("keyContactBreakthrough", first.FollowUpType);
        Assert.Equal([new CustomerFollowUpContactSnapshot(anotherId, "另一位"), new(contactId, contact.Name)], first.Contacts);
        Assert.Null(first.Channels);
        Assert.Null(first.ContactId);
        Assert.Null(first.ContactName);
        Assert.Null(first.Method);
        Assert.Equal("到访\n交流", first.Content);
        Assert.Equal("发送材料\n再约时间", first.NextPlan);
        Assert.Equal(actor.UserName, first.AuthorName);
        Assert.True(first.CreatedAt > DateTimeOffset.UnixEpoch);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.Equal(actor.Id, await db.CustomerFollowUps.Where(f => f.Id == first.Id).Select(f => f.AuthorId).SingleAsync(Token));
        await db.Users.Where(u => u.Id == actor.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.RealName, "新姓名"), Token);
        using var edited = await client.PutAsJsonAsync($"{url}/contacts/{contactId}", contact with { Name = "新联系人" }, Token);
        edited.EnsureSuccessStatusCode();
        Assert.Equivalent(first, Assert.Single((await History(client, id)).Items), strict: true);
        var second = await Append(client, id, input with { NextPlan = " \t " });
        Assert.Equal(new CustomerFollowUpContactSnapshot(contactId, "新联系人"), second.Contacts[1]);
        Assert.Equal("新姓名", second.AuthorName);
        Assert.Null(second.NextPlan);

        var pending = client.PostAsJsonAsync($"{url}/follow-ups", input, Token);
        using var deleted = await client.DeleteAsync($"{url}/contacts/{contactId}", Token);
        using var racing = await pending;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(racing.StatusCode is HttpStatusCode.Created or HttpStatusCode.BadRequest);
        using var late = await client.PostAsJsonAsync($"{url}/follow-ups", input, Token);
        Assert.Equal(HttpStatusCode.BadRequest, late.StatusCode);
        var history = await History(client, id);
        Assert.Equal(racing.IsSuccessStatusCode ? 3 : 2, history.Total);
        var overview = (await client.GetFromJsonAsync<CustomerOverviewModel>($"{url}/overview", IntegrationTestClient.JsonOptions, Token))!;
        Assert.Equivalent(history.Items, overview.FollowUps.Latest, strict: true);
        Assert.All(history.Items, entry => Assert.Equal(entry.Id == first.Id ? first.Contacts : second.Contacts, entry.Contacts));
        Assert.Equivalent(first, Assert.Single(history.Items, f => f.Id == first.Id), strict: true);
        Assert.Equivalent(second, Assert.Single(history.Items, f => f.Id == second.Id), strict: true);
    }

    [Fact]
    public async Task HistoryClampsPagesInStableOrderAndContactChoicesAreCompleteButCustomerScoped()
    {
        var (session, actor, id) = await Setup();
        using var client = session;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var other = new Customer { FullName = $"其他{Guid.NewGuid():N}" };
        var foreign = new CustomerContact { CustomerId = other.Id, Name = "外部", Phones = ["13800138000"] };
        db.Customers.Add(other);
        db.CustomerContacts.Add(foreign);
        var time = DateTimeOffset.UnixEpoch;
        var contacts = Enumerable.Range(0, 31).Select(i => new CustomerContact
        {
            CustomerId = id, Name = $"联系人{i}", Position = i == 30 ? "经理" : null,
            Phones = ["13800138000"], CreatedAt = time.AddMinutes(i)
        }).ToArray();
        db.CustomerContacts.AddRange(contacts);
        await db.SaveChangesAsync(Token);
        var rows = Enumerable.Range(0, 31).Select(i => new CustomerFollowUp
        {
            CustomerId = id, Date = Date.AddDays(i % 2), CreatedAt = time.AddMinutes(i % 3),
            Content = $"记录{i}", AuthorId = actor.Id, AuthorName = actor.UserName
        }).ToArray();
        rows[0].ContactId = contacts[0].Id;
        rows[0].ContactName = contacts[0].Name;
        rows[0].Method = "phone";
        db.CustomerFollowUps.AddRange(rows);
        await db.SaveChangesAsync(Token);
        var input = new CustomerFollowUpInput(Date, "其他客户记录", "keyContactBreakthrough") { ContactIds = [foreign.Id] };
        await Append(client, other.Id, input);
        using var wrong = await client.PostAsJsonAsync($"/api/customers/{id}/follow-ups",
            input with { ContactIds = [contacts[0].Id, foreign.Id] }, Token);
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);

        var choices = (await client.GetFromJsonAsync<JsonElement[]>($"/api/customers/{id}/follow-up-contacts", Token))!;
        Assert.Equal(contacts.Select(c => c.Id), choices.Select(c => c.GetProperty("id").GetGuid()));
        Assert.Equal("联系人30", choices[^1].GetProperty("name").GetString());
        Assert.Equal("经理", choices[^1].GetProperty("position").GetString());
        Assert.Equal(["id", "name", "position"], choices[^1].EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        var first = await History(client, id);
        var last = await History(client, id, "?page=2147483647");
        Assert.Equal(1, first.Page);
        Assert.Equal(2, last.Page);
        Assert.Equal(31, first.Total);
        Assert.Equal(31, last.Total);
        Assert.Equal(30, first.Items.Length);
        Assert.Single(last.Items);
        Assert.Equal(rows.OrderByDescending(f => f.Date).ThenByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id).Select(f => f.Id),
            first.Items.Concat(last.Items).Select(f => f.Id));
        var clamped = await History(client, id, "?page=0");
        Assert.Equal(first.Items.Select(f => f.Id), clamped.Items.Select(f => f.Id));
        Assert.Equivalent(first, clamped, strict: true);
        var legacy = Assert.Single(first.Items.Concat(last.Items), f => f.Id == rows[0].Id);
        Assert.Null(legacy.FollowUpType);
        Assert.Empty(legacy.Contacts);
        Assert.Null(legacy.Channels);
        Assert.Equal(contacts[0].Id, legacy.ContactId);
        Assert.Equal(contacts[0].Name, legacy.ContactName);
        Assert.Equal("phone", legacy.Method);

        rows[0].ContactId = foreign.Id;
        rows[0].ContactName = foreign.Name;
        var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
        Assert.Equal("FK_CustomerFollowUps_Contact", Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
    }

    [Fact]
    public async Task ConcurrentSameDayAppendsAreIndependentAndCustomerDeletionLeavesNoOrphans()
    {
        var (session, _, id) = await Setup();
        using var client = session;
        var url = $"/api/customers/{id}";
        var limit = new string('字', 4000);
        var input = new CustomerFollowUpInput(Date, limit, "opportunitySource", limit) { ChannelIds = [] };
        var contactId = await CreateContact(client, id, new("联系人", ["13800138000"]));
        var linked = new CustomerFollowUpInput(Date, "另一次", "keyContactBreakthrough") { ContactIds = [contactId] };
        var entries = await Task.WhenAll(Append(client, id, input), Append(client, id, linked));
        Assert.Equal("opportunitySource", entries[0].FollowUpType);
        Assert.Empty(entries[0].Contacts);
        Assert.Null(entries[0].Channels);
        Assert.Null(entries[0].ContactId);
        Assert.Null(entries[0].ContactName);
        Assert.Null(entries[0].Method);
        Assert.Equal(limit, entries[0].Content);
        Assert.Equal(limit, entries[0].NextPlan);
        Assert.Equivalent(entries, (await History(client, id)).Items, strict: true);

        var pending = client.PostAsJsonAsync($"{url}/follow-ups", linked, Token);
        using var deleted = await client.DeleteAsync(url, Token);
        using var racing = await pending;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(racing.StatusCode is HttpStatusCode.Created or HttpStatusCode.NotFound);
        using var history = await client.GetAsync($"{url}/follow-ups", Token);
        using var choices = await client.GetAsync($"{url}/follow-up-contacts", Token);
        using var late = await client.PostAsJsonAsync($"{url}/follow-ups", input, Token);
        Assert.Equal(HttpStatusCode.NotFound, history.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, choices.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, late.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.CustomerFollowUps.AnyAsync(f => f.CustomerId == id, Token));
    }

    [Fact]
    public async Task UpgradingAndRestartingPreserveCustomersContactsAndConstrainedHistory()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var id = Guid.NewGuid();
        var contactId = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"""
            CREATE SCHEMA customer_follow_up_upgrade_test;
            SET LOCAL search_path TO customer_follow_up_upgrade_test, pg_catalog;
            CREATE TABLE "Customers" ("Id" uuid PRIMARY KEY, "FullName" text NOT NULL);
            INSERT INTO "Customers" VALUES ({id}, '原客户');
            CREATE TABLE "CustomerContacts" ("Id" uuid PRIMARY KEY, "CustomerId" uuid NOT NULL REFERENCES "Customers" ("Id"), "Name" text NOT NULL);
            INSERT INTO "CustomerContacts" VALUES ({contactId}, {id}, '原联系人');
            """, Token);
        await CustomerFollowUpSchema.EnsureAsync(db);
        var entry = new CustomerFollowUp
        {
            CustomerId = id, Date = Date, ContactId = contactId, ContactName = "原联系人", Method = "visit", Content = "原跟进",
            AuthorId = Guid.NewGuid(), AuthorName = "原用户"
        };
        db.CustomerFollowUps.Add(entry);
        await db.SaveChangesAsync(Token);
        // Reproduce the previous table layout with an existing follow-up, then upgrade twice.
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "CustomerFollowUps" DROP COLUMN "FollowUpType", DROP COLUMN "TargetIds", DROP COLUMN "TargetNames";
            """, Token);
        await CustomerFollowUpSchema.EnsureAsync(db);
        await CustomerFollowUpSchema.EnsureAsync(db);
        Assert.Equal("原客户", await db.Customers.Select(c => c.FullName).SingleAsync(Token));
        Assert.Equal("原联系人", await db.CustomerContacts.Select(c => c.Name).SingleAsync(Token));
        var upgraded = await db.CustomerFollowUps.AsNoTracking().SingleAsync(Token);
        Assert.Equal(entry.Id, upgraded.Id);
        Assert.Equal(contactId, upgraded.ContactId);
        Assert.Equal("visit", upgraded.Method);
        Assert.Null(upgraded.FollowUpType);
        Assert.Empty(upgraded.TargetIds);
        Assert.Empty(upgraded.TargetNames);

        async Task CheckConstraint(string name)
        {
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(name, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
        }
        entry.FollowUpType = "opportunitySource";
        await CheckConstraint("CK_CustomerFollowUps_Targets");
        entry.FollowUpType = null;
        entry.Method = "email";
        await CheckConstraint("CK_CustomerFollowUps_Method");
        entry.Method = null;
        entry.Date = DateOnly.MaxValue;
        await CheckConstraint("CK_CustomerFollowUps_Date");
        entry.Date = Date;
        entry.Content = "\t \n";
        await CheckConstraint("CK_CustomerFollowUps_Content");
        db.ChangeTracker.Clear();
        var current = new CustomerFollowUp
        {
            CustomerId = id, Date = Date, Content = "新跟进", AuthorId = entry.AuthorId, AuthorName = entry.AuthorName,
            FollowUpType = "unknown"
        };
        db.CustomerFollowUps.Add(current);
        await CheckConstraint("CK_CustomerFollowUps_Targets");
        current.FollowUpType = "keyContactBreakthrough";
        await CheckConstraint("CK_CustomerFollowUps_Targets");
        current.TargetIds = [contactId];
        await CheckConstraint("CK_CustomerFollowUps_Targets");
        current.TargetNames = ["原联系人"];
        await db.SaveChangesAsync(Token);
        await db.CustomerContacts.ExecuteDeleteAsync(Token);
        var retained = await db.CustomerFollowUps.AsNoTracking().SingleAsync(f => f.Id == current.Id, Token);
        Assert.Equal(current.TargetIds, retained.TargetIds);
        Assert.Equal(current.TargetNames, retained.TargetNames);
        var stored = await db.CustomerFollowUps.AsNoTracking().SingleAsync(f => f.Id == entry.Id, Token);
        Assert.Null(stored.ContactId);
        Assert.Equal("原联系人", stored.ContactName);
        Assert.Equal("原跟进", stored.Content);
        await db.Customers.ExecuteDeleteAsync(Token);
        Assert.Empty(await db.CustomerFollowUps.ToArrayAsync(Token));
    }
}
