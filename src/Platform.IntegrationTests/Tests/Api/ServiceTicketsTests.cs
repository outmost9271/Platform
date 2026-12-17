using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.ProductLines.Models;
using Platform.Web.Features.ServiceTickets.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class ServiceTicketsTests(WebApplicationTestFactory factory)
{
    private const string Root = "/api/service-tickets";
    private static CancellationToken Ct => TestContext.Current.CancellationToken;
    private static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
    private sealed record Fixture(HttpClient Client, CustomerModel Customer, CustomerModel Other, CustomerContactModel Contact, ProductLineModel Product);
    private static CreateServiceTicketInput Input(Fixture f) => new(f.Customer.Id, f.Contact.Id, "fault", Today.AddDays(-45),
        new("p1_data_loss", f.Product.Id));
    private static CreateFollowUpInput Follow(DateOnly day) => new("  排查记录  ", day, ["evening", "morning", "morning"], "remote");
    private static string Url(Guid? id) => $"{Root}/{id}";
    private static string Operations(Guid id) => $"{Root}/operations/{id}";

    private static async Task<T> Read<T>(HttpClient client, string url) =>
        (await client.GetFromJsonAsync<T>(url, IntegrationTestClient.JsonOptions, Ct))!;
    private static async Task<T> Response<T>(HttpResponseMessage response)
    {
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync(Ct)}");
        return (await response.Content.ReadJsonAsync<T>())!;
    }
    private static async Task<JsonElement> Code(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        var body = (await response.Content.ReadJsonAsync<JsonElement>());
        Assert.Equal(code, body.GetProperty("code").GetString());
        Assert.False(string.IsNullOrEmpty(body.GetProperty("requestId").GetString()));
        return body;
    }

    private async Task<Fixture> Setup()
    {
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        await AddCsrf(client);
        var prefix = Guid.NewGuid().ToString("N");
        using var customer = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"工单客户{prefix}", $"简称{prefix}"), Ct);
        using var other = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"另一客户{prefix}", null), Ct);
        var c = await Response<CustomerModel>(customer);
        using var contact = await client.PostAsJsonAsync($"/api/customers/{c.Id}/contacts", new CustomerContactInput("客户联系人", ["13800138000"], "黎工"), Ct);
        using var product = await client.PostAsJsonAsync("/api/product-lines", new ProductLineInput($"产品线{prefix}", "产品描述"), Ct);
        return new(client, c, await Response<CustomerModel>(other), await Response<CustomerContactModel>(contact), await Response<ProductLineModel>(product));
    }
    private static async Task AddCsrf(HttpClient client) => client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await Read<TicketListModel>(client, Root)).RequestToken);
    private static async Task<HttpResponseMessage> Write(HttpClient client, HttpMethod method, string url, object? data = null,
        string? etag = null, Guid? operation = null, string? confirmation = null)
    {
        using var request = new HttpRequestMessage(method, url);
        if (data is not null) request.Content = JsonContent.Create(data);
        if (etag is not null) request.Headers.TryAddWithoutValidation("If-Match", etag);
        request.Headers.Add("Idempotency-Key", (operation ?? Guid.NewGuid()).ToString());
        if (confirmation is not null) request.Headers.Add("X-Ticket-Confirmation", confirmation);
        return await client.SendAsync(request, Ct);
    }
    private static async Task<TicketDetailsModel> Create(Fixture f, CreateServiceTicketInput? input = null)
    {
        using var result = await Write(f.Client, HttpMethod.Post, Root, input ?? Input(f));
        var receipt = await Response<TicketOperationReceipt>(result);
        Assert.Equal(HttpStatusCode.Created, result.StatusCode);
        Assert.Equal(Url(receipt.TicketId), result.Headers.Location?.OriginalString);
        return await Read<TicketDetailsModel>(f.Client, Url(receipt.TicketId));
    }
    private static async Task<TicketOperationReceipt> Add(HttpClient client, TicketDetailsModel ticket, CreateFollowUpInput input)
    {
        using var result = await Write(client, HttpMethod.Post, Url(ticket.Ticket.Id) + "/follow-ups", input, ticket.Etag);
        return await Response<TicketOperationReceipt>(result);
    }

    [Fact]
    public async Task ReferencesAndCatalogAreScopedAndDeletionProtectsReferencedRecords()
    {
        var f = await Setup(); using var client = f.Client;
        var choices = await Read<CustomerChoiceModel[]>(client, $"{Root}/options/customers?selectedId={f.Customer.Id}&search=nonmatching");
        var choice = Assert.Single(choices);
        Assert.Equal((f.Customer.Id, f.Customer.ShortName, f.Customer.FullName), (choice.Id, choice.DisplayName, choice.FullName));
        var contacts = await Read<ContactChoiceModel[]>(client, $"{Root}/options/contacts?customerId={f.Customer.Id}");
        Assert.Equal(f.Contact.Id, Assert.Single(contacts).Id);
        Assert.Empty(await Read<ContactChoiceModel[]>(client, $"{Root}/options/contacts?customerId={f.Other.Id}&selectedId={f.Contact.Id}"));
        var levels = await Read<ProblemLevelOption[]>(client, $"{Root}/options/problem-levels");
        Assert.Equal(new[] { 4, 3, 1, 1 }, levels.GroupBy(level => level.Priority).Select(g => g.Count()));
        foreach (var option in levels)
            await Create(f, Input(f) with { FaultHandling = new(option.Value, f.Product.Id) });
        foreach (var path in new[] { $"/api/product-lines/{f.Product.Id}", $"/api/customers/{f.Customer.Id}", $"/api/customers/{f.Customer.Id}/contacts/{f.Contact.Id}" })
        {
            using var response = await client.DeleteAsync(path, Ct);
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        }
    }

    [Fact]
    public async Task ProductLineSearchMatchesLiteralNamesAndDescriptionsBeforePaging()
    {
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var http = client;
        await AddCsrf(http);
        var prefix = Guid.NewGuid().ToString("N");
        var keyword = $"{prefix}Alpha%_";
        foreach (var input in new[] { new ProductLineInput(keyword), new ProductLineInput($"Z{prefix}", $"支持 {keyword}"),
            new ProductLineInput($"{prefix}AlphaXYZ") })
        {
            using var created = await http.PostAsJsonAsync("/api/product-lines", input, Ct);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }
        var url = $"/api/product-lines?search={Uri.EscapeDataString($"  {keyword.ToLowerInvariant()}  ")}";
        var matches = await Read<ProductLineListModel>(http, url);
        Assert.Equal(2, matches.Total);
        Assert.Contains(matches.Items, item => item.Name == keyword);
        Assert.Contains(matches.Items, item => item.Description == $"支持 {keyword}");
        var nextPage = await Read<ProductLineListModel>(http, $"{url}&page=2");
        Assert.Equal(2, nextPage.Total);
        Assert.Empty(nextPage.Items);
    }

    [Fact]
    public async Task ValidationAndLiteralCombinedCustomerFilters()
    {
        var f = await Setup(); using var client = f.Client;
        var input = Input(f);
        var invalid = new[] { input with { Type = "other" }, input with { StartDate = default },
            input with { StartDate = Today.AddDays(1) }, input with { FaultHandling = null }, input with { FaultHandling = new("other", f.Product.Id) } };
        foreach (var value in invalid)
        {
            using var response = await Write(client, HttpMethod.Post, Root, value);
            await Code(response, HttpStatusCode.BadRequest, "validation_failed");
        }
        foreach (var value in new[] { input with { CustomerId = Guid.NewGuid() }, input with { CustomerId = f.Other.Id }, input with { FaultHandling = new("p1_data_loss", Guid.NewGuid()) } })
        {
            using var response = await Write(client, HttpMethod.Post, Root, value);
            await Code(response, HttpStatusCode.BadRequest, "reference_invalid");
        }
        var nonce = Guid.NewGuid().ToString("N")[..12];
        using var matching = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"客户{nonce}", $"ALPHA%_{nonce}"), Ct);
        using var decoy = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"ALPHAxx{nonce}", null), Ct);
        var customer = await Response<CustomerModel>(matching);
        var ticket = await Create(f, input with { CustomerId = customer.Id, ContactId = null });
        await Create(f, input with { CustomerId = (await Response<CustomerModel>(decoy)).Id, ContactId = null });
        Assert.Equal("1", ticket.Ticket.Version);
        Assert.Equal(customer.FullName, ticket.Ticket.CustomerFullName);
        Assert.NotEmpty(ticket.Ticket.CreatorName);
        var related = await Read<TicketListModel>(client, $"{Root}?customerId={customer.Id}&productLineId={f.Product.Id}&page=42");
        Assert.Equal(1, related.Total);
        Assert.Equal(1, related.Page);
        Assert.Equal(ticket.Ticket.Id, Assert.Single(related.Items).Id);
        var unrelated = await Read<TicketListModel>(client, $"{Root}?customerId={f.Other.Id}&q={ticket.Ticket.Number}");
        Assert.Equal(0, unrelated.Total);
        Assert.Empty(unrelated.Items);
        var result = await Read<TicketListModel>(client, $"{Root}?q={Uri.EscapeDataString($"alpha%_{nonce}")}&status=active&priority=P1&productLineId={f.Product.Id}&startFrom={input.StartDate:yyyy-MM-dd}&startTo={input.StartDate:yyyy-MM-dd}&page=42");
        Assert.Equal(1, result.Page);
        Assert.Equal(ticket.Ticket.Id, Assert.Single(result.Items).Id);
        foreach (var identifier in new[] { ticket.Ticket.Number, ticket.Ticket.DisplayNumber.ToLowerInvariant() })
            Assert.Equal(ticket.Ticket.Id, Assert.Single((await Read<TicketListModel>(client, $"{Root}?q={identifier}")).Items).Id);
        Assert.Equal(ticket.Ticket.Id, Assert.Single((await Read<TicketListModel>(client, $"{Root}?q={Uri.EscapeDataString(customer.FullName)}")).Items).Id);
        result = await Read<TicketListModel>(client, $"{Root}?q={Uri.EscapeDataString(customer.FullName)}&priority=P4&page=23");
        Assert.Empty(result.Items);
        Assert.Equal(1, result.Page);
        foreach (var query in new[] { "page=0", "page=1.2", "status=unknown", "priority=unknown", "startFrom=2026-12-11&startTo=2026-12-10", "productLineId=bad", $"customerId={Guid.Empty}" })
        {
            using var response = await client.GetAsync($"{Root}?{query}", Ct);
            await Code(response, HttpStatusCode.BadRequest, "validation_failed");
        }
    }

    [Fact]
    public async Task TicketContractOmitsRemovedFieldsAndRequiresExplicitType()
    {
        var f = await Setup(); using var client = f.Client;
        var input = Input(f);
        var missingType = new { input.CustomerId, input.ContactId, input.StartDate };
        using var invalid = await Write(client, HttpMethod.Post, Root, missingType);
        var typeErrors = (await Code(invalid, HttpStatusCode.BadRequest, "validation_failed")).GetProperty("fieldErrors");
        Assert.True(typeErrors.TryGetProperty("type", out _));
        Assert.False(typeErrors.TryGetProperty("faultHandling", out _));
        using var missingDetails = await Write(client, HttpMethod.Post, Root, input with { FaultHandling = null });
        var faultErrors = (await Code(missingDetails, HttpStatusCode.BadRequest, "validation_failed")).GetProperty("fieldErrors");
        Assert.True(faultErrors.TryGetProperty("faultHandling", out _));
        using var created = await Write(client, HttpMethod.Post, Root, new { input.CustomerId, input.ContactId, input.StartDate, input.FaultHandling, input.Type });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var receipt = await Response<TicketOperationReceipt>(created);
        var detail = await Read<TicketDetailsModel>(client, Url(receipt.TicketId));
        Assert.Equal("fault", detail.Ticket.Type);
        Assert.Equal((f.Product.Id, input.FaultHandling!.ProblemLevel), (detail.Ticket.FaultHandling.ProductLineId, detail.Ticket.FaultHandling.ProblemLevel));
        var ticket = (await Read<JsonElement>(client, Url(receipt.TicketId))).GetProperty("ticket");
        Assert.False(ticket.TryGetProperty("title", out _));
        Assert.False(ticket.TryGetProperty("description", out _));
        using var edited = await Write(client, HttpMethod.Put, Url(receipt.TicketId), input with { ContactId = null }, detail.Etag);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
    }

    [Fact]
    public async Task ScheduleUsesStartDateIntegerTravelAndAggregateConcurrency()
    {
        var f = await Setup(); using var client = f.Client;
        var ticket = await Create(f);
        var url = Url(ticket.Ticket.Id);
        var follow = url + "/follow-ups";
        var input = Follow(Today);
        foreach (var value in new[] { input with { FollowUpDate = ticket.Ticket.StartDate.AddDays(-1) }, input with { FollowUpDate = Today.AddDays(1) },
                     input with { Content = "   " }, input with { HandlingMethod = "on_site" }, input with { TravelHours = 2 },
                     input with { HandlingMethod = "on_site", TravelHours = 25 }, input with { TimeSlots = ["unknown"] }, input with { TimeSlots = [] } })
        {
            using var result = await Write(client, HttpMethod.Post, follow, value, ticket.Etag);
            await Code(result, HttpStatusCode.BadRequest, "validation_failed");
        }
        using var fraction = await Write(client, HttpMethod.Post, follow, new { input.Content, input.FollowUpDate, input.TimeSlots, handlingMethod = "on_site", travelHours = 1.5 }, ticket.Etag);
        await Code(fraction, HttpStatusCode.BadRequest, "validation_failed");
        var results = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => Write(client, HttpMethod.Post, follow, input, ticket.Etag)));
        using var success = Assert.Single(results, r => r.StatusCode == HttpStatusCode.OK);
        using var stale = Assert.Single(results, r => r.StatusCode == HttpStatusCode.PreconditionFailed);
        await Code(stale, HttpStatusCode.PreconditionFailed, "ticket_version_mismatch");
        var receipt = await Response<TicketOperationReceipt>(success);
        var snapshot = await Read<TicketDetailsModel>(client, url);
        Assert.Equal("2", snapshot.Ticket.Version);
        Assert.Equal(receipt.FollowUpId, snapshot.TodayFollowUpId);
        using var occupied = await Write(client, HttpMethod.Post, follow, input, snapshot.Etag);
        await Code(occupied, HttpStatusCode.Conflict, "follow_up_date_occupied");
        var original = Assert.Single((await Read<FollowUpListModel>(client, follow)).Items);
        Assert.Equal(new[] { "morning", "evening" }, original.TimeSlots);
        Assert.Equal("排查记录", original.Content);
        Assert.Null(original.TravelHours);
        Assert.Null(original.ModifiedByName);
        var (otherClient, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (otherClient)
        {
            await AddCsrf(otherClient);
            using var edited = await Write(otherClient, HttpMethod.Put, $"{follow}/{original.Id}", input with { HandlingMethod = "on_site", TravelHours = 24 }, snapshot.Etag);
            Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        }
        var updated = Assert.Single((await Read<FollowUpListModel>(client, follow)).Items);
        Assert.Equal((original.AuthorName, original.CreatedAt), (updated.AuthorName, updated.CreatedAt));
        Assert.NotEqual(original.AuthorName, updated.ModifiedByName);
        Assert.NotNull(updated.ModifiedAt);
        Assert.Equal(24, updated.TravelHours);
        snapshot = await Read<TicketDetailsModel>(client, url);
        using var removed = await Write(client, HttpMethod.Delete, $"{follow}/{original.Id}", etag: snapshot.Etag);
        Assert.Equal(HttpStatusCode.OK, removed.StatusCode);
        var replacement = await Add(client, await Read<TicketDetailsModel>(client, url), input);
        Assert.NotEqual(receipt.FollowUpId, replacement.FollowUpId);
    }

    [Fact]
    public async Task StartDateChangeAndEarlierFollowUpSerializeAndDateIndexSupportsMultiplePages()
    {
        var f = await Setup(); using var client = f.Client;
        var ticket = await Create(f);
        var url = Url(ticket.Ticket.Id);
        var follow = url + "/follow-ups";
        var earlier = Today.AddDays(-35);
        var writes = await Task.WhenAll(Write(client, HttpMethod.Put, url, Input(f) with { StartDate = earlier.AddDays(1) }, ticket.Etag),
            Write(client, HttpMethod.Post, follow, Follow(earlier), ticket.Etag));
        Assert.Single(writes, r => r.IsSuccessStatusCode);
        Assert.Single(writes, r => r.StatusCode == HttpStatusCode.PreconditionFailed);
        foreach (var response in writes) response.Dispose();
        ticket = await Read<TicketDetailsModel>(client, url);
        if (ticket.EarliestFollowUpDate is not null)
        {
            using var invalid = await Write(client, HttpMethod.Put, url, Input(f) with { StartDate = earlier.AddDays(1) }, ticket.Etag);
            await Code(invalid, HttpStatusCode.BadRequest, "validation_failed");
        }
        else
        {
            using var invalid = await Write(client, HttpMethod.Post, follow, Follow(earlier), ticket.Etag);
            await Code(invalid, HttpStatusCode.BadRequest, "validation_failed");
        }
        Guid? oldest = null;
        for (var i = 34; i >= 1; i--)
        {
            var receipt = await Add(client, await Read<TicketDetailsModel>(client, url), Follow(Today.AddDays(-i)));
            oldest ??= receipt.FollowUpId;
        }
        var first = await Read<FollowUpListModel>(client, follow);
        Assert.Equal(30, first.Items.Length);
        Assert.DoesNotContain(first.Items, f => f.Id == oldest);
        Assert.Equal(2, (await Read<FollowUpListModel>(client, follow + "?page=99")).Page);
        var dates = await Read<JsonElement>(client, follow + "/dates");
        Assert.Equal(first.Total, dates.GetProperty("items").GetArrayLength());
        Assert.Equal(first.TicketVersion, dates.GetProperty("ticketVersion").GetString());
        Assert.Equal(2, (await Read<JsonElement>(client, $"{follow}/{oldest}")).GetProperty("page").GetInt32());
        ticket = await Read<TicketDetailsModel>(client, url);
        using var moved = await Write(client, HttpMethod.Put, $"{follow}/{oldest}", Follow(Today), ticket.Etag);
        Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
        Assert.Equal(1, (await Read<JsonElement>(client, $"{follow}/{oldest}")).GetProperty("page").GetInt32());
        // Uniqueness is scoped to a single work order, not the calendar day globally.
        await Add(client, await Create(f), Follow(Today));
    }

    [Fact]
    public async Task CompleteReopenAndDeleteEnforceVersionAndPreserveImmutableHistoryUntilDeletion()
    {
        var f = await Setup(); using var client = f.Client;
        var ticket = await Create(f);
        var id = ticket.Ticket.Id;
        var url = Url(id);
        using var missingVersion = await Write(client, HttpMethod.Post, url + "/complete", new CompleteTicketInput("尚未跟进"));
        await Code(missingVersion, (HttpStatusCode)428, "ticket_version_required");
        using var noFollowUp = await Write(client, HttpMethod.Post, url + "/complete", new CompleteTicketInput("尚未跟进"), ticket.Etag);
        await Code(noFollowUp, HttpStatusCode.Conflict, "completion_requires_follow_up");
        var added = await Add(client, ticket, Follow(Today));
        var active = await Read<TicketDetailsModel>(client, url);
        using var blank = await Write(client, HttpMethod.Post, url + "/complete", new CompleteTicketInput("  "), active.Etag);
        await Code(blank, HttpStatusCode.BadRequest, "validation_failed");
        using var completed = await Write(client, HttpMethod.Post, url + "/complete", new CompleteTicketInput(" 原结论 "), active.Etag);
        Assert.Equal(HttpStatusCode.OK, completed.StatusCode);
        var done = await Read<TicketDetailsModel>(client, url);
        Assert.Equal("原结论", done.Ticket.CompletionDetails);
        Assert.NotNull(done.CompletedByName);
        using var frozen = await Write(client, HttpMethod.Delete, $"{url}/follow-ups/{added.FollowUpId}", etag: active.Etag);
        await Code(frozen, HttpStatusCode.Conflict, "ticket_state_changed");
        using var noReason = await Write(client, HttpMethod.Post, url + "/reopen", new ReopenTicketInput(" "), done.Etag);
        await Code(noReason, HttpStatusCode.BadRequest, "validation_failed");
        using var reopened = await Write(client, HttpMethod.Post, url + "/reopen", new ReopenTicketInput("  补查  "), done.Etag);
        Assert.Equal(HttpStatusCode.OK, reopened.StatusCode);
        var current = await Read<TicketDetailsModel>(client, url);
        Assert.Null(current.Ticket.CompletedAt);
        Assert.Null(current.Ticket.CompletionDetails);
        Assert.Equal(1, current.FollowUpCount);
        using var again = await Write(client, HttpMethod.Post, url + "/complete", new CompleteTicketInput("新结论"), current.Etag);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        var history = (await Read<JsonElement>(client, url + "/history")).GetProperty("items");
        Assert.Equal(new[] { "新结论", "补查", "原结论" }, history.EnumerateArray().Select(e => e.GetProperty("details").GetString()));
        using var stale = await Write(client, HttpMethod.Delete, url, etag: current.Etag, confirmation: ticket.Ticket.DisplayNumber);
        await Code(stale, HttpStatusCode.PreconditionFailed, "ticket_version_mismatch");
        current = await Read<TicketDetailsModel>(client, url);
        using var wrongNumber = await Write(client, HttpMethod.Delete, url, etag: current.Etag, confirmation: "ST-000000");
        await Code(wrongNumber, HttpStatusCode.BadRequest, "validation_failed");
        using var deleted = await Write(client, HttpMethod.Delete, url, etag: current.Etag, confirmation: $" {ticket.Ticket.DisplayNumber.ToLowerInvariant()} ");
        Assert.Equal(HttpStatusCode.OK, deleted.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.FaultHandlingTickets.AnyAsync(fault => fault.TicketId == id, Ct));
        Assert.False(await db.ServiceTicketLifecycleEvents.AnyAsync(e => e.TicketId == id, Ct));
        Assert.False(await db.ServiceTicketFollowUps.AnyAsync(e => e.TicketId == id, Ct));
        Assert.True(await db.ProductLines.AnyAsync(p => p.Id == f.Product.Id, Ct));
        Assert.True(await db.Customers.AnyAsync(c => c.Id == f.Customer.Id, Ct));
        Assert.True(await db.CustomerContacts.AnyAsync(c => c.Id == f.Contact.Id, Ct));
    }

    [Fact]
    public async Task CompleteAndDeletingTheLastFollowUpCannotBothSucceed()
    {
        var f = await Setup(); using var client = f.Client;
        var ticket = await Create(f);
        var url = Url(ticket.Ticket.Id);
        var added = await Add(client, ticket, Follow(Today));
        var snapshot = await Read<TicketDetailsModel>(client, url);
        var completions = await Task.WhenAll(
            Write(client, HttpMethod.Post, url + "/complete", new CompleteTicketInput("已结论"), snapshot.Etag),
            Write(client, HttpMethod.Delete, $"{url}/follow-ups/{added.FollowUpId}", etag: snapshot.Etag));
        using var complete = completions[0]; using var delete = completions[1];
        Assert.Single(completions, r => r.IsSuccessStatusCode);
        var latest = await Read<TicketDetailsModel>(client, url);
        if (complete.IsSuccessStatusCode)
        {
            await Code(delete, HttpStatusCode.Conflict, "ticket_state_changed");
            Assert.Equal(1, latest.FollowUpCount);
            Assert.NotNull(latest.Ticket.CompletedAt);
        }
        else
        {
            await Code(complete, HttpStatusCode.PreconditionFailed, "ticket_version_mismatch");
            Assert.Equal(0, latest.FollowUpCount);
            Assert.Null(latest.Ticket.CompletedAt);
        }
    }

    [Fact]
    public async Task ConcurrentOperationsReplayOnlyOnceAndRemainReadableAfterDeletion()
    {
        var f = await Setup(); using var client = f.Client;
        var operation = Guid.NewGuid();
        var input = Input(f);
        var simultaneous = await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => Write(client, HttpMethod.Post, Root, input, operation: operation)));
        var receipts = await Task.WhenAll(simultaneous.Select(Response<TicketOperationReceipt>));
        Assert.Single(simultaneous, r => r.StatusCode == HttpStatusCode.Created);
        Assert.Single(receipts, r => !r.Replayed);
        var receipt = receipts[0];
        Assert.All(receipts, r => Assert.Equal(receipt.TicketId, r.TicketId));
        foreach (var response in simultaneous) response.Dispose();
        using var different = await Write(client, HttpMethod.Post, Root, input with { StartDate = input.StartDate.AddDays(-1) }, operation: operation);
        await Code(different, HttpStatusCode.Conflict, "operation_key_reused");
        var (other, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (other)
        using (var missing = await other.GetAsync(Operations(operation), Ct))
            await Code(missing, HttpStatusCode.NotFound, "operation_not_found");
        var ticket = await Read<TicketDetailsModel>(client, Url(receipt.TicketId));
        var deleteOperation = Guid.NewGuid();
        using var deleted = await Write(client, HttpMethod.Delete, Url(receipt.TicketId), etag: ticket.Etag, operation: deleteOperation, confirmation: ticket.Ticket.DisplayNumber);
        Assert.Equal(HttpStatusCode.OK, deleted.StatusCode);
        using var deleteAgain = await Write(client, HttpMethod.Delete, Url(receipt.TicketId), etag: ticket.Etag, operation: deleteOperation, confirmation: ticket.Ticket.DisplayNumber);
        Assert.True((await Response<TicketOperationReceipt>(deleteAgain)).Replayed);
        using var replay = await Write(client, HttpMethod.Post, Root, input, operation: operation);
        Assert.True((await Response<TicketOperationReceipt>(replay)).Replayed);
        Assert.Equal(receipt.TicketId, (await Read<TicketOperationReceipt>(client, Operations(operation))).TicketId);
        using var stillGone = await client.GetAsync(Url(receipt.TicketId), Ct);
        Assert.Equal(HttpStatusCode.NotFound, stillGone.StatusCode);
        var created = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Create(f)));
        Assert.Equal(4, created.Select(x => x.Ticket.Number).Distinct().Count());
        Assert.All(created, x => Assert.True(long.Parse(x.Ticket.Number) > long.Parse(ticket.Ticket.Number)));
    }

    [Fact]
    public async Task ResolveAndLateWriteAreSerializedWithoutInventingASuccessReceipt()
    {
        var f = await Setup(); using var client = f.Client;
        var key = Guid.NewGuid();
        using var notFound = await client.GetAsync(Operations(key), Ct);
        await Code(notFound, HttpStatusCode.NotFound, "operation_not_found");
        using var resolved = await client.PostAsync(Operations(key) + "/resolve", null, Ct);
        var terminal = await Response<TicketOperationReceipt>(resolved);
        Assert.Equal("not_applied", terminal.Outcome);
        Assert.Null(terminal.TicketId);
        Assert.NotNull(terminal.FinalizedAt);
        using var late = await Write(client, HttpMethod.Post, Root, Input(f), operation: key);
        await Code(late, HttpStatusCode.Conflict, "operation_finalized");
        Assert.Equal(terminal, await Read<TicketOperationReceipt>(client, Operations(key)));
        var racing = Guid.NewGuid();
        var results = await Task.WhenAll(client.PostAsync(Operations(racing) + "/resolve", null, Ct), Write(client, HttpMethod.Post, Root, Input(f), operation: racing));
        using var resolve = results[0]; using var apply = results[1];
        var final = await Response<TicketOperationReceipt>(resolve);
        if (final.Outcome == "applied") Assert.Equal((await Response<TicketOperationReceipt>(apply)).TicketId, final.TicketId);
        else await Code(apply, HttpStatusCode.Conflict, "operation_finalized");
        Assert.Equal(final, await Read<TicketOperationReceipt>(client, Operations(racing)));
    }

    [Fact]
    public async Task RemovingAnActorPreservesBusinessSnapshotsAndOperationDeduplication()
    {
        var f = await Setup(); using var client = f.Client;
        var (actorClient, actor, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var editor = actorClient;
        await AddCsrf(editor);
        var created = await Create(f with { Client = editor });
        var added = await Add(editor, created, Follow(Today));
        var id = created.Ticket.Id;
        var url = Url(id);
        var current = await Read<TicketDetailsModel>(editor, url);
        using var complete = await Write(editor, HttpMethod.Post, url + "/complete", new CompleteTicketInput("原结论"), current.Etag);
        Assert.Equal(HttpStatusCode.OK, complete.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        var user = await users.FindByIdAsync(actor.Id.ToString());
        Assert.NotNull(user);
        user.RealName = "新署名";
        Assert.True((await users.UpdateAsync(user)).Succeeded);
        Assert.Equal(created.Ticket.CreatorName, (await Read<TicketDetailsModel>(client, url)).Ticket.CreatorName);
        Assert.True((await users.DeleteAsync(user)).Succeeded);
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var ticket = await db.ServiceTickets.AsNoTracking().SingleAsync(t => t.Id == id, Ct);
        Assert.Null(ticket.CreatorId);
        Assert.Null(ticket.ModifiedById);
        Assert.Equal(created.Ticket.CreatorName, ticket.CreatorName);
        var follow = await db.ServiceTicketFollowUps.AsNoTracking().SingleAsync(t => t.TicketId == id, Ct);
        Assert.Null(follow.AuthorId);
        Assert.Equal(created.Ticket.CreatorName, follow.AuthorName);
        var history = await db.ServiceTicketLifecycleEvents.AsNoTracking().SingleAsync(t => t.TicketId == id, Ct);
        Assert.Null(history.ActorId);
        Assert.Equal(created.Ticket.CreatorName, history.ActorName);
        Assert.True(await db.ServiceTicketOperations.AnyAsync(o => o.ActorId == actor.Id && o.OperationId == added.OperationId, Ct));
    }

    [Fact]
    public async Task StartupSqlCreatesTargetSchemaAndRebuildPreservesIndependentSequenceAndReceipts()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync(Ct);
        // Use an isolated schema and roll it back; the integration fixture's tables are never dropped.
        await db.Database.ExecuteSqlRawAsync("""
            CREATE SCHEMA ticket_rebuild_test;
            SET LOCAL search_path TO ticket_rebuild_test, pg_catalog;
            CREATE TABLE "Customers" ("Id" uuid PRIMARY KEY);
            CREATE TABLE "CustomerContacts" ("Id" uuid PRIMARY KEY, "CustomerId" uuid NOT NULL REFERENCES "Customers" ("Id"));
            CREATE TABLE "AspNetUsers" ("Id" uuid PRIMARY KEY);
            """, Ct);
        await ServiceTicketSchema.EnsureAsync(db);
        var customerId = Guid.NewGuid();
        var actorId = Guid.NewGuid();
        var operationId = Guid.NewGuid();
        var productId = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "Customers" VALUES ({customerId});
            INSERT INTO "AspNetUsers" VALUES ({actorId});
            INSERT INTO "ProductLines" ("Id", "Name", "Description") VALUES ({productId}, '保留产品线', '');
            INSERT INTO "ServiceTicketOperations" ("ActorId", "OperationId", "Outcome", "RecordedAt")
                VALUES ({actorId}, {operationId}, 'not_applied', now());
            """, Ct);
        var ticket = new ServiceTicket { CustomerId = customerId, CreatorId = actorId, CreatorName = "录入者", StartDate = Today,
            FaultHandling = new() { ProductLineId = productId, ProblemLevel = "p4_consultation" } };
        db.ServiceTickets.Add(ticket);
        await db.SaveChangesAsync(Ct);
        var before = ticket.Number;
        Assert.True(before > 0);
        await db.Database.ExecuteSqlRawAsync("""
            DROP TABLE "ServiceTicketLifecycleEvents";
            DROP TABLE "ServiceTicketFollowUps";
            DROP TABLE "FaultHandlingTickets";
            DROP TABLE "ServiceTickets";
            """, Ct);
        db.ChangeTracker.Clear();
        await ServiceTicketSchema.EnsureAsync(db);
        Assert.Empty(await db.ServiceTickets.ToListAsync(Ct));
        Assert.True(await db.ProductLines.AnyAsync(p => p.Id == productId, Ct));
        Assert.True(await db.ServiceTicketOperations.AnyAsync(o => o.OperationId == operationId, Ct));
        var after = new ServiceTicket { CustomerId = customerId, CreatorId = actorId, CreatorName = "录入者", StartDate = Today,
            FaultHandling = new() { ProductLineId = productId, ProblemLevel = "p4_consultation" } };
        db.ServiceTickets.Add(after);
        await db.SaveChangesAsync(Ct);
        Assert.True(after.Number > before);
        await tx.RollbackAsync(Ct);
    }

    [Fact]
    public async Task AuthenticationAndAntiforgeryStillGateTicketsAndOperations()
    {
        using var anonymous = factory.CreateClient();
        foreach (var url in new[] { Root, "/api/product-lines", Root + "/options/customers", Operations(Guid.NewGuid()) })
        {
            using var response = await anonymous.GetAsync(url, Ct);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        var f = await Setup(); using var client = f.Client;
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        using var ticket = await Write(client, HttpMethod.Post, Root, Input(f));
        await Code(ticket, HttpStatusCode.BadRequest, "antiforgery_failed");
        using var resolve = await client.PostAsync(Operations(Guid.NewGuid()) + "/resolve", null, Ct);
        await Code(resolve, HttpStatusCode.BadRequest, "antiforgery_failed");
        var (otherClient, actor, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var disabledClient = otherClient;
        await AddCsrf(disabledClient);
        await using var scope = factory.Services.CreateAsyncScope();
        var users = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        var user = await users.FindByIdAsync(actor.Id.ToString());
        Assert.NotNull(user);
        user.IsDisabled = true;
        Assert.True((await users.UpdateAsync(user)).Succeeded);
        using var disabled = await Write(disabledClient, HttpMethod.Post, Root, Input(f));
        await Code(disabled, HttpStatusCode.Forbidden, "forbidden");
    }
}
