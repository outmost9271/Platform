using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.ProductLines.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Features.ServiceTickets.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class CustomerModulesTests
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private static Customer NewCustomer() => new() { FullName = $"概览{Guid.NewGuid():N}" };
    private static DateOnly BeijingToday => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));

    private static async Task<T> Read<T>(HttpClient client, string url) =>
        (await client.GetFromJsonAsync<T>(url, IntegrationTestClient.JsonOptions, Token))!;

    private static async Task Expect(HttpClient client, string url, HttpStatusCode status)
    {
        using var response = await client.GetAsync(url, Token);
        Assert.Equal(status, response.StatusCode);
    }

    [Fact]
    public async Task OverviewRequiresLoginAndReflectsProjectGrantsAndRevocationWithoutAnotherLogin()
    {
        var (session, actor, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = session;
        var (administrator, owner, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var admin = administrator;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = NewCustomer();
        var contact = new CustomerContact { CustomerId = customer.Id, Name = "联系人", Phones = ["13800138000"] };
        db.AddRange(customer, contact, new SalesProject
        {
            CustomerId = customer.Id, ContactIds = [contact.Id], ContactNames = [contact.Name], Name = "其他销售的项目",
            OwnerId = owner.Id, OpportunityAmount = 123, EstimatedGrossProfit = 23, ProjectStatus = "sprint", ProjectType = "renewal",
            ExpectedSigningDate = BeijingToday.AddDays(30)
        });
        await db.SaveChangesAsync(Token);
        var url = $"/api/customers/{customer.Id}";
        var projects = $"/api/sales-projects?customerId={customer.Id}";
        using var anonymous = factory.CreateClient();
        await Expect(anonymous, url + "/overview", HttpStatusCode.Unauthorized);
        await Expect(client, $"/api/customers/{Guid.NewGuid()}/overview", HttpStatusCode.NotFound);

        async Task AssertHidden()
        {
            using var response = await client.GetAsync(url + "/overview", Token);
            response.EnsureSuccessStatusCode();
            Assert.True(response.Headers.CacheControl?.NoStore);
            var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
            Assert.Equal(["contacts", "followUps", "projects", "tickets", "today"],
                json.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
            Assert.Equal(JsonValueKind.Null, json.GetProperty("projects").ValueKind);
            Assert.Null((await Read<CustomerDetailsModel>(client, url)).Counts.Projects);
            await Expect(client, projects, HttpStatusCode.Forbidden);
        }

        await AssertHidden();
        var details = await Read<CustomerDetailsModel>(admin, url);
        Assert.Equal(1, details.Counts.Projects);
        admin.DefaultRequestHeaders.Add("X-CSRF-TOKEN", details.RequestToken);
        using var role = await admin.PostAsJsonAsync("/api/admin/roles", new
        {
            name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.ProjectsAccess }
        }, Token);
        role.EnsureSuccessStatusCode();
        var roleId = (await role.Content.ReadFromJsonAsync<BusinessRoleModel>(Token))!.Id;
        var grant = $"/api/admin/roles/users/{actor.Id}/{roleId}";
        using var assigned = await admin.PutAsync(grant, null, Token);
        assigned.EnsureSuccessStatusCode();
        var visible = (await Read<CustomerOverviewModel>(client, url + "/overview")).Projects;
        Assert.NotNull(visible);
        Assert.Equal(1, visible.Total);
        Assert.Equal(123m, visible.Amount);
        var projectOnly = await Read<CustomerDetailsModel>(client, url);
        Assert.Equal(visible.Total, projectOnly.Counts.Projects);
        Assert.Null(projectOnly.Channels);
        await Expect(client, projects, HttpStatusCode.OK);
        using var revoked = await admin.DeleteAsync(grant, Token);
        revoked.EnsureSuccessStatusCode();
        await AssertHidden();
    }

    [Fact]
    public async Task OverviewAndDrillDownsShareBeijingMidnightsAcrossAllPagesAndExcludeOtherCustomers()
    {
        var (session, owner, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var client = session;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = NewCustomer();
        var other = NewCustomer();
        db.Customers.AddRange(customer, other);
        const string range = "from=2024-02-29&to=2024-03-01";
        var start = new DateTimeOffset(2024, 2, 28, 16, 0, 0, TimeSpan.Zero);
        var until = start.AddDays(2);
        var last = until.AddMicroseconds(-1);
        CustomerContact Contact(Customer parent, DateTimeOffset at, bool? employed) => new()
        {
            CustomerId = parent.Id, CreatedAt = at, Name = "联系人", IsEmployed = employed,
            Phones = [employed == false ? "010-12345678" : "13800138000"],
            Emails = employed is null ? [] : ["contact@example.org"]
        };
        var firstContact = Contact(customer, start, true);
        var lastContact = Contact(customer, last, false);
        var otherContact = Contact(other, start, true);
        db.CustomerContacts.AddRange(firstContact, lastContact, Contact(customer, start.AddMicroseconds(-1), true),
            Contact(customer, until, false), otherContact);
        var emailOnly = Contact(customer, start.AddMinutes(1), null);
        emailOnly.Phones = [];
        emailOnly.Emails = ["contact@example.org"];
        db.CustomerContacts.Add(emailOnly);
        db.CustomerContacts.AddRange(Enumerable.Range(2, 29).Select(i => Contact(customer, start.AddMinutes(i), null)));

        var today = BeijingToday;
        SalesProject Project(CustomerContact contact, DateTimeOffset at, int stage, decimal amount, string result = "open") => new()
        {
            CustomerId = contact.CustomerId, ContactIds = [contact.Id], ContactNames = [contact.Name],
            Name = "商机", OwnerId = owner.Id, CreatedAt = at, Stage = stage, OpportunityAmount = amount, EstimatedGrossProfit = 0.01m,
            ProjectStatus = "committed", ProjectType = "initialContact", ExpectedSigningDate = today,
            Result = result, CompletedDate = stage == 7 ? today : null
        };
        var closing = Project(firstContact, start, 6, 1);
        var won = Project(firstContact, start, 7, 12.34m, "won");
        db.SalesProjects.AddRange(Project(firstContact, start, 2, 9_999_999_999.99m), Project(lastContact, last, 2, 0.02m),
            Project(firstContact, start, 3, 4), closing, won, Project(firstContact, start, 7, 1, "lost"),
            Project(lastContact, last, 7, 2, "invalid"), Project(firstContact, start.AddMicroseconds(-1), 2, 42),
            Project(firstContact, until, 2, 42), Project(otherContact, start, 2, 42));
        db.SalesProjects.AddRange(Enumerable.Range(1, 16).Select(i => Project(firstContact, start.AddMinutes(i), 1, 1)));
        await db.SaveChangesAsync(Token);

        var url = $"/api/customers/{customer.Id}";
        var overview = await Read<CustomerOverviewModel>(client, $"{url}/overview?{range}");
        Assert.Equal(today, overview.Today);
        Assert.Equal(new CustomerContactsOverview(32, 1, 1, 30, 2), overview.Contacts);
        var contacts = $"{url}/contacts?{range}";
        Assert.Equal(34, (await Read<CustomerContactsModel>(client, url + "/contacts")).Total);
        Assert.Equal(32, (await Read<CustomerContactsModel>(client, contacts)).Total);
        foreach (var (filter, expected) in new[] { ("employed", firstContact), ("notEmployed", lastContact) })
        {
            var filteredContacts = await Read<CustomerContactsModel>(client, $"{contacts}&employment={filter}");
            Assert.Equal(1, filteredContacts.Total);
            Assert.Equal(expected.Id, Assert.Single(filteredContacts.Items).Id);
        }
        Assert.Equal(30, (await Read<CustomerContactsModel>(client, contacts + "&employment=unknown")).Total);
        var complete = await Read<CustomerContactsModel>(client, contacts + "&employment=complete");
        Assert.Equal(overview.Contacts.Complete, complete.Total);
        Assert.Equal([firstContact.Id, lastContact.Id], complete.Items.Select(c => c.Id));

        var projects = overview.Projects;
        Assert.NotNull(projects);
        Assert.Equal(23, projects.Total);
        Assert.Equal(10_000_000_036.35m, projects.Amount);
        Assert.Equal([new CustomerProjectResult("open", 20, 10_000_000_021.01m), new("won", 1, 12.34m),
            new("lost", 1, 1m), new("invalid", 1, 2m)], projects.Results);
        Assert.Equal([16, 2, 1, 0, 0, 1, 3], projects.Stages.Select(s => s.Count));
        Assert.Equal(new CustomerProjectStage(6, "项目完结", 1), projects.Stages[^2]);
        Assert.Equal(new CustomerProjectStage(7, "已完结", 3), projects.Stages[^1]);
        var list = $"/api/sales-projects?customerId={customer.Id}";
        Assert.Equal(25, (await Read<JsonElement>(client, list)).GetProperty("total").GetInt32());
        var filtered = await Read<JsonElement>(client, $"{list}&{range}");
        Assert.Equal(projects.Total, filtered.GetProperty("total").GetInt32());
        Assert.Equal(projects.Stages.Select(s => s.Count), filtered.GetProperty("stageCounts").Deserialize<int[]>());
        var open = await Read<JsonElement>(client, $"{list}&{range}&result=open&stage=6");
        Assert.Equal(closing.Id, Assert.Single(open.GetProperty("items").EnumerateArray()).GetProperty("id").GetGuid());
        var drill = $"{list}&{range}&result=won";
        var match = await Read<JsonElement>(client, drill + "&stage=7");
        var item = Assert.Single(match.GetProperty("items").EnumerateArray());
        Assert.Equal(won.Id, item.GetProperty("id").GetGuid());
        Assert.Equal(12.34m, item.GetProperty("opportunityAmount").GetDecimal());
        Assert.Equal(projects.Stages.Select(s => s.Count), match.GetProperty("stageCounts").Deserialize<int[]>());
        Assert.Equal(0, (await Read<JsonElement>(client, drill + "&stage=6")).GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task OverviewIntersectsTicketStartsAndIndependentFollowUpDatesWithRollingWindows()
    {
        var (session, actor, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = session;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = NewCustomer();
        var other = NewCustomer();
        var product = new ProductLine { Name = $"产品{Guid.NewGuid():N}" };
        db.AddRange(customer, other, product);
        var today = BeijingToday;
        ServiceTicket Ticket(Customer parent, int days, string level, bool completed = false) => new()
        {
            CustomerId = parent.Id, StartDate = today.AddDays(-days), CreatorName = actor.UserName,
            FaultHandling = new() { ProblemLevel = level, ProductLineId = product.Id },
            CompletedAt = completed ? DateTimeOffset.UtcNow : null, CompletionDetails = completed ? "已处理" : null
        };
        var active = Ticket(customer, 0, "p4_consultation");
        db.ServiceTickets.AddRange(Ticket(customer, 31, "p3_analysis"), Ticket(customer, 30, "p1_data_loss", true),
            Ticket(customer, 29, "p1_security"), Ticket(customer, 4, "p2_virus"), Ticket(customer, 0, "p2_network_business", true),
            active, Ticket(other, 30, "p3_analysis"));
        db.ServiceTicketFollowUps.Add(new()
        {
            TicketId = active.Id, FollowUpDate = today, Content = "工单跟进不计入客户跟进", AuthorName = actor.UserName,
            TimeSlots = ["morning"], HandlingMethod = "remote"
        });
        var contact = Person(customer, "联系人");
        var foreign = Person(other, "其他联系人");
        db.CustomerContacts.AddRange(contact, foreign);
        CustomerFollowUp Entry(CustomerContact person, DateOnly date, int minute) => new()
        {
            CustomerId = person.CustomerId, Date = date, CreatedAt = DateTimeOffset.UnixEpoch.AddMinutes(minute),
            AuthorId = actor.Id, AuthorName = actor.UserName, Content = "跟进", NextPlan = "回访",
            FollowUpType = CustomerFollowUp.OpportunitySource, ContactIds = [person.Id], ContactNames = [person.Name]
        };
        db.CustomerFollowUps.AddRange(Entry(contact, today.AddDays(-31), 10), Entry(contact, today.AddDays(1 - today.Day), 0),
            Entry(contact, today, 1), Entry(contact, today, 2), Entry(contact, today, 2), Entry(contact, today, 3),
            Entry(contact, today.AddDays(1), 20), Entry(foreign, today, 30));
        await db.SaveChangesAsync(Token);

        var url = $"/api/customers/{customer.Id}";
        var all = await Read<CustomerOverviewModel>(client, url + "/overview");
        Assert.Equal(6, all.Tickets.Total);
        Assert.Equal(31, all.Tickets.LongestOpenDays);
        Assert.Equal(7, all.FollowUps.Total);
        Assert.Equal(5, all.FollowUps.ThisMonth);
        Assert.Equal(today.AddDays(1), all.FollowUps.Latest[0].Date);
        var start = today.AddDays(-30);
        var range = $"from={start:yyyy-MM-dd}&to={today:yyyy-MM-dd}";
        var overview = await Read<CustomerOverviewModel>(client, $"{url}/overview?{range}");
        var tickets = overview.Tickets;
        Assert.Equal(5, tickets.Total);
        Assert.Equal(3, tickets.Active);
        Assert.Equal(2, tickets.Completed);
        Assert.Equal(29, tickets.LongestOpenDays);
        Assert.Equal(4, tickets.Recent);
        Assert.Equal([new CustomerTicketLevel("P1", 1, 1), new("P2", 1, 1), new("P3", 0, 0), new("P4", 1, 0)], tickets.Levels);
        var history = await Read<CustomerFollowUpsModel>(client, $"{url}/follow-ups?{range}&page=99");
        Assert.Equal(5, history.Total);
        Assert.Equal(1, history.Page);
        Assert.Equal(history.Total, overview.FollowUps.Total);
        Assert.Equal(5, overview.FollowUps.ThisMonth);
        Assert.Equal(history.Items.Take(3).Select(f => f.Id), overview.FollowUps.Latest.Select(f => f.Id));
        Assert.Equivalent(history.Items[..3], overview.FollowUps.Latest, strict: true);
        Assert.All(overview.FollowUps.Latest, entry =>
        {
            Assert.Equal(CustomerFollowUp.OpportunitySource, entry.FollowUpType);
            Assert.Equal(new CustomerFollowUpContactSnapshot(contact.Id, contact.Name), Assert.Single(entry.Contacts));
            Assert.Null(entry.Channels);
        });
        var older = await Read<CustomerOverviewModel>(client, $"{url}/overview?from={start:yyyy-MM-dd}&to={start:yyyy-MM-dd}");
        Assert.Equal(1, older.Tickets.Total);
        Assert.Null(older.Tickets.LongestOpenDays);
        Assert.Equal(0, older.Tickets.Recent);
        var sameDay = await Read<CustomerOverviewModel>(client, $"{url}/overview?from={today:yyyy-MM-dd}&to={today:yyyy-MM-dd}");
        Assert.Equal(0, sameDay.Tickets.LongestOpenDays);
        Assert.Equal(2, sameDay.Tickets.Recent);
        Assert.Equal(today.Day == 1 ? 5 : 4, sameDay.FollowUps.ThisMonth);
        var future = await Read<CustomerOverviewModel>(client, $"{url}/overview?from={today.AddDays(1):yyyy-MM-dd}&to=9999-12-30");
        Assert.Equal(1, future.FollowUps.Total);
        Assert.Equal(0, future.FollowUps.ThisMonth);
    }

    [Fact]
    public async Task OverviewReturnsEmptyBucketsAndRejectsInvalidRangesOnEveryDrillDown()
    {
        var (session, customer) = await Setup();
        using var client = session;
        var (administrator, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var admin = administrator;
        var url = $"/api/customers/{customer.Id}";
        var empty = await Read<CustomerOverviewModel>(admin, url + "/overview?from=0001-01-02&to=9999-12-30");
        Assert.Equal(new CustomerContactsOverview(0, 0, 0, 0, 0), empty.Contacts);
        Assert.NotNull(empty.Projects);
        Assert.Equal(0, empty.Projects.Total);
        Assert.Equal(0m, empty.Projects.Amount);
        Assert.Equal(["open", "won", "lost", "invalid"], empty.Projects.Results.Select(r => r.Result));
        Assert.All(empty.Projects.Results, r => Assert.Equal((0, 0m), (r.Count, r.Amount)));
        Assert.Equal(Enumerable.Range(1, 7), empty.Projects.Stages.Select(s => s.Stage));
        Assert.All(empty.Projects.Stages, s => Assert.Equal(0, s.Count));
        Assert.Equal(0, empty.Tickets.Total);
        Assert.Null(empty.Tickets.LongestOpenDays);
        Assert.Equal(["P1", "P2", "P3", "P4"], empty.Tickets.Levels.Select(l => l.Priority));
        Assert.All(empty.Tickets.Levels, l => Assert.Equal((0, 0), (l.Active, l.Completed)));
        Assert.Empty(empty.FollowUps.Latest);
        Assert.Equal(0, empty.FollowUps.Total);

        foreach (var query in new[] { "from=2024-01-01", "to=2024-01-01", "from=2024-2-01&to=2024-02-28",
            "from=2023-02-29&to=2024-01-01", "from=2024-01-02&to=2024-01-01", "from=0001-01-01&to=2024-01-01",
            "from=2024-01-01&to=9999-12-31" })
            await Expect(admin, url + "/overview?" + query, HttpStatusCode.BadRequest);
        foreach (var path in new[] { url + "/contacts", url + "/follow-ups", "/api/sales-projects" })
            await Expect(admin, path + "?from=2024-01-01", HttpStatusCode.BadRequest);
        await Expect(client, url + "/contacts?employment=inactive", HttpStatusCode.BadRequest);
    }
}
