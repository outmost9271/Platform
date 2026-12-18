using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Database.Schemas;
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

    private static async Task<ChannelOptionModel[]> SaveChannels(HttpClient client, string url, params Guid[] channelIds)
    {
        using var response = await client.PutAsJsonAsync(url + "/channels", new { channelIds }, Token);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return ChannelOptions(await response.Content.ReadFromJsonAsync<JsonElement>(Token));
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
        Assert.Equal([renamed, channels[1]], details.Channels);
        Assert.Equal("原简称", details.Customer.ShortName);
        Assert.Empty(await SaveChannels(client, url));
        Assert.Empty((await Read<CustomerDetailsModel>(client, url)).Channels!);
        Assert.Equal([renamed], (await Read<CustomerDetailsModel>(client, otherUrl)).Channels);
    }

    [Fact]
    public async Task FollowUpsRequireLinkedChannelsAndKeepOrderedSnapshotsAfterRenameUnlinkAndDeletion()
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

        using var edit = await client.PutAsJsonAsync($"/api/channels/{first.Id}", new ChannelInput(first.FullName + "更名", "Core"), Token);
        edit.EnsureSuccessStatusCode();
        var pending = client.PostAsJsonAsync(history, input, Token);
        await SaveChannels(client, url, second.Id);
        using var racing = await pending;
        Assert.True(racing.StatusCode is HttpStatusCode.Created or HttpStatusCode.BadRequest);
        await Reject(second.Id, first.Id);

        // Unlike replacing links, deleting a channel does not take the customer lock.
        var adding = client.PostAsJsonAsync(history, input with { ChannelIds = [second.Id] }, Token);
        using var deleted = await client.DeleteAsync($"/api/channels/{second.Id}", Token);
        using var concurrent = await adding;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(concurrent.StatusCode is HttpStatusCode.Created or HttpStatusCode.BadRequest);
        await Reject(second.Id);

        var items = (await Read<JsonElement>(client, history)).GetProperty("items");
        Assert.Equal(1 + (racing.IsSuccessStatusCode ? 1 : 0) + (concurrent.IsSuccessStatusCode ? 1 : 0), items.GetArrayLength());
        var latest = (await Read<JsonElement>(client, url + "/overview")).GetProperty("followUps").GetProperty("latest");
        Assert.True(JsonElement.DeepEquals(items, latest));
        Assert.Contains(items.EnumerateArray(), item => JsonElement.DeepEquals(entry, item));
        if (racing.IsSuccessStatusCode)
            Assert.Equal([second, first with { FullName = first.FullName + "更名" }],
                ChannelOptions((await racing.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("channels")));
        if (concurrent.IsSuccessStatusCode)
            Assert.Equal([second], ChannelOptions((await concurrent.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("channels")));
        Assert.Empty((await Read<CustomerDetailsModel>(client, url)).Channels!);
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
        Assert.Equal([remaining], (await Read<CustomerDetailsModel>(client, url)).Channels);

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
    public async Task CustomerChannelUpgradePreservesBothDirectoriesAndEnforcesUniqueValidLinks()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var customerId = Guid.NewGuid();
        var channelId = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"""
            CREATE SCHEMA customer_channel_upgrade_test;
            SET LOCAL search_path TO customer_channel_upgrade_test, pg_catalog;
            CREATE TABLE "Customers" ("Id" uuid PRIMARY KEY, "FullName" text NOT NULL);
            CREATE TABLE "Channels" ("Id" uuid PRIMARY KEY, "FullName" text NOT NULL);
            INSERT INTO "Customers" VALUES ({customerId}, '原客户');
            INSERT INTO "Channels" VALUES ({channelId}, '原渠道');
            """, Token);
        await CustomerChannelSchema.EnsureAsync(db);
        db.CustomerChannels.Add(new() { CustomerId = customerId, ChannelId = channelId });
        await db.SaveChangesAsync(Token);
        db.ChangeTracker.Clear();
        await CustomerChannelSchema.EnsureAsync(db);
        Assert.Equal("原客户", await db.Customers.Select(c => c.FullName).SingleAsync(Token));
        Assert.Equal("原渠道", await db.CustomerChannels.Select(link => link.Channel.FullName).SingleAsync(Token));

        async Task CheckConstraint(Guid customer, Guid channel, string constraint)
        {
            var invalid = new CustomerChannel { CustomerId = customer, ChannelId = channel };
            db.CustomerChannels.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
        await CheckConstraint(customerId, channelId, "PK_CustomerChannels");
        await CheckConstraint(Guid.NewGuid(), channelId, "FK_CustomerChannels_Customers_CustomerId");
        await CheckConstraint(customerId, Guid.NewGuid(), "FK_CustomerChannels_Channels_ChannelId");
        await db.Channels.ExecuteDeleteAsync(Token);
        Assert.False(await db.CustomerChannels.AnyAsync(Token));
        Assert.True(await db.Customers.AnyAsync(Token));
    }
}
