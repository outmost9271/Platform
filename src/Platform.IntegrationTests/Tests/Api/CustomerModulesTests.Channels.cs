using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class CustomerModulesTests
{
    private const string ChannelOptionsUrl = "/api/channels/options";

    private async Task<(HttpClient Client, Customer Customer, ChannelOptionModel[] Channels)> SetupChannels(int count)
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var customer = new Customer { FullName = $"关联{Guid.NewGuid():N}", ShortName = "原简称" };
        var channels = Enumerable.Range(0, count).Select(i => new Channel
        {
            FullName = $"{customer.FullName}-{i:D3}", ChannelType = "Core", MainVendors = "厂商"
        }).ToArray();
        db.Customers.Add(customer);
        db.Channels.AddRange(channels);
        await db.SaveChangesAsync(Token);
        var details = await Read<CustomerDetailsModel>(client, $"/api/customers/{customer.Id}");
        Assert.Empty(details.Channels!);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", details.RequestToken);
        return (client, customer, channels.Select(c => new ChannelOptionModel(c.Id, c.FullName)).ToArray());
    }

    private static ChannelOptionModel[] ChannelOptions(JsonElement json)
    {
        foreach (var option in json.EnumerateArray())
            Assert.Equal(["fullName", "id"], option.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        return json.Deserialize<ChannelOptionModel[]>(JsonSerializerOptions.Web)!;
    }

    private static Task<HttpResponseMessage> PutChannels(HttpClient client, string url, params Guid[] channelIds) =>
        client.PutAsJsonAsync(url + "/channels", new { channelIds }, Token);

    private static async Task<ChannelOptionModel[]> SaveChannels(HttpClient client, string url, params Guid[] channelIds)
    {
        using var response = await PutChannels(client, url, channelIds);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return ChannelOptions(await response.Content.ReadFromJsonAsync<JsonElement>(Token));
    }

    private static async Task AssertChannelConflict(HttpResponseMessage response, params ChannelOptionModel[] expected)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var error = (await response.Content.ReadFromJsonAsync<RequestResponse<JsonElement>>(Token))!;
        Assert.Equal((int)HttpStatusCode.Conflict, error.Status);
        Assert.False(string.IsNullOrWhiteSpace(error.Title));
        Assert.Equal(expected.OrderBy(c => c.Id), ChannelOptions(error.Data).OrderBy(c => c.Id));
    }

    [Fact]
    public async Task CustomerChannelOptionsAreCompleteAndReplacementsAreCustomerScoped()
    {
        var (session, customer, channels) = await SetupChannels(101);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var options = ChannelOptions(await Read<JsonElement>(client, ChannelOptionsUrl));
        Assert.Equal(channels, options.Where(c => c.FullName.StartsWith(customer.FullName, StringComparison.Ordinal)));
        var first = channels[0];
        var last = channels[^1];
        var saved = await SaveChannels(client, url, last.Id, first.Id);
        Assert.Equal([first, last], saved);
        Assert.Equal(saved, ChannelOptions((await Read<JsonElement>(client, url)).GetProperty("channels")));

        var other = NewCustomer();
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        db.Customers.Add(other);
        await db.SaveChangesAsync(Token);
        var otherUrl = $"/api/customers/{other.Id}";
        Assert.Equal([first], await SaveChannels(client, otherUrl, first.Id));
        Assert.Equal([first, channels[1]], await SaveChannels(client, url, first.Id, channels[1].Id));
        var renamed = first with { FullName = first.FullName + "更名" };
        using var edit = await client.PutAsJsonAsync($"/api/channels/{first.Id}", new ChannelInput(renamed.FullName, "Core"), Token);
        edit.EnsureSuccessStatusCode();
        var details = await Read<CustomerDetailsModel>(client, url);
        Assert.NotNull(details.Channels);
        Assert.Equal([renamed, channels[1]], details.Channels);
        Assert.Equal("原简称", details.Customer.ShortName);
        using var clear = await PutChannels(client, url);
        await AssertChannelConflict(clear, renamed);
        Assert.Equal(details.Channels, (await Read<CustomerDetailsModel>(client, url)).Channels);
        var otherLinks = (await Read<CustomerDetailsModel>(client, otherUrl)).Channels;
        Assert.NotNull(otherLinks);
        Assert.Equal(renamed, Assert.Single(otherLinks));

        using var deleted = await client.DeleteAsync(otherUrl, Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Empty(await SaveChannels(client, url));
        Assert.Empty((await Read<CustomerDetailsModel>(client, url)).Channels!);
    }

    private static ChannelContact Person(ChannelOptionModel channel, string name) =>
        new() { ChannelId = channel.Id, Name = name, Phones = ["13800138000"], Position = "经理" };

    private static CustomerContact Person(Customer customer, string name) =>
        new() { CustomerId = customer.Id, Name = name, Phones = ["13800138000"] };

    private static CustomerFollowUpChannelSnapshot Snapshot(ChannelOptionModel channel, params ChannelContact[] contacts) =>
        new(channel.Id, channel.FullName, [.. contacts.Select(c => new CustomerFollowUpContactSnapshot(c.Id, c.Name))]);

    private static void AssertSnapshots(CustomerFollowUpChannelSnapshot[] expected, CustomerFollowUpChannelSnapshot[]? actual)
    {
        Assert.NotNull(actual);
        Assert.Equal(expected.Length, actual.Length);
        for (var i = 0; i < expected.Length; i++)
        {
            Assert.Equal(expected[i].Id, actual[i].Id);
            Assert.Equal(expected[i].FullName, actual[i].FullName);
            Assert.Equal(expected[i].Contacts, actual[i].Contacts);
        }
    }

    [Fact]
    public async Task ReplacementReportsOnlyReferencedRemovalsAcrossModulesAndNeverPartiallyApplies()
    {
        var (session, customer, channels) = await SetupChannels(9);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var (active, closed, source) = (channels[0], channels[1], channels[2]);
        var (contact, history, sameId) = (channels[3], channels[4], channels[5]);
        var (kept, free, added) = (channels[6], channels[7], channels[8]);
        var original = await SaveChannels(client, url, channels[..^1].Select(c => c.Id).ToArray());

        var (salesSession, owner, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var sales = salesSession;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var other = NewCustomer();
        db.AddRange(other, new CustomerChannel { CustomerId = other.Id, ChannelId = added.Id });
        // Historical snapshots on another customer count even without a live link there.
        var completed = new SalesProject
        {
            CustomerId = other.Id, Name = "已完结项目", OwnerId = owner.Id, ContactIds = [Guid.NewGuid()], ContactNames = ["张工"],
            ChannelIds = [kept.Id, closed.Id], ChannelNames = [kept.FullName, "项目渠道旧称"],
            ProjectStatus = "committed", ProjectType = "initialContact", OpportunityAmount = 100, EstimatedGrossProfit = 20,
            ExpectedSigningDate = BeijingToday, Stage = 7, Result = "won", CompletedDate = BeijingToday
        };
        var content = new ProjectContent();
        content.FollowUps.Add(new(Guid.NewGuid(), BeijingToday, "项目跟进", "", owner.Id, owner.UserName, DateTimeOffset.UtcNow,
            [], [new(history.Id, history.FullName, [new(Guid.NewGuid(), "渠道经理")])]));
        completed.Write(content);
        db.SalesProjects.Add(completed);
        db.CustomerFollowUps.Add(new()
        {
            CustomerId = other.Id, FollowUpType = CustomerFollowUp.OpportunitySource,
            ChannelIds = [source.Id, source.Id], ChannelNames = ["商机渠道旧称", "商机渠道旧称"],
            ChannelContactIds = [free.Id, Guid.NewGuid()], ChannelContactNames = ["渠道经理", "渠道助理"],
            Date = BeijingToday, Content = "商机来源", AuthorId = owner.Id, AuthorName = owner.UserName
        });
        // A contact with the same ID as a channel is not a channel reference.
        db.CustomerContacts.Add(new() { CustomerId = customer.Id, Id = free.Id, Name = "李工", Phones = ["13800138000"] });
        db.CustomerFollowUps.Add(new()
        {
            CustomerId = customer.Id, FollowUpType = CustomerFollowUp.KeyContactBreakthrough, BreakthroughAchieved = true,
            ContactIds = [free.Id], ContactNames = ["李工"],
            Date = BeijingToday, Content = "关键人突破", AuthorId = owner.Id, AuthorName = owner.UserName
        });
        db.ChannelContacts.Add(Person(contact, "渠道联系人"));
        // Even an exact ID match in a weekly breakthrough is not a reference to a channel.
        db.CustomerContacts.Add(new() { CustomerId = customer.Id, Id = sameId.Id, Name = "负责人", Phones = ["13800138000"] });
        foreach (var kind in new[] { "year", "quarter", "month" })
            db.MarketingPlans.Add(new() { UserId = owner.Id, Kind = kind, Start = new(2024, 1, 1), Version = 1,
                PerformanceGoal = 0, GrossProfitGoal = 1, OpportunityAmount = 0 });
        await db.SaveChangesAsync(Token);

        sales.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await Read<CustomerDetailsModel>(sales, url)).RequestToken);
        using var project = await sales.PostAsJsonAsync("/api/sales-projects", new SalesProjectInput(
            "在跟项目", customer.Id, [free.Id], owner.Id, 100, 20, "committed", "initialContact", BeijingToday, [active.Id]), Token);
        project.EnsureSuccessStatusCode();
        using var week = await sales.PostAsJsonAsync("/api/marketing-plans",
            new MarketingPlanInput("week", "2024-01-01", PerformanceGoal: 0, GrossProfitGoal: 1, OpportunityItems: [], Projects: [],
                Breakthroughs: [new(customer.Id, [sameId.Id], "拜访负责人")]), Token);
        week.EnsureSuccessStatusCode();
        var plan = (await week.Content.ReadFromJsonAsync<MarketingPlanModel>(Token))!;
        Assert.Equal(sameId.Id, Assert.Single(Assert.Single(plan.Breakthroughs).Contacts).Id);

        using var rejected = await PutChannels(client, url, kept.Id, added.Id);
        await AssertChannelConflict(rejected, active, closed, source, contact, history);
        Assert.Equal(original, (await Read<CustomerDetailsModel>(client, url)).Channels);

        var replacement = channels.Where(c => c != free && c != sameId).ToArray();
        Assert.Equal(replacement, await SaveChannels(client, url, replacement.Select(c => c.Id).ToArray()));
        Assert.Equal(replacement, (await Read<CustomerDetailsModel>(client, url)).Channels);
    }

    [Fact]
    public async Task FollowUpOptionsIncludeAllLinkedChannelsAndOnlyTheirOwnContactsWithoutPaging()
    {
        var (session, customer, channels) = await SetupChannels(32);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var linked = channels[..^1];
        await SaveChannels(client, url, linked.Select(c => c.Id).ToArray());
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var people = channels.SelectMany((channel, i) => Enumerable.Range(0, i == 0 ? 31 : 1)
            .Select(j => Person(channel, $"渠道{i}联系人{j}"))).ToArray();
        db.ChannelContacts.AddRange(people);
        await db.SaveChangesAsync(Token);

        var json = await Read<JsonElement>(client, url + "/follow-up-contacts");
        var options = json.Deserialize<CustomerFollowUpOptionsModel>(JsonSerializerOptions.Web)!;
        Assert.Equal(customer.Id, options.CustomerId);
        Assert.Empty(options.Contacts);
        Assert.NotNull(options.Channels);
        Assert.Equal(linked, options.Channels.Select(c => new ChannelOptionModel(c.Id, c.FullName)).OrderBy(c => c.FullName));
        foreach (var channel in options.Channels)
            Assert.Equal(people.Where(p => p.ChannelId == channel.Id).OrderBy(p => p.Id)
                .Select(p => new CustomerFollowUpContactModel(p.Id, p.Name, p.Position)), channel.Contacts.OrderBy(c => c.Id));
        var first = json.GetProperty("channels")[0];
        Assert.Equal(["contacts", "fullName", "id"], first.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        Assert.Equal(["id", "name", "position"],
            first.GetProperty("contacts")[0].EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task MixedSourcesRequireDistinctCurrentContactsPerLinkedChannelAndKeepSelectionOrder()
    {
        var (session, customer, channels) = await SetupChannels(3);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var history = url + "/follow-ups";
        var (first, second, unlinked) = (channels[0], channels[1], channels[2]);
        await SaveChannels(client, url, first.Id, second.Id);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var other = NewCustomer();
        var buyer = Person(customer, "采购");
        var manager = Person(customer, "负责人");
        var primary = Person(first, "甲");
        var alternate = Person(first, "甲备选");
        var partner = Person(second, "乙");
        var foreign = Person(unlinked, "丙");
        db.AddRange(buyer, manager, primary, alternate, partner, foreign, other,
            new CustomerChannel { CustomerId = other.Id, ChannelId = unlinked.Id });
        await db.SaveChangesAsync(Token);
        var firstSource = new CustomerFollowUpChannelInput(first.Id, [alternate.Id, primary.Id]);
        var secondSource = new CustomerFollowUpChannelInput(second.Id, [partner.Id]);
        var input = new CustomerFollowUpInput(BeijingToday, "沟通商机", "opportunitySource")
            { ContactIds = [manager.Id, buyer.Id], Channels = [secondSource, firstSource] };

        async Task Reject(object body)
        {
            using var rejected = await client.PostAsJsonAsync(history, body, Token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        await Reject(input with { FollowUpType = "keyContactBreakthrough", BreakthroughAchieved = false });
        await Reject(new { input.Date, input.Content, input.FollowUpType, contactIds = (Guid[]?)null, input.Channels });
        await Reject(new { input.Date, input.Content, input.FollowUpType, input.ContactIds, channelIds = new[] { first.Id } });
        foreach (var source in new object?[] { null, new { channelId = first.Id }, new { contactIds = new[] { primary.Id } },
            new { channelId = first.Id, contactIds = (Guid[]?)null }, new { channelId = first.Id, contactId = primary.Id },
            new { channelId = first.Id, contactId = primary.Id, contactIds = new[] { alternate.Id } } })
            await Reject(new { input.Date, input.Content, input.FollowUpType, input.ContactIds, channels = new[] { source } });
        await Reject(input with { ContactIds = [primary.Id] });
        await Reject(input with { Channels = [firstSource, firstSource] });
        await Reject(input with { Channels = [new(first.Id, [primary.Id]), new(first.Id, [alternate.Id])] });
        await Reject(input with { Channels = [firstSource, new(Guid.Empty, [partner.Id])] });
        await Reject(input with { Channels = [firstSource, new(Guid.NewGuid(), [partner.Id])] });
        await Reject(input with { Channels = [secondSource, new(first.Id, [])] });
        await Reject(input with { Channels = [new(first.Id, [primary.Id, Guid.Empty])] });
        await Reject(input with { Channels = [new(first.Id, [primary.Id, primary.Id])] });
        await Reject(input with { Channels = [new(first.Id, [primary.Id, Guid.NewGuid()])] });
        await Reject(input with { Channels = [new(first.Id, [primary.Id, buyer.Id])] });
        await Reject(input with { Channels = [firstSource, new(second.Id, [partner.Id, primary.Id])] });
        await Reject(input with { Channels = [new(first.Id, [alternate.Id, partner.Id]), new(second.Id, [primary.Id])] });
        await Reject(input with { Channels = [firstSource, new(unlinked.Id, [foreign.Id])] });

        using var saved = await client.PostAsJsonAsync(history, input, Token);
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var entry = (await saved.Content.ReadJsonAsync<CustomerFollowUpModel>())!;
        Assert.Equal([new CustomerFollowUpContactSnapshot(manager.Id, manager.Name), new(buyer.Id, buyer.Name)], entry.Contacts);
        CustomerFollowUpChannelSnapshot[] expected = [Snapshot(second, partner), Snapshot(first, alternate, primary)];
        AssertSnapshots(expected, entry.Channels);
        var row = await db.CustomerFollowUps.AsNoTracking().SingleAsync(f => f.Id == entry.Id, Token);
        Assert.Equal([second.Id, first.Id, first.Id], row.ChannelIds);
        Assert.Equal([second.FullName, first.FullName, first.FullName], row.ChannelNames);
        Assert.Equal([partner.Id, alternate.Id, primary.Id], row.ChannelContactIds);
        Assert.Equal([partner.Name, alternate.Name, primary.Name], row.ChannelContactNames);

        var personUrl = $"/api/channels/{first.Id}/contacts/{primary.Id}";
        using var renamed = await client.PutAsJsonAsync(personUrl, new CustomerContactInput("甲更名", primary.Phones), Token);
        renamed.EnsureSuccessStatusCode();
        AssertSnapshots(expected, Assert.Single((await Read<CustomerFollowUpsModel>(client, history)).Items).Channels);
        using var removed = await client.DeleteAsync(personUrl, Token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        await Reject(input);
        using var deleted = await client.DeleteAsync($"{url}/contacts/{buyer.Id}", Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await Reject(input with { Channels = [secondSource] });
        var choices = await Read<CustomerFollowUpOptionsModel>(client, url + "/follow-up-contacts");
        Assert.Equal(manager.Id, Assert.Single(choices.Contacts).Id);
        Assert.Equal(alternate.Id, Assert.Single(Assert.Single(choices.Channels!, c => c.Id == first.Id).Contacts).Id);
        var stored = Assert.Single((await Read<CustomerFollowUpsModel>(client, history)).Items);
        var latest = Assert.Single((await Read<CustomerOverviewModel>(client, url + "/overview")).FollowUps.Latest);
        foreach (var snapshot in new[] { stored, latest })
        {
            Assert.Equal(entry.Contacts, snapshot.Contacts);
            AssertSnapshots(expected, snapshot.Channels);
        }
    }

    [Fact]
    public async Task FollowUpsRequireLinkedChannelsBlockUnlinkAndKeepOrderedSnapshotsAfterRenameAndDeletion()
    {
        var (session, customer, channels) = await SetupChannels(2);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var history = url + "/follow-ups";
        var (first, second) = (channels[0], channels[1]);
        await SaveChannels(client, url, first.Id, second.Id);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var a = Person(first, "甲");
        var b = Person(second, "乙");
        var alternate = Person(second, "乙备选");
        db.AddRange(a, b, alternate);
        await db.SaveChangesAsync(Token);
        var secondSource = new CustomerFollowUpChannelInput(second.Id, [alternate.Id, b.Id]);
        var input = new CustomerFollowUpInput(BeijingToday, "渠道推荐", "opportunitySource")
            { Channels = [secondSource, new(first.Id, [a.Id])] };
        using var saved = await client.PostAsJsonAsync(history, input, Token);
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var entry = await saved.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal("opportunitySource", entry.GetProperty("followUpType").GetString());
        Assert.Empty(entry.GetProperty("contacts").EnumerateArray());
        var sources = entry.GetProperty("channels");
        var secondSnapshot = Snapshot(second, alternate, b);
        AssertSnapshots([secondSnapshot, Snapshot(first, a)], sources.Deserialize<CustomerFollowUpChannelSnapshot[]>(JsonSerializerOptions.Web));
        foreach (var source in sources.EnumerateArray())
        {
            Assert.Equal(["contacts", "fullName", "id"], source.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
            foreach (var contact in source.GetProperty("contacts").EnumerateArray())
                Assert.Equal(["id", "name"], contact.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        }

        var renamed = first with { FullName = first.FullName + "更名" };
        using var edit = await client.PutAsJsonAsync($"/api/channels/{first.Id}", new ChannelInput(renamed.FullName, "Core"), Token);
        edit.EnsureSuccessStatusCode();
        using var appended = await client.PostAsJsonAsync(history, input, Token);
        Assert.Equal(HttpStatusCode.Created, appended.StatusCode);
        AssertSnapshots([secondSnapshot, Snapshot(renamed, a)], (await appended.Content.ReadJsonAsync<CustomerFollowUpModel>())!.Channels);
        using var unlink = await PutChannels(client, url, second.Id);
        await AssertChannelConflict(unlink, renamed);

        // Unlike replacing links, deleting a channel does not take the customer lock.
        var remaining = input with { ContactIds = [], Channels = [secondSource] };
        var adding = client.PostAsJsonAsync(history, remaining, Token);
        using var deleted = await client.DeleteAsync($"/api/channels/{second.Id}", Token);
        using var concurrent = await adding;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(concurrent.StatusCode is HttpStatusCode.Created or HttpStatusCode.BadRequest);
        foreach (var invalid in new[] { remaining, input })
        {
            using var stale = await client.PostAsJsonAsync(history, invalid, Token);
            Assert.Equal(HttpStatusCode.BadRequest, stale.StatusCode);
        }
        var choices = await Read<CustomerFollowUpOptionsModel>(client, url + "/follow-up-contacts");
        var option = Assert.Single(choices.Channels!);
        Assert.Equal(renamed, new ChannelOptionModel(option.Id, option.FullName));
        Assert.Equal(a.Id, Assert.Single(option.Contacts).Id);

        var items = (await Read<JsonElement>(client, history)).GetProperty("items");
        Assert.Equal(concurrent.IsSuccessStatusCode ? 3 : 2, items.GetArrayLength());
        var latest = (await Read<JsonElement>(client, url + "/overview")).GetProperty("followUps").GetProperty("latest");
        Assert.True(JsonElement.DeepEquals(items, latest));
        Assert.Contains(items.EnumerateArray(), item => JsonElement.DeepEquals(entry, item));
        if (concurrent.IsSuccessStatusCode)
            AssertSnapshots([secondSnapshot], (await concurrent.Content.ReadJsonAsync<CustomerFollowUpModel>())!.Channels);
        Assert.Equal(renamed, Assert.Single((await Read<CustomerDetailsModel>(client, url)).Channels!));
    }

    [Fact]
    public async Task ConcurrentFirstOpportunitySourceAndUnlinkCannotBothSucceed()
    {
        var (session, customer, channels) = await SetupChannels(1);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        await SaveChannels(client, url, channels[0].Id);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var partner = Person(channels[0], "渠道经理");
        db.ChannelContacts.Add(partner);
        await db.SaveChangesAsync(Token);
        var input = new CustomerFollowUpInput(BeijingToday, "首次沟通", "opportunitySource")
            { Channels = [new(partner.ChannelId, [partner.Id])] };
        var pending = client.PostAsJsonAsync(url + "/follow-ups", input, Token);
        // Remove the last contact so that only a committed source can block unlinking.
        using var removed = await client.DeleteAsync($"/api/channels/{partner.ChannelId}/contacts/{partner.Id}", Token);
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        using var unlink = await PutChannels(client, url);
        using var followUp = await pending;
        var details = await Read<CustomerDetailsModel>(client, url);
        if (followUp.StatusCode == HttpStatusCode.Created)
        {
            await AssertChannelConflict(unlink, channels);
            Assert.Equal(channels, details.Channels);
            Assert.Equal(1, details.Counts.FollowUps);
        }
        else
        {
            Assert.Equal(HttpStatusCode.BadRequest, followUp.StatusCode);
            Assert.Equal(HttpStatusCode.OK, unlink.StatusCode);
            Assert.Empty(details.Channels!);
            Assert.Equal(0, details.Counts.FollowUps);
        }
    }

    [Fact]
    public async Task CustomerChannelsRequireCurrentChannelGrantAndNeverExposeHiddenLinks()
    {
        var (administrator, customer, channels) = await SetupChannels(2);
        using var admin = administrator;
        var url = $"/api/customers/{customer.Id}";
        await SaveChannels(admin, url, channels[0].Id, channels[1].Id);
        var clear = new { channelIds = Array.Empty<Guid>() };
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var buyer = Person(customer, "采购");
        var partner = Person(channels[0], "渠道经理");
        var assistant = Person(channels[0], "渠道助理");
        assistant.CreatedAt = partner.CreatedAt.AddMinutes(1);
        db.AddRange(buyer, partner, assistant);
        await db.SaveChangesAsync(Token);
        var followUp = new CustomerFollowUpInput(BeijingToday, "跟进", "opportunitySource")
            { ContactIds = [buyer.Id], Channels = [new(partner.ChannelId, [assistant.Id, partner.Id])] };
        var contact = new CustomerFollowUpContactModel(buyer.Id, buyer.Name, buyer.Position);
        var choices = url + "/follow-up-contacts";
        using var anonymous = factory.CreateClient();
        await Expect(anonymous, ChannelOptionsUrl, HttpStatusCode.Unauthorized);
        using var unauthorized = await anonymous.PutAsJsonAsync(url + "/channels", clear, Token);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);

        var (session, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = session;
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await Read<CustomerDetailsModel>(client, url)).RequestToken);
        async Task AssertHidden()
        {
            var json = await Read<JsonElement>(client, url);
            Assert.Equal(JsonValueKind.Null, json.GetProperty("channels").ValueKind);
            Assert.False(json.GetProperty("counts").TryGetProperty("channels", out _));
            Assert.DoesNotContain(channels[0].Id.ToString(), json.GetRawText());
            Assert.DoesNotContain(JsonSerializer.Serialize(channels[0].FullName), json.GetRawText());
            var options = await Read<JsonElement>(client, choices);
            Assert.Equal(JsonValueKind.Null, options.GetProperty("channels").ValueKind);
            Assert.DoesNotContain(partner.Id.ToString(), options.GetRawText());
            Assert.DoesNotContain(assistant.Id.ToString(), options.GetRawText());
            Assert.Equal(contact, Assert.Single(options.Deserialize<CustomerFollowUpOptionsModel>(JsonSerializerOptions.Web)!.Contacts));
            await Expect(client, ChannelOptionsUrl, HttpStatusCode.Forbidden);
            using var denied = await client.PutAsJsonAsync(url + "/channels", clear, Token);
            Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
            using var rejected = await client.PostAsJsonAsync(url + "/follow-ups", followUp, Token);
            Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);
            using var channelOnly = await client.PostAsJsonAsync(url + "/follow-ups", followUp with { ContactIds = [] }, Token);
            Assert.Equal(HttpStatusCode.Forbidden, channelOnly.StatusCode);
        }

        await AssertHidden();
        using var role = await admin.PostAsJsonAsync("/api/admin/roles", new
        {
            name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.ChannelsAccess }
        }, Token);
        role.EnsureSuccessStatusCode();
        var roleId = (await role.Content.ReadFromJsonAsync<BusinessRoleModel>(Token))!.Id;
        var grant = $"/api/admin/roles/users/{user.Id}/{roleId}";
        using var assigned = await admin.PutAsync(grant, null, Token);
        assigned.EnsureSuccessStatusCode();
        var details = await Read<CustomerDetailsModel>(client, url);
        Assert.Equal(channels, details.Channels);
        Assert.Null(details.Counts.Projects);
        Assert.Contains(channels[0], await Read<ChannelOptionModel[]>(client, ChannelOptionsUrl));
        using var blocked = await PutChannels(client, url);
        await AssertChannelConflict(blocked, channels[0]);
        Assert.Equal([channels[0]], await SaveChannels(client, url, channels[0].Id));
        var option = new CustomerFollowUpChannelOption(channels[0].Id, channels[0].FullName,
            [new(partner.Id, partner.Name, partner.Position), new(assistant.Id, assistant.Name, assistant.Position)]);
        Assert.Equivalent(new CustomerFollowUpOptionsModel(customer.Id, [contact], [option]),
            await Read<CustomerFollowUpOptionsModel>(client, choices), strict: true);
        using var appended = await client.PostAsJsonAsync(url + "/follow-ups", followUp, Token);
        Assert.Equal(HttpStatusCode.Created, appended.StatusCode);
        var visible = (await appended.Content.ReadJsonAsync<CustomerFollowUpModel>())!;
        Assert.Equal(new CustomerFollowUpContactSnapshot(buyer.Id, buyer.Name), Assert.Single(visible.Contacts));
        CustomerFollowUpChannelSnapshot[] expected = [Snapshot(channels[0], assistant, partner)];
        AssertSnapshots(expected, visible.Channels);
        AssertSnapshots(expected, Assert.Single((await Read<CustomerFollowUpsModel>(client, url + "/follow-ups")).Items).Channels);
        AssertSnapshots(expected, Assert.Single((await Read<CustomerOverviewModel>(client, url + "/overview")).FollowUps.Latest).Channels);
        using var revoked = await admin.DeleteAsync(grant, Token);
        revoked.EnsureSuccessStatusCode();
        await AssertHidden();
        var hidden = Assert.Single((await Read<JsonElement>(client, url + "/follow-ups")).GetProperty("items").EnumerateArray());
        var overview = await Read<JsonElement>(client, url + "/overview");
        var latest = Assert.Single(overview.GetProperty("followUps").GetProperty("latest").EnumerateArray());
        Assert.True(JsonElement.DeepEquals(hidden, latest));
        Assert.Equal(["authorName", "breakthroughAchieved", "channels", "contacts", "content", "createdAt",
                "date", "followUpType", "id", "nextPlan"],
            hidden.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        Assert.Equal(JsonValueKind.Null, hidden.GetProperty("breakthroughAchieved").ValueKind);
        Assert.Equal(JsonValueKind.Null, hidden.GetProperty("channels").ValueKind);
        Assert.Equivalent(visible with { Channels = null }, hidden.Deserialize<CustomerFollowUpModel>(IntegrationTestClient.JsonOptions), strict: true);

        using var customerOnly = await client.PostAsJsonAsync(url + "/follow-ups", followUp with { Channels = [] }, Token);
        Assert.Equal(HttpStatusCode.Created, customerOnly.StatusCode);
        var saved = (await customerOnly.Content.ReadJsonAsync<CustomerFollowUpModel>())!;
        Assert.Equal(visible.Contacts, saved.Contacts);
        Assert.Null(saved.Channels);
        var entries = (await Read<CustomerFollowUpsModel>(admin, url + "/follow-ups")).Items;
        AssertSnapshots(expected, Assert.Single(entries, f => f.Id == visible.Id).Channels);
        Assert.Empty(Assert.Single(entries, f => f.Id == saved.Id).Channels!);
        Assert.Equal(channels[0], Assert.Single((await Read<CustomerDetailsModel>(admin, url)).Channels!));
    }

    [Fact]
    public async Task InvalidCustomerChannelsAndMissingAntiforgeryNeverReplaceExistingLinks()
    {
        var (session, customer, channels) = await SetupChannels(3);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var saved = await SaveChannels(client, url, channels[0].Id);
        using var deleted = await client.DeleteAsync($"/api/channels/{channels[2].Id}", Token);
        deleted.EnsureSuccessStatusCode();
        var valid = channels[1].Id;
        object[] invalid = [new { }, new { channelIds = (Guid[]?)null }, new { channelIds = new[] { "invalid" } },
            new { channelIds = new[] { valid, Guid.Empty } }, new { channelIds = new[] { valid, valid } },
            new { channelIds = new[] { valid, channels[2].Id } }, new { channelIds = new[] { valid, Guid.NewGuid() } },
            new { channelIds = new[] { valid }, customerId = Guid.NewGuid() }];
        foreach (var input in invalid)
        {
            using var rejected = await client.PutAsJsonAsync(url + "/channels", input, Token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        using var noToken = await client.PutAsJsonAsync(url + "/channels", new { channelIds = Array.Empty<Guid>() }, Token);
        Assert.Equal(HttpStatusCode.BadRequest, noToken.StatusCode);
        Assert.Equal(saved, (await Read<CustomerDetailsModel>(client, url)).Channels);
    }

    [Fact]
    public async Task ConcurrentCustomerChannelReplacementsAndDeletionsNeverMixSetsOrLeaveOrphans()
    {
        var (session, customer, channels) = await SetupChannels(3);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var ids = channels.Select(c => c.Id).ToArray();
        var results = await Task.WhenAll(SaveChannels(client, url, ids[0], ids[1]), SaveChannels(client, url, ids[2]));
        Assert.Equal(channels[..2], results[0]);
        Assert.Equal(channels[2..], results[1]);
        var final = (await Read<CustomerDetailsModel>(client, url)).Channels!;
        Assert.Contains(results, set => set.SequenceEqual(final));

        // The deleted channel belongs to both sets; its cascade must leave the rest of the winning set intact.
        await SaveChannels(client, url, ids[0], ids[2]);
        var pending = client.PutAsJsonAsync(url + "/channels", new { channelIds = ids[1..] }, Token);
        using var deletedChannel = await client.DeleteAsync($"/api/channels/{ids[2]}", Token);
        using var racing = await pending;
        Assert.Equal(HttpStatusCode.NoContent, deletedChannel.StatusCode);
        Assert.True(racing.StatusCode is HttpStatusCode.OK or HttpStatusCode.BadRequest);
        var remaining = racing.IsSuccessStatusCode ? channels[1] : channels[0];
        var remainingLinks = (await Read<CustomerDetailsModel>(client, url)).Channels;
        Assert.NotNull(remainingLinks);
        Assert.Equal(remaining, Assert.Single(remainingLinks));

        var input = new { channelIds = ids[..2] };
        var replacing = client.PutAsJsonAsync(url + "/channels", input, Token);
        using var deletedCustomer = await client.DeleteAsync(url, Token);
        using var replaced = await replacing;
        Assert.Equal(HttpStatusCode.NoContent, deletedCustomer.StatusCode);
        Assert.True(replaced.StatusCode is HttpStatusCode.OK or HttpStatusCode.NotFound);
        using var missing = await client.PutAsJsonAsync(url + "/channels", input, Token);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        Assert.False(await db.CustomerChannels.AnyAsync(link => link.CustomerId == customer.Id, Token));
        Assert.Equal(2, await db.Channels.CountAsync(c => ids.Contains(c.Id), Token));
    }

    [Fact]
    public async Task DatabaseEnforcesUniqueCustomerChannelLinksAndBothForeignKeys()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var customer = NewCustomer();
        var channel = new Channel { FullName = $"渠道{Guid.NewGuid():N}", ChannelType = "Core" };
        db.AddRange(customer, channel, new CustomerChannel { CustomerId = customer.Id, ChannelId = channel.Id });
        await db.SaveChangesAsync(Token);
        db.ChangeTracker.Clear();

        async Task CheckConstraint(Guid customerId, Guid channelId, string constraint)
        {
            var invalid = new CustomerChannel { CustomerId = customerId, ChannelId = channelId };
            db.CustomerChannels.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
        await CheckConstraint(customer.Id, channel.Id, "PK_CustomerChannels");
        await CheckConstraint(Guid.NewGuid(), channel.Id, "FK_CustomerChannels_Customers_CustomerId");
        await CheckConstraint(customer.Id, Guid.NewGuid(), "FK_CustomerChannels_Channels_ChannelId");
        Assert.Equal(1, await db.Channels.Where(c => c.Id == channel.Id).ExecuteDeleteAsync(Token));
        Assert.False(await db.CustomerChannels.AnyAsync(link => link.CustomerId == customer.Id, Token));
        Assert.True(await db.Customers.AnyAsync(c => c.Id == customer.Id, Token));
    }
}
