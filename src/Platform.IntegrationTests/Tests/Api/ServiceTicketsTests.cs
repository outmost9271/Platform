using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Models.Request.Customers;
using Platform.Web.Models.Request.ServiceTickets;
using Platform.Web.Utils;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class ServiceTicketsTests(WebApplicationTestFactory factory)
{
    private sealed record Fixture(HttpClient Client, CustomerModel Customer, CustomerModel Other, CustomerContactModel Contact, ProductLineModel Product);
    private async Task<Fixture> Setup()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var list = (await client.GetFromJsonAsync<TicketListModel>("/api/service-tickets", IntegrationTestClient.JsonOptions, token))!;
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", list.RequestToken);
        var prefix = Guid.NewGuid().ToString("N");
        using var customerResponse = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"工单客户{prefix}", $"简称{prefix}"), token);
        var customer = (await customerResponse.Content.ReadFromJsonAsync<CustomerModel>(token))!;
        using var otherResponse = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"另一客户{prefix}", null), token);
        var other = (await otherResponse.Content.ReadFromJsonAsync<CustomerModel>(token))!;
        using var contactResponse = await client.PostAsJsonAsync($"/api/customers/{customer.Id}/contacts", new CustomerContactInput("客户联系人", ["13800138000"], "黎工"), token);
        var contact = (await contactResponse.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
        using var productResponse = await client.PostAsJsonAsync("/api/product-lines", new ProductLineInput($"产品线{prefix}", "产品描述"), token);
        var product = (await productResponse.Content.ReadFromJsonAsync<ProductLineModel>(token))!;
        return new(client, customer, other, contact, product);
    }
    private static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(8));
    private static CreateServiceTicketInput Input(Fixture f) => new(f.Customer.Id, f.Contact.Id, "fault", Today, new("p1_data_loss", f.Product.Id));

    [Fact]
    public async Task ExistingCustomerAndContactSelectionsAreScopedAndDoNotExposeExtraCustomerInformation()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        var choices = (await client.GetFromJsonAsync<ChoiceModel[]>($"/api/service-tickets/options/customers?selectedId={f.Customer.Id}", token))!;
        Assert.Contains(choices, c => c.Id == f.Customer.Id && c.Name == f.Customer.ShortName);
        var contacts = (await client.GetFromJsonAsync<ContactChoiceModel[]>($"/api/service-tickets/options/contacts?customerId={f.Customer.Id}", token))!;
        Assert.Equal(f.Contact.Id, Assert.Single(contacts).Id);
        Assert.Empty((await client.GetFromJsonAsync<ContactChoiceModel[]>($"/api/service-tickets/options/contacts?customerId={f.Other.Id}&selectedId={f.Contact.Id}", token))!);
        var levels = (await client.GetFromJsonAsync<ProblemLevelOption[]>("/api/service-tickets/options/problem-levels", token))!;
        Assert.Equal(9, levels.Length);
        Assert.Contains(levels, level => level.Label == "P1-产品关键功能不可用，但无业务影响");
        Assert.Null(typeof(ChoiceModel).GetProperty("RegistrationStatus"));
    }

    [Fact]
    public async Task TicketsPersistFaultSubmoduleAndAllowOptionalContactsAndFollowUps()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        var input = Input(f);
        using var response = await client.PostAsJsonAsync("/api/service-tickets", input, token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var ticket = (await response.Content.ReadJsonAsync<ServiceTicketModel>())!;
        Assert.Equal(f.Customer.ShortName, ticket.CustomerName);
        Assert.Equal(f.Contact.Id, ticket.Contact!.Id);
        Assert.Equal("p1_data_loss", ticket.FaultHandling.ProblemLevel);
        Assert.Equal(f.Product.Id, ticket.FaultHandling.ProductLineId);
        Assert.Equal(input.StartDate, ticket.StartDate);
        var persisted = (await client.GetFromJsonAsync<TicketDetailsModel>($"/api/service-tickets/{ticket.Id}", IntegrationTestClient.JsonOptions, token))!;
        Assert.Equal(f.Product.Name, persisted.Ticket.FaultHandling.ProductLineName);
        using var noContact = await client.PostAsJsonAsync("/api/service-tickets", Input(f) with { ContactId = null }, token);
        Assert.Equal(HttpStatusCode.Created, noContact.StatusCode);
        Assert.Null((await noContact.Content.ReadJsonAsync<ServiceTicketModel>())!.Contact);
        using var followUp = await client.PostAsJsonAsync($"/api/service-tickets/{ticket.Id}/follow-ups", new CreateFollowUpInput("  已完成远程排查，继续跟进。  ", input.StartDate, ["evening", "morning"], "remote"), token);
        Assert.Equal(HttpStatusCode.Created, followUp.StatusCode);
        var record = (await followUp.Content.ReadJsonAsync<FollowUpModel>())!;
        Assert.Equal("已完成远程排查，继续跟进。", record.Content);
        Assert.NotEmpty(record.AuthorName);
        Assert.Equal(input.StartDate, record.FollowUpDate);
        Assert.Equal(new[] { "morning", "evening" }, record.TimeSlots);
        Assert.Equal("remote", record.HandlingMethod);
        Assert.Null(record.TravelHours);
        Assert.Null(typeof(ServiceTicketModel).GetProperty("HandlingMethod"));
        var history = (await client.GetFromJsonAsync<FollowUpListModel>($"/api/service-tickets/{ticket.Id}/follow-ups", IntegrationTestClient.JsonOptions, token))!;
        Assert.Equal(record.Id, Assert.Single(history.Items).Id);
        using var blank = await client.PostAsJsonAsync($"/api/service-tickets/{ticket.Id}/follow-ups", new CreateFollowUpInput("   ", input.StartDate, ["morning"], "remote"), token);
        Assert.Equal(HttpStatusCode.BadRequest, blank.StatusCode);
    }

    [Fact]
    public async Task FollowUpScheduleValidatesSlotsMethodAndIntegerTravelHours()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        using var created = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        var ticket = (await created.Content.ReadJsonAsync<ServiceTicketModel>())!;
        var url = $"/api/service-tickets/{ticket.Id}/follow-ups";
        var valid = new CreateFollowUpInput("现场排查", Today, ["morning", "afternoon"], "on_site", 2);
        foreach (var invalid in new[] {
            valid with { FollowUpDate = default }, valid with { FollowUpDate = valid.FollowUpDate.AddDays(1) },
            valid with { TimeSlots = [] },
            valid with { TimeSlots = ["morning", "morning"] }, valid with { TimeSlots = ["invalid"] },
            valid with { HandlingMethod = "" }, valid with { HandlingMethod = "other" },
            valid with { TravelHours = null }, valid with { TravelHours = 0 }, valid with { TravelHours = 25 },
            valid with { HandlingMethod = "remote", TravelHours = 2 } })
        {
            using var response = await client.PostAsJsonAsync(url, invalid, token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        using var fractional = await client.PostAsJsonAsync(url, new { content = "非整数", followUpDate = valid.FollowUpDate, timeSlots = new[] { "morning" }, handlingMethod = "on_site", travelHours = 1.5 }, token);
        Assert.Equal(HttpStatusCode.BadRequest, fractional.StatusCode);
        foreach (var hours in new[] { 1, 2, 24 })
        {
            using var response = await client.PostAsJsonAsync(url, valid with { TravelHours = hours, FollowUpDate = valid.FollowUpDate.AddDays(-hours) }, token);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            Assert.Equal(hours, (await response.Content.ReadJsonAsync<FollowUpModel>())!.TravelHours);
        }
        var remoteDay = valid.FollowUpDate.AddDays(-100);
        foreach (var slots in new string[][] { ["morning"], ["afternoon"], ["evening"], ["morning", "afternoon", "evening"] })
        {
            using var response = await client.PostAsJsonAsync(url, valid with { TimeSlots = slots, HandlingMethod = "remote", TravelHours = null, FollowUpDate = remoteDay = remoteDay.AddDays(-1) }, token);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        }
    }

    [Fact]
    public async Task FollowUpsAreUniquePerTicketAndDayAndCalendarIncludesAllPages()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        using var created = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        var ticket = (await created.Content.ReadJsonAsync<ServiceTicketModel>())!;
        var url = $"/api/service-tickets/{ticket.Id}/follow-ups";
        var day = Today.AddDays(-31);
        var input = new CreateFollowUpInput("同日并发测试", day, ["morning"], "remote");
        var responses = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => client.PostAsJsonAsync(url, input, token)));
        Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Created);
        Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Conflict);
        foreach (var response in responses) response.Dispose();
        using var another = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        var other = (await another.Content.ReadJsonAsync<ServiceTicketModel>())!;
        using var sameDayOtherTicket = await client.PostAsJsonAsync($"/api/service-tickets/{other.Id}/follow-ups", input, token);
        Assert.Equal(HttpStatusCode.Created, sameDayOtherTicket.StatusCode);
        for (var i = 1; i <= 31; i++)
        {
            using var response = await client.PostAsJsonAsync(url, input with { FollowUpDate = day.AddDays(i) }, token);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        }
        var firstPage = (await client.GetFromJsonAsync<FollowUpListModel>(url, IntegrationTestClient.JsonOptions, token))!;
        Assert.Equal(32, firstPage.Total);
        Assert.Equal(30, firstPage.Items.Length);
        Assert.DoesNotContain(firstPage.Items, item => item.FollowUpDate == day);
        var dates = (await client.GetFromJsonAsync<DateOnly[]>(url + "/dates", token))!;
        Assert.Equal(32, dates.Length);
        Assert.Contains(day, dates);
        Assert.Equal(dates.Length, dates.Distinct().Count());
    }

    [Fact]
    public async Task TicketLifecycleValidatesCompletionAndProtectsFollowUpHistory()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        using var created = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        var ticket = (await created.Content.ReadJsonAsync<ServiceTicketModel>())!;
        var url = $"/api/service-tickets/{ticket.Id}";
        var followUp = new CreateFollowUpInput("原跟进", Today, ["morning"], "remote");
        var updated = Input(f) with { CustomerId = f.Other.Id, ContactId = null, FaultHandling = new("p4_consultation", f.Product.Id) };
        using var invalidContact = await client.PutAsJsonAsync(url, updated with { ContactId = f.Contact.Id }, token);
        Assert.Equal(HttpStatusCode.BadRequest, invalidContact.StatusCode);
        using var edited = await client.PutAsJsonAsync(url, updated, token);
        Assert.Equal(HttpStatusCode.NoContent, edited.StatusCode);
        using var added = await client.PostAsJsonAsync(url + "/follow-ups", followUp, token);
        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        var record = (await added.Content.ReadJsonAsync<FollowUpModel>())!;
        await AssertRouteRemoved(client, HttpMethod.Post, url + "/withdraw", token);
        await AssertRouteRemoved(client, HttpMethod.Post, url + "/restore", token);
        foreach (var invalid in new[] { "   ", new string('字', 4001) })
        {
            using var rejected = await client.PostAsJsonAsync(url + "/complete", new CompleteTicketInput(invalid), token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        var completions = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ =>
            client.PostAsJsonAsync(url + "/complete", new CompleteTicketInput("  已解决  "), token)));
        Assert.Single(completions, r => r.StatusCode == HttpStatusCode.NoContent);
        Assert.Single(completions, r => r.StatusCode == HttpStatusCode.Conflict);
        foreach (var response in completions) response.Dispose();
        var completed = (await client.GetFromJsonAsync<TicketDetailsModel>(url, IntegrationTestClient.JsonOptions, token))!.Ticket;
        Assert.NotNull(completed.CompletedAt);
        Assert.Equal("已解决", completed.CompletionDetails);
        Assert.Equal(f.Other.Id, completed.CustomerId);
        Assert.Null(completed.Contact);
        Assert.Equal("p4_consultation", completed.FaultHandling.ProblemLevel);
        using var late = await client.PostAsJsonAsync(url + "/follow-ups", followUp with { FollowUpDate = Today.AddDays(-1) }, token);
        Assert.Equal(HttpStatusCode.Conflict, late.StatusCode);
        using var deleteAfterCompletion = await client.DeleteAsync($"{url}/follow-ups/{record.Id}", token);
        Assert.Equal(HttpStatusCode.Conflict, deleteAfterCompletion.StatusCode);
        using var reopened = await client.PostAsync(url + "/reopen", null, token);
        Assert.Equal(HttpStatusCode.NoContent, reopened.StatusCode);
        Assert.Null((await client.GetFromJsonAsync<TicketDetailsModel>(url, IntegrationTestClient.JsonOptions, token))!.Ticket.CompletionDetails);
        Assert.Single((await client.GetFromJsonAsync<FollowUpListModel>(url + "/follow-ups", IntegrationTestClient.JsonOptions, token))!.Items);
        using var deleted = await client.DeleteAsync(url, token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        using var missing = await client.GetAsync(url + "/follow-ups", token);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        var product = $"/api/product-lines/{f.Product.Id}";
        using var removedProduct = await client.DeleteAsync(product, token);
        Assert.Equal(HttpStatusCode.NoContent, removedProduct.StatusCode);
    }

    [Fact]
    public async Task FollowUpChangesKeepAtMostOneRecordPerTicketAndDate()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        using var created = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        var ticket = (await created.Content.ReadJsonAsync<ServiceTicketModel>())!;
        var url = $"/api/service-tickets/{ticket.Id}/follow-ups";
        var input = new CreateFollowUpInput("原跟进", Today, ["morning"], "remote");
        using var added = await client.PostAsJsonAsync(url, input, token);
        var record = (await added.Content.ReadJsonAsync<FollowUpModel>())!;
        var row = $"{url}/{record.Id}";
        using var another = await client.PostAsJsonAsync(url, input with { FollowUpDate = input.FollowUpDate.AddDays(-1) }, token);
        Assert.Equal(HttpStatusCode.Created, another.StatusCode);
        using var conflict = await client.PutAsJsonAsync(row, input with { FollowUpDate = input.FollowUpDate.AddDays(-1) }, token);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        using var edited = await client.PutAsJsonAsync(row, input with { Content = "  已补正  " }, token);
        Assert.Equal(HttpStatusCode.NoContent, edited.StatusCode);
        await AssertRouteRemoved(client, HttpMethod.Post, row + "/withdraw", token);
        await AssertRouteRemoved(client, HttpMethod.Post, row + "/restore", token);
        var history = (await client.GetFromJsonAsync<FollowUpListModel>(url, IntegrationTestClient.JsonOptions, token))!;
        var saved = Assert.Single(history.Items, item => item.Id == record.Id);
        Assert.Equal("已补正", saved.Content);
        Assert.Equal(record.AuthorName, saved.AuthorName);
        Assert.Equal(record.CreatedAt.ToUnixTimeMilliseconds(), saved.CreatedAt.ToUnixTimeMilliseconds());
        using var duplicate = await client.PostAsJsonAsync(url, input, token);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Contains(input.FollowUpDate, (await client.GetFromJsonAsync<DateOnly[]>(url + "/dates", token))!);
        using var deleted = await client.DeleteAsync(row, token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        using var alreadyDeleted = await client.DeleteAsync(row, token);
        Assert.Equal(HttpStatusCode.NotFound, alreadyDeleted.StatusCode);
        Assert.Equal(new[] { input.FollowUpDate.AddDays(-1) }, await client.GetFromJsonAsync<DateOnly[]>(url + "/dates", token));
        using var replaced = await client.PostAsJsonAsync(url, input with { Content = "同日重新提交" }, token);
        Assert.Equal(HttpStatusCode.Created, replaced.StatusCode);
        var replacement = (await replaced.Content.ReadJsonAsync<FollowUpModel>())!;
        Assert.NotEqual(record.Id, replacement.Id);
        using var duplicateAgain = await client.PostAsJsonAsync(url, input, token);
        Assert.Equal(HttpStatusCode.Conflict, duplicateAgain.StatusCode);
    }

    private static async Task AssertRouteRemoved(HttpClient client, HttpMethod method, string url, CancellationToken token)
    {
        using var request = new HttpRequestMessage(method, url);
        using var response = await client.SendAsync(request, token);
        Assert.Contains(response.StatusCode, new[] { HttpStatusCode.NotFound, HttpStatusCode.MethodNotAllowed });
    }

    [Fact]
    public async Task InvalidRequiredFieldsAndCrossCustomerContactsAreRejected()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        var valid = Input(f);
        foreach (var invalid in new[] {
            valid with { CustomerId = Guid.Empty }, valid with { CustomerId = Guid.NewGuid() },
            valid with { CustomerId = f.Other.Id }, valid with { ContactId = Guid.NewGuid() },
            valid with { Type = "unknown" }, valid with { FaultHandling = null },
            valid with { FaultHandling = new("unknown", f.Product.Id) },
            valid with { FaultHandling = new("p4_consultation", Guid.Empty) },
            valid with { FaultHandling = new("p4_consultation", Guid.NewGuid()) },
            valid with { StartDate = default }, valid with { StartDate = valid.StartDate.AddDays(1) } })
        {
            using var response = await client.PostAsJsonAsync("/api/service-tickets", invalid, token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        foreach (var level in FaultHandlingCatalog.Levels)
        {
            using var response = await client.PostAsJsonAsync("/api/service-tickets", valid with { FaultHandling = new(level.Value, f.Product.Id) }, token);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        }
    }

    [Fact]
    public async Task ProductLineCatalogIsIndependentAndReferencedRecordsAreProtected()
    {
        var token = TestContext.Current.CancellationToken;
        var f = await Setup(); using var client = f.Client;
        using var duplicate = await client.PostAsJsonAsync("/api/product-lines", new ProductLineInput(f.Product.Name), token);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        using var edited = await client.PutAsJsonAsync($"/api/product-lines/{f.Product.Id}", new ProductLineInput(f.Product.Name, "新描述"), token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        using var created = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        using var productDelete = await client.DeleteAsync($"/api/product-lines/{f.Product.Id}", token);
        using var customerDelete = await client.DeleteAsync($"/api/customers/{f.Customer.Id}", token);
        using var contactDelete = await client.DeleteAsync($"/api/customers/{f.Customer.Id}/contacts/{f.Contact.Id}", token);
        Assert.Equal(HttpStatusCode.Conflict, productDelete.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, customerDelete.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, contactDelete.StatusCode);
        using var unused = await client.PostAsJsonAsync("/api/product-lines", new ProductLineInput(Guid.NewGuid().ToString("N")), token);
        var line = (await unused.Content.ReadFromJsonAsync<ProductLineModel>(token))!;
        using var removed = await client.DeleteAsync($"/api/product-lines/{line.Id}", token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
    }

    [Fact]
    public async Task TicketAndCatalogEndpointsRequireLoginAndMutationsRequireCsrf()
    {
        var token = TestContext.Current.CancellationToken;
        using var anonymous = factory.CreateClient();
        foreach (var url in new[] { "/api/service-tickets", "/api/product-lines", "/api/service-tickets/options/customers" })
        {
            using var response = await anonymous.GetAsync(url, token);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        var f = await Setup(); using var client = f.Client;
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        using var ticket = await client.PostAsJsonAsync("/api/service-tickets", Input(f), token);
        using var product = await client.PostAsJsonAsync("/api/product-lines", new ProductLineInput("CSRF"), token);
        Assert.Equal(HttpStatusCode.BadRequest, ticket.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, product.StatusCode);
    }
}
