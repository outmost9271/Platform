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

    [Fact]
    public async Task ReplacementReportsOnlyReferencedRemovalsAcrossModulesAndNeverPartiallyApplies()
    {
        var (session, customer, channels) = await SetupChannels(9);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        var (active, closed, source) = (channels[0], channels[1], channels[2]);
        var (contact, history, planned) = (channels[3], channels[4], channels[5]);
        var (kept, free, added) = (channels[6], channels[7], channels[8]);
        var original = await SaveChannels(client, url, channels[..^1].Select(c => c.Id).ToArray());

        var (salesSession, owner, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var sales = salesSession;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var other = NewCustomer();
        db.AddRange(other, new CustomerChannel { CustomerId = other.Id, ChannelId = added.Id });
        // Historical snapshots on another customer count even without a live link there.
        db.SalesProjects.Add(new()
        {
            CustomerId = other.Id, Name = "已完结项目", OwnerId = owner.Id, ContactIds = [Guid.NewGuid()], ContactNames = ["张工"],
            ChannelIds = [kept.Id, closed.Id], ChannelNames = [kept.FullName, "项目渠道旧称"],
            ProjectStatus = "committed", ProjectType = "initialContact", OpportunityAmount = 100,
            ExpectedSigningDate = BeijingToday, Stage = 6, Result = "won", CompletedDate = BeijingToday
        });
        db.CustomerFollowUps.Add(new()
        {
            CustomerId = other.Id, FollowUpType = CustomerFollowUp.OpportunitySource, TargetIds = [source.Id], TargetNames = ["商机渠道旧称"],
            Date = BeijingToday, Content = "商机来源", AuthorId = owner.Id, AuthorName = owner.UserName
        });
        // A contact with the same ID as a channel is not a channel reference.
        db.CustomerContacts.Add(new() { CustomerId = customer.Id, Id = free.Id, Name = "李工", Phones = ["13800138000"] });
        db.CustomerFollowUps.Add(new()
        {
            CustomerId = customer.Id, FollowUpType = CustomerFollowUp.KeyContactBreakthrough, TargetIds = [free.Id], TargetNames = ["李工"],
            Date = BeijingToday, Content = "关键人突破", AuthorId = owner.Id, AuthorName = owner.UserName
        });
        db.ChannelContacts.Add(new() { ChannelId = contact.Id, Name = "渠道联系人", Phones = ["13800138000"] });
        db.ChannelFollowUps.Add(new()
        {
            ChannelId = history.Id, Date = BeijingToday, Content = "渠道跟进", UserId = owner.Id, UserName = owner.UserName
        });
        foreach (var kind in new[] { "year", "quarter", "month" })
            db.MarketingPlans.Add(new() { UserId = owner.Id, Kind = kind, Start = new(2024, 1, 1), Version = 1 });
        await db.SaveChangesAsync(Token);

        sales.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await Read<CustomerDetailsModel>(sales, url)).RequestToken);
        using var project = await sales.PostAsJsonAsync("/api/sales-projects", new SalesProjectInput(
            "在跟项目", customer.Id, [free.Id], owner.Id, 100, "committed", "initialContact", BeijingToday, [active.Id]), Token);
        project.EnsureSuccessStatusCode();
        using var week = await sales.PostAsJsonAsync("/api/marketing-plans",
            new MarketingPlanInput("week", "2024-01-01", 0, 0, [], [kept.Id, planned.Id], []), Token);
        week.EnsureSuccessStatusCode();

        using var rejected = await PutChannels(client, url, kept.Id, added.Id);
        await AssertChannelConflict(rejected, active, closed, source, contact, history, planned);
        Assert.Equal(original, (await Read<CustomerDetailsModel>(client, url)).Channels);

        var replacement = channels.Where(c => c != free).ToArray();
        Assert.Equal(replacement, await SaveChannels(client, url, replacement.Select(c => c.Id).ToArray()));
        Assert.Equal(replacement, (await Read<CustomerDetailsModel>(client, url)).Channels);
    }

    [Fact]
    public async Task FollowUpsRequireLinkedChannelsBlockUnlinkAndKeepOrderedSnapshotsAfterRenameAndDeletion()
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
        db.AddRange(other, new CustomerChannel { CustomerId = other.Id, ChannelId = unlinked.Id });
        await db.SaveChangesAsync(Token);
        var input = new CustomerFollowUpInput(BeijingToday, "沟通商机", "opportunitySource") { ChannelIds = [second.Id, first.Id] };
        async Task Reject(params Guid[] ids)
        {
            using var rejected = await client.PostAsJsonAsync(history, input with { ChannelIds = ids }, Token);
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        }
        await Reject(first.Id, first.Id);
        await Reject(first.Id, Guid.Empty);
        await Reject(first.Id, Guid.NewGuid());
        await Reject(first.Id, unlinked.Id);
        using var saved = await client.PostAsJsonAsync(history, input, Token);
        Assert.Equal(HttpStatusCode.Created, saved.StatusCode);
        var entry = await saved.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal("opportunitySource", entry.GetProperty("followUpType").GetString());
        Assert.Empty(entry.GetProperty("contacts").EnumerateArray());
        Assert.Equal([second, first], ChannelOptions(entry.GetProperty("channels")));

        var renamed = first with { FullName = first.FullName + "更名" };
        using var edit = await client.PutAsJsonAsync($"/api/channels/{first.Id}", new ChannelInput(renamed.FullName, "Core"), Token);
        edit.EnsureSuccessStatusCode();
        using var appended = await client.PostAsJsonAsync(history, input, Token);
        Assert.Equal(HttpStatusCode.Created, appended.StatusCode);
        Assert.Equal([second, renamed], ChannelOptions((await appended.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("channels")));
        using var unlink = await PutChannels(client, url, second.Id);
        await AssertChannelConflict(unlink, renamed);

        // Unlike replacing links, deleting a channel does not take the customer lock.
        var adding = client.PostAsJsonAsync(history, input with { ChannelIds = [second.Id] }, Token);
        using var deleted = await client.DeleteAsync($"/api/channels/{second.Id}", Token);
        using var concurrent = await adding;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(concurrent.StatusCode is HttpStatusCode.Created or HttpStatusCode.BadRequest);
        await Reject(second.Id);
        await Reject(second.Id, first.Id);

        var items = (await Read<JsonElement>(client, history)).GetProperty("items");
        Assert.Equal(concurrent.IsSuccessStatusCode ? 3 : 2, items.GetArrayLength());
        var latest = (await Read<JsonElement>(client, url + "/overview")).GetProperty("followUps").GetProperty("latest");
        Assert.True(JsonElement.DeepEquals(items, latest));
        Assert.Contains(items.EnumerateArray(), item => JsonElement.DeepEquals(entry, item));
        if (concurrent.IsSuccessStatusCode)
            Assert.Equal([second], ChannelOptions((await concurrent.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("channels")));
        Assert.Equal([renamed], (await Read<CustomerDetailsModel>(client, url)).Channels);
    }

    [Fact]
    public async Task ConcurrentFirstOpportunitySourceAndUnlinkCannotBothSucceed()
    {
        var (session, customer, channels) = await SetupChannels(1);
        using var client = session;
        var url = $"/api/customers/{customer.Id}";
        await SaveChannels(client, url, channels[0].Id);
        var input = new CustomerFollowUpInput(BeijingToday, "首次沟通", "opportunitySource") { ChannelIds = [channels[0].Id] };
        var pending = client.PostAsJsonAsync(url + "/follow-ups", input, Token);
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
        var (administrator, customer, channels) = await SetupChannels(1);
        using var admin = administrator;
        var url = $"/api/customers/{customer.Id}";
        await SaveChannels(admin, url, channels[0].Id);
        var clear = new { channelIds = Array.Empty<Guid>() };
        var followUp = new CustomerFollowUpInput(BeijingToday, "跟进", "opportunitySource") { ChannelIds = [channels[0].Id] };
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
            await Expect(client, ChannelOptionsUrl, HttpStatusCode.Forbidden);
            using var denied = await client.PutAsJsonAsync(url + "/channels", clear, Token);
            Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
            using var rejected = await client.PostAsJsonAsync(url + "/follow-ups", followUp, Token);
            Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);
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
        Assert.Empty(await SaveChannels(client, url));
        Assert.Equal(channels, await SaveChannels(client, url, channels[0].Id));
        using var appended = await client.PostAsJsonAsync(url + "/follow-ups", followUp, Token);
        Assert.Equal(HttpStatusCode.Created, appended.StatusCode);
        var visible = (await appended.Content.ReadJsonAsync<CustomerFollowUpModel>())!;
        Assert.Equal(channels, visible.Channels);
        Assert.Equal(channels, Assert.Single((await Read<CustomerFollowUpsModel>(client, url + "/follow-ups")).Items).Channels);
        Assert.Equal(channels, Assert.Single((await Read<CustomerOverviewModel>(client, url + "/overview")).FollowUps.Latest).Channels);
        using var revoked = await admin.DeleteAsync(grant, Token);
        revoked.EnsureSuccessStatusCode();
        await AssertHidden();
        var hidden = Assert.Single((await Read<JsonElement>(client, url + "/follow-ups")).GetProperty("items").EnumerateArray());
        var overview = await Read<JsonElement>(client, url + "/overview");
        var latest = Assert.Single(overview.GetProperty("followUps").GetProperty("latest").EnumerateArray());
        Assert.True(JsonElement.DeepEquals(hidden, latest));
        Assert.Equal(["authorName", "channels", "contacts", "content", "createdAt", "date", "followUpType", "id", "nextPlan"],
            hidden.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        Assert.Equal(JsonValueKind.Null, hidden.GetProperty("channels").ValueKind);
        Assert.Equivalent(visible with { Channels = null }, hidden.Deserialize<CustomerFollowUpModel>(IntegrationTestClient.JsonOptions), strict: true);

        using var zero = await client.PostAsJsonAsync(url + "/follow-ups", followUp with { ChannelIds = [] }, Token);
        Assert.Equal(HttpStatusCode.Created, zero.StatusCode);
        var empty = (await zero.Content.ReadJsonAsync<CustomerFollowUpModel>())!;
        Assert.Null(empty.Channels);
        var entries = (await Read<CustomerFollowUpsModel>(admin, url + "/follow-ups")).Items;
        Assert.Empty(Assert.Single(entries, f => f.Id == empty.Id).Channels!);
        Assert.Equal(channels, (await Read<CustomerDetailsModel>(admin, url)).Channels);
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
