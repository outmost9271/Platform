using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Infrastructure.Database;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class ChannelsTests
{
    private static async Task<ChannelContactsModel> Contacts(HttpClient client, Guid id, int page = 1) =>
        (await client.GetFromJsonAsync<ChannelContactsModel>($"{Url}/{id}/contacts?page={page}", Token))!;

    private static async Task<ChannelContactModel> AddContact(HttpClient client, Guid id)
    {
        using var response = await client.PostAsJsonAsync($"{Url}/{id}/contacts",
            new CustomerContactInput("渠道联系人", ["13800138000"]), Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ChannelContactModel>(Token))!;
    }

    private static async Task AssertContactWritesRejected(HttpClient client, ChannelContactModel contact, HttpStatusCode status)
    {
        var url = $"{Url}/{contact.ChannelId}/contacts";
        var input = new CustomerContactInput("不应写入", ["13800138000"]);
        using var create = await client.PostAsJsonAsync(url, input, Token);
        using var edit = await client.PutAsJsonAsync($"{url}/{contact.Id}", input, Token);
        using var delete = await client.DeleteAsync($"{url}/{contact.Id}", Token);
        Assert.Equal(status, create.StatusCode);
        Assert.Equal(status, edit.StatusCode);
        Assert.Equal(status, delete.StatusCode);
    }

    [Fact]
    public async Task DirectContactsIssueWriteTokenAndPreserveOmittedFieldsUntilExplicitlyCleared()
    {
        using var admin = await Admin();
        var channel = await Create(admin, new ChannelInput($"联系人{Guid.NewGuid():N}", "Standard"));
        var (session, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using var client = session;
        var url = $"{Url}/{channel.Id}/contacts";
        var first = (await client.GetFromJsonAsync<ChannelContactsModel>(url, Token))!;
        Assert.Empty(first.Items);
        Assert.Equal(0, first.Total);
        Assert.Equal(1, first.Page);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", first.RequestToken);
        using var response = await client.PostAsJsonAsync(url, new
        {
            name = "  张三  ", phones = new[] { " +86 13800138000 ", "020-88888888" },
            salutation = " 张工 ", position = " 经理 ", notes = " 备注 ", gender = "female", isEmployed = false,
            emails = new[] { " Zhang.San+Work@Sub-Domain.Example\t", "a@b.c" }, attitude = "  支持\n试用  "
        }, Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal(["attitude", "channelId", "emails", "gender", "id", "isEmployed", "name", "notes", "phones", "position", "salutation"],
            json.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        var created = json.Deserialize<ChannelContactModel>(JsonSerializerOptions.Web)!;
        Assert.Equal(channel.Id, created.ChannelId);
        Assert.Equal("张三", created.Name);
        Assert.Equal(["+86 13800138000", "020-88888888"], created.Phones);
        Assert.Equal("张工", created.Salutation);
        Assert.Equal("经理", created.Position);
        Assert.Equal("备注", created.Notes);

        var editUrl = $"{url}/{created.Id}";
        var legacy = new { name = "新姓名", phones = new[] { "13900139000" } };
        using var edited = await client.PutAsJsonAsync(editUrl, legacy, Token);
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        var updated = (await edited.Content.ReadFromJsonAsync<ChannelContactModel>(Token))!;
        foreach (var contact in new[] { created, updated, Assert.Single((await Contacts(client, channel.Id)).Items) })
        {
            Assert.Equal(created.Id, contact.Id);
            Assert.Equal("female", contact.Gender);
            Assert.False(contact.IsEmployed);
            Assert.Equal(["Zhang.San+Work@Sub-Domain.Example", "a@b.c"], contact.Emails);
            Assert.Equal("支持\n试用", contact.Attitude);
        }
        Assert.Equal(legacy.name, updated.Name);
        Assert.Equal(legacy.phones, updated.Phones);
        Assert.Null(updated.Salutation);
        Assert.Null(updated.Position);
        Assert.Null(updated.Notes);
        using var cleared = await client.PutAsJsonAsync(editUrl, new
        {
            legacy.name, legacy.phones, gender = (string?)null, isEmployed = (bool?)null, emails = (string[]?)null, attitude = "  "
        }, Token);
        cleared.EnsureSuccessStatusCode();
        var stored = Assert.Single((await Contacts(client, channel.Id)).Items);
        Assert.Null(stored.Gender);
        Assert.Null(stored.IsEmployed);
        Assert.Empty(stored.Emails);
        Assert.Null(stored.Attitude);
    }

    [Fact]
    public async Task InvalidContactFieldsNeverCreateOrOverwriteChannelContacts()
    {
        using var client = await Admin();
        var channel = await Create(client, new ChannelInput($"校验{Guid.NewGuid():N}", "Core"));
        var contact = await AddContact(client, channel.Id);
        var url = $"{Url}/{channel.Id}/contacts";
        var input = new CustomerContactInput("不应写入", ["13900139000"]);
        foreach (var invalid in new[]
        {
            input with { Name = "  " }, input with { Phones = [] }, input with { Phones = ["invalid"] },
            input with { Phones = ["13800138000", " 13800138000 "] }, input with { Gender = "Female" },
            input with { Emails = ["a@b"] }, input with { Emails = ["A@b.c", " a@B.C "] },
            input with { Emails = Enumerable.Range(0, 11).Select(i => $"u{i}@example.org").ToArray() },
            input with { Position = new string('字', 101) }, input with { Notes = new string('字', 1001) },
            input with { Attitude = new string('字', 1001) }
        })
        {
            using var create = await client.PostAsJsonAsync(url, invalid, Token);
            using var edit = await client.PutAsJsonAsync($"{url}/{contact.Id}", invalid, Token);
            Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
        }
        Assert.Equal(contact.Name, Assert.Single((await Contacts(client, channel.Id)).Items).Name);
    }

    [Fact]
    public async Task ContactPagesAreChannelScopedAndStableAcrossTiedCreationTimes()
    {
        using var client = await Admin();
        var channel = await Create(client, new ChannelInput($"分页{Guid.NewGuid():N}", "Core"));
        var other = await Create(client, new ChannelInput($"其他{Guid.NewGuid():N}", "Core"));
        await AddContact(client, other.Id);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var contacts = Enumerable.Range(1, 31).Select(i => new ChannelContact
        {
            ChannelId = channel.Id, Name = $"联系人{i}", Phones = ["13800138000"], CreatedAt = now
        }).OrderByDescending(c => c.Id).ToArray();
        contacts[0].CreatedAt = now.AddDays(-1);
        db.ChannelContacts.AddRange(contacts);
        await db.SaveChangesAsync(Token);
        var first = await Contacts(client, channel.Id);
        var second = await Contacts(client, channel.Id, 2);
        var beyond = await Contacts(client, channel.Id, 3);
        Assert.Equal(30, first.Items.Length);
        Assert.Single(second.Items);
        Assert.Empty(beyond.Items);
        Assert.Equal(3, beyond.Page);
        Assert.All(new[] { first, second, beyond }, page => Assert.Equal(31, page.Total));
        Assert.Equal(contacts.OrderBy(c => c.CreatedAt).ThenBy(c => c.Id).Select(c => c.Id),
            first.Items.Concat(second.Items).Select(c => c.Id));
        using var invalid = await client.GetAsync($"{Url}/{channel.Id}/contacts?page=0", Token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
    }

    [Fact]
    public async Task ContactWritesUseRouteOwnershipAndDeletionNeverTouchesOtherChannelsOrCustomers()
    {
        using var client = await Admin();
        var channel = await Create(client, new ChannelInput($"隔离{Guid.NewGuid():N}", "Standard"));
        var other = await Create(client, new ChannelInput($"保留{Guid.NewGuid():N}", "Core"));
        var kept = await AddContact(client, other.Id);
        var url = $"{Url}/{channel.Id}/contacts";
        var input = new { name = "渠道联系人", phones = new[] { "13800138000" }, channelId = other.Id };
        using var created = await client.PostAsJsonAsync(url, input, Token);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var contact = (await created.Content.ReadFromJsonAsync<ChannelContactModel>(Token))!;
        Assert.Equal(channel.Id, contact.ChannelId);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        // Deliberately reuse both IDs: the two contact tables must remain independent.
        db.Customers.Add(new Customer { Id = channel.Id, FullName = channel.FullName });
        db.CustomerContacts.Add(new CustomerContact { Id = contact.Id, CustomerId = channel.Id, Name = "客户联系人", Phones = input.phones });
        await db.SaveChangesAsync(Token);
        var wrong = $"{Url}/{other.Id}/contacts/{contact.Id}";
        using var wrongEdit = await client.PutAsJsonAsync(wrong, input with { name = "越权", channelId = channel.Id }, Token);
        using var wrongDelete = await client.DeleteAsync(wrong, Token);
        Assert.Equal(HttpStatusCode.NotFound, wrongEdit.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, wrongDelete.StatusCode);
        Assert.Equal(contact.Name, Assert.Single((await Contacts(client, channel.Id)).Items).Name);

        var itemUrl = $"{url}/{contact.Id}";
        var editing = client.PutAsJsonAsync(itemUrl, input with { name = "修改" }, Token);
        using var deleted = await client.DeleteAsync(itemUrl, Token);
        using var edited = await editing;
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.True(edited.StatusCode is HttpStatusCode.OK or HttpStatusCode.NotFound);
        using var repeated = await client.DeleteAsync(itemUrl, Token);
        using var missing = await client.PutAsJsonAsync(itemUrl, input, Token);
        Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.Empty((await Contacts(client, channel.Id)).Items);

        await AddContact(client, channel.Id);
        var creating = client.PostAsJsonAsync(url, input, Token);
        using var removed = await client.DeleteAsync($"{Url}/{channel.Id}", Token);
        using var racing = await creating;
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.True(racing.StatusCode is HttpStatusCode.Created or HttpStatusCode.NotFound);
        using var read = await client.GetAsync(url, Token);
        Assert.Equal(HttpStatusCode.NotFound, read.StatusCode);
        await AssertContactWritesRejected(client, contact, HttpStatusCode.NotFound);
        Assert.False(await db.ChannelContacts.AnyAsync(c => c.ChannelId == channel.Id, Token));
        Assert.Equal(kept.Id, Assert.Single((await Contacts(client, other.Id)).Items).Id);
        Assert.Equal("客户联系人", await db.CustomerContacts.Where(c => c.Id == contact.Id).Select(c => c.Name).SingleAsync(Token));
    }

    private static async Task CheckContactConstraints(AppDbContext db, Guid channelId)
    {
        Assert.True(await db.Database.SqlQueryRaw<bool>("""
            SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = current_schema()
                AND tablename = 'ChannelContacts' AND indexname = 'IX_ChannelContacts_ChannelId_CreatedAt_Id') AS "Value"
            """).SingleAsync(Token));
        async Task Reject(ChannelContact invalid, string constraint)
        {
            db.ChannelContacts.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
        await Reject(new() { ChannelId = channelId, Name = " ", Phones = ["13800138000"] }, "CK_ChannelContacts_Name");
        await Reject(new() { ChannelId = channelId, Name = "无电话" }, "CK_ChannelContacts_Phones");
        await Reject(new() { ChannelId = channelId, Name = "性别", Phones = ["13800138000"], Gender = "other" }, "CK_ChannelContacts_Gender");
        await Reject(new() { ChannelId = channelId, Name = "邮箱", Phones = ["13800138000"], Emails = [""] }, "CK_ChannelContacts_Emails");
        await Reject(new() { ChannelId = Guid.NewGuid(), Name = "孤立", Phones = ["13800138000"] }, "FK_ChannelContacts_Channels_ChannelId");
    }
}
