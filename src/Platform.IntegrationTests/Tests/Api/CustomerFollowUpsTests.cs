using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Infrastructure.Database;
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
        var options = (await client.GetFromJsonAsync<CustomerFollowUpOptionsModel>(contacts, Token))!;
        Assert.Equal(id, options.CustomerId);
        Assert.Empty(options.Contacts);
        Assert.Null(options.Channels);
        var contactId = await CreateContact(client, id, new("联系人", ["13800138000"]));
        var valid = new CustomerFollowUpInput(Date, "已联系", "opportunitySource") { ContactIds = [contactId] };
        using var anonymous = factory.CreateClient();
        using var deniedHistory = await anonymous.GetAsync(url, Token);
        using var deniedContacts = await anonymous.GetAsync(contacts, Token);
        using var deniedWrite = await anonymous.PostAsJsonAsync(url, valid, Token);
        Assert.Equal(HttpStatusCode.Unauthorized, deniedHistory.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, deniedContacts.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, deniedWrite.StatusCode);

        var breakthrough = valid with { FollowUpType = "keyContactBreakthrough", BreakthroughAchieved = false };
        object[] invalid = [new { valid.Date, valid.FollowUpType, valid.ContactIds }, new { valid.Content, valid.FollowUpType, valid.ContactIds },
            new { date = "2026-02-29", valid.Content, valid.FollowUpType, valid.ContactIds },
            valid with { Date = DateOnly.MinValue }, valid with { Date = DateOnly.MaxValue },
            valid with { Content = " \n\t " }, valid with { Content = "正文\0" }, valid with { NextPlan = "计划\0" },
            valid with { Content = new string('字', 4001) }, valid with { NextPlan = new string('字', 4001) },
            new { valid.Date, valid.Content, valid.ContactIds }, new { valid.Date, valid.Content, valid.ContactIds, followUpType = (string?)null },
            valid with { FollowUpType = "" }, valid with { FollowUpType = "OpportunitySource" },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, method = "phone" },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, contactId },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, channelIds = (Guid[]?)null },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, channelIds = Array.Empty<Guid>() },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, channels = (object?)null },
            new { valid.Date, valid.Content, valid.FollowUpType }, valid with { ContactIds = [] },
            new { valid.Date, valid.Content, valid.FollowUpType, channels = Array.Empty<object>() },
            valid with { ContactIds = [], Channels = [] }, valid with { ContactIds = [Guid.Empty] },
            valid with { ContactIds = [contactId, contactId] }, valid with { ContactIds = [contactId, Guid.NewGuid()] },
            valid with { BreakthroughAchieved = false }, valid with { BreakthroughAchieved = true },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, breakthroughAchieved = (bool?)null },
            new { breakthrough.Date, breakthrough.Content, breakthrough.FollowUpType, breakthrough.ContactIds },
            new { breakthrough.Date, breakthrough.Content, breakthrough.FollowUpType, breakthrough.ContactIds,
                breakthroughAchieved = (bool?)null },
            new { breakthrough.Date, breakthrough.Content, breakthrough.FollowUpType, breakthrough.ContactIds,
                breakthroughAchieved = "false" },
            new { breakthrough.Date, breakthrough.Content, breakthrough.FollowUpType, breakthrough.BreakthroughAchieved },
            breakthrough with { ContactIds = [] }, breakthrough with { ContactIds = [Guid.Empty] },
            breakthrough with { ContactIds = [contactId, contactId] }, breakthrough with { ContactIds = [contactId, Guid.NewGuid()] },
            breakthrough with { Channels = [] },
            new { breakthrough.Date, breakthrough.Content, breakthrough.FollowUpType, breakthrough.ContactIds,
                breakthrough.BreakthroughAchieved, channels = (object?)null },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, customerId = id },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, contactName = "伪造" },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, authorName = "伪造" },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, authorId = Guid.NewGuid() },
            new { valid.Date, valid.Content, valid.FollowUpType, valid.ContactIds, createdAt = 0 }];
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
            { BreakthroughAchieved = false, ContactIds = [anotherId, contactId] };
        var first = await Append(client, id, input);
        Assert.NotEqual(Guid.Empty, first.Id);
        Assert.Equal(Date, first.Date);
        Assert.Equal("keyContactBreakthrough", first.FollowUpType);
        Assert.False(first.BreakthroughAchieved);
        Assert.Equal([new CustomerFollowUpContactSnapshot(anotherId, "另一位"), new(contactId, contact.Name)], first.Contacts);
        Assert.Null(first.Channels);
        Assert.Equal("到访\n交流", first.Content);
        Assert.Equal("发送材料\n再约时间", first.NextPlan);
        Assert.Equal(actor.UserName, first.AuthorName);
        Assert.True(first.CreatedAt > DateTimeOffset.UnixEpoch);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var stored = await db.CustomerFollowUps.AsNoTracking().SingleAsync(f => f.Id == first.Id, Token);
        Assert.Equal(actor.Id, stored.AuthorId);
        Assert.False(stored.BreakthroughAchieved);
        await db.Users.Where(u => u.Id == actor.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.RealName, "新姓名"), Token);
        using var edited = await client.PutAsJsonAsync($"{url}/contacts/{contactId}", contact with { Name = "新联系人" }, Token);
        edited.EnsureSuccessStatusCode();
        Assert.Equivalent(first, Assert.Single((await History(client, id)).Items), strict: true);
        var second = await Append(client, id, input with { BreakthroughAchieved = true, NextPlan = " \t " });
        Assert.True(second.BreakthroughAchieved);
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
            FollowUpType = CustomerFollowUp.KeyContactBreakthrough, BreakthroughAchieved = i % 2 == 0,
            ContactIds = [contacts[i].Id], ContactNames = [contacts[i].Name],
            Content = $"记录{i}", AuthorId = actor.Id, AuthorName = actor.UserName
        }).ToArray();
        db.CustomerFollowUps.AddRange(rows);
        await db.SaveChangesAsync(Token);
        var source = new CustomerFollowUpInput(Date, "其他客户记录", "opportunitySource") { ContactIds = [foreign.Id] };
        var breakthrough = source with { FollowUpType = "keyContactBreakthrough", BreakthroughAchieved = true };
        await Append(client, other.Id, breakthrough);
        foreach (var input in new[] { breakthrough, source })
        {
            using var wrong = await client.PostAsJsonAsync($"/api/customers/{id}/follow-ups",
                input with { ContactIds = [contacts[0].Id, foreign.Id] }, Token);
            Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        }

        var json = await client.GetFromJsonAsync<JsonElement>($"/api/customers/{id}/follow-up-contacts", Token);
        Assert.Equal(["channels", "contacts", "customerId"], json.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        Assert.Equal(JsonValueKind.Null, json.GetProperty("channels").ValueKind);
        var choices = json.Deserialize<CustomerFollowUpOptionsModel>(JsonSerializerOptions.Web)!;
        Assert.Equal(id, choices.CustomerId);
        Assert.Equal(contacts.Select(c => new CustomerFollowUpContactModel(c.Id, c.Name, c.Position)), choices.Contacts);
        Assert.Equal(["id", "name", "position"],
            json.GetProperty("contacts")[30].EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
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
        var snapshots = first.Items.Concat(last.Items).ToDictionary(f => f.Id, f => Assert.Single(f.Contacts));
        Assert.Equal(contacts.Select(c => new CustomerFollowUpContactSnapshot(c.Id, c.Name)), rows.Select(r => snapshots[r.Id]));
    }

    [Fact]
    public async Task ConcurrentSameDayAppendsAreIndependentAndCustomerDeletionLeavesNoOrphans()
    {
        var (session, _, id) = await Setup();
        using var client = session;
        var url = $"/api/customers/{id}";
        var limit = new string('字', 4000);
        var contactId = await CreateContact(client, id, new("联系人", ["13800138000"]));
        var input = new CustomerFollowUpInput(Date, limit, "opportunitySource", limit) { ContactIds = [contactId] };
        var linked = new CustomerFollowUpInput(Date, "另一次", "keyContactBreakthrough")
            { BreakthroughAchieved = true, ContactIds = [contactId] };
        var entries = await Task.WhenAll(Append(client, id, input), Append(client, id, linked));
        Assert.Equal("opportunitySource", entries[0].FollowUpType);
        Assert.Null(entries[0].BreakthroughAchieved);
        Assert.Equal(new CustomerFollowUpContactSnapshot(contactId, "联系人"), Assert.Single(entries[0].Contacts));
        Assert.Null(entries[0].Channels);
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
    public async Task DatabaseEnforcesFollowUpTypePairedSnapshotsAndCustomerOwnership()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var customer = new Customer { FullName = $"跟进{Guid.NewGuid():N}" };
        var contact = new CustomerContact { CustomerId = customer.Id, Name = "联系人", Phones = ["13800138000"] };
        db.AddRange(customer, contact);
        await db.SaveChangesAsync(Token);
        var entry = new CustomerFollowUp
        {
            CustomerId = customer.Id, Date = Date, FollowUpType = null!, Content = "沟通记录",
            ContactIds = [contact.Id], ContactNames = [contact.Name], AuthorId = Guid.NewGuid(), AuthorName = "跟进人"
        };
        db.CustomerFollowUps.Add(entry);
        var missing = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
        var violation = Assert.IsType<PostgresException>(missing.InnerException);
        Assert.Equal(PostgresErrorCodes.NotNullViolation, violation.SqlState);
        Assert.Equal(nameof(CustomerFollowUp.FollowUpType), violation.ColumnName);

        async Task CheckConstraint(string name = "CK_CustomerFollowUps_Targets")
        {
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(name, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
        }
        entry.FollowUpType = "unknown";
        await CheckConstraint();
        entry.FollowUpType = CustomerFollowUp.KeyContactBreakthrough;
        await CheckConstraint();
        entry.FollowUpType = CustomerFollowUp.OpportunitySource;
        entry.BreakthroughAchieved = false;
        await CheckConstraint();
        entry.BreakthroughAchieved = true;
        await CheckConstraint();

        entry.ContactIds = [];
        entry.ContactNames = [];
        entry.FollowUpType = CustomerFollowUp.KeyContactBreakthrough;
        await CheckConstraint();
        entry.FollowUpType = CustomerFollowUp.OpportunitySource;
        entry.BreakthroughAchieved = null;
        await CheckConstraint();
        entry.ContactIds = [contact.Id];
        await CheckConstraint();
        entry.ContactNames = [""];
        await CheckConstraint();
        entry.ContactNames = [contact.Name];
        entry.ContactIds = [Guid.Empty];
        await CheckConstraint();
        entry.ContactIds = [contact.Id];

        entry.ChannelIds = [Guid.NewGuid()];
        entry.ChannelNames = ["渠道"];
        await CheckConstraint();
        entry.ChannelContactIds = [Guid.NewGuid()];
        await CheckConstraint();
        entry.ChannelContactNames = [""];
        await CheckConstraint();
        entry.ChannelContactNames = ["渠道联系人"];
        entry.ChannelContactIds = [Guid.Empty];
        await CheckConstraint();
        entry.ChannelContactIds = [Guid.NewGuid()];
        entry.ChannelNames = [];
        await CheckConstraint();
        entry.ChannelNames = [""];
        await CheckConstraint();
        entry.ChannelNames = ["渠道"];
        entry.ChannelIds = [Guid.Empty];
        await CheckConstraint();
        entry.ChannelIds = [Guid.NewGuid()];
        entry.FollowUpType = CustomerFollowUp.KeyContactBreakthrough;
        entry.BreakthroughAchieved = false;
        await CheckConstraint();
        entry.FollowUpType = CustomerFollowUp.OpportunitySource;
        entry.BreakthroughAchieved = null;
        entry.Date = DateOnly.MaxValue;
        await CheckConstraint("CK_CustomerFollowUps_Date");
        entry.Date = Date;
        entry.Content = "\t \n";
        await CheckConstraint("CK_CustomerFollowUps_Content");
        entry.Content = "沟通记录";
        entry.CustomerId = Guid.NewGuid();
        await CheckConstraint("FK_CustomerFollowUps_Customers_CustomerId");
        entry.CustomerId = customer.Id;
        await db.SaveChangesAsync(Token);

        Assert.Equal(1, await db.CustomerContacts.Where(c => c.Id == contact.Id).ExecuteDeleteAsync(Token));
        var stored = await db.CustomerFollowUps.AsNoTracking().SingleAsync(f => f.Id == entry.Id, Token);
        Assert.Equal(entry.ContactIds, stored.ContactIds);
        Assert.Equal(entry.ContactNames, stored.ContactNames);
        Assert.Equal(entry.ChannelIds, stored.ChannelIds);
        Assert.Equal(entry.ChannelNames, stored.ChannelNames);
        Assert.Equal(entry.ChannelContactIds, stored.ChannelContactIds);
        Assert.Equal(entry.ChannelContactNames, stored.ChannelContactNames);
        Assert.Equal(1, await db.Customers.Where(c => c.Id == customer.Id).ExecuteDeleteAsync(Token));
        Assert.False(await db.CustomerFollowUps.AnyAsync(f => f.CustomerId == customer.Id, Token));
    }
}
