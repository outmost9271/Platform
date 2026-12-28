using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.Suppliers.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class SuppliersTests(WebApplicationTestFactory factory)
{
    private const string Url = "/api/suppliers";
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static async Task<SupplierListModel> List(HttpClient client, string query = "") =>
        (await client.GetFromJsonAsync<SupplierListModel>(Url + query, Token))!;

    private async Task<HttpClient> Admin()
    {
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await List(client)).RequestToken);
        return client;
    }

    private static async Task<SupplierModel> Create(HttpClient client, SupplierInput input)
    {
        using var response = await client.PostAsJsonAsync(Url, input, Token);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SupplierModel>(Token))!;
    }

    private static async Task AssertWritesRejected(HttpClient client, string url, Guid id, object input, HttpStatusCode status)
    {
        using var create = await client.PostAsJsonAsync(url, input, Token);
        using var edit = await client.PutAsJsonAsync($"{url}/{id}", input, Token);
        using var delete = await client.DeleteAsync($"{url}/{id}", Token);
        Assert.Equal(status, create.StatusCode);
        Assert.Equal(status, edit.StatusCode);
        Assert.Equal(status, delete.StatusCode);
    }

    [Fact]
    public async Task SupplierGrantIsIndependentOfChannelsAndRevocationAppliesToContactsImmediately()
    {
        using var anonymous = factory.CreateClient();
        using var unauthorized = await anonymous.GetAsync(Url, Token);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthorized.StatusCode);
        using var admin = await Admin();
        var (employee, user, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using var client = employee;
        const string roles = "/api/admin/roles";
        var grant = new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.SuppliersAccess } };
        using var created = await admin.PostAsJsonAsync(roles, grant, Token);
        created.EnsureSuccessStatusCode();
        var role = (await created.Content.ReadFromJsonAsync<BusinessRoleModel>(Token))!;
        using var assigned = await admin.PutAsync($"{roles}/users/{user.Id}/{role.Id}", null, Token);
        assigned.EnsureSuccessStatusCode();
        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile", IntegrationTestClient.JsonOptions, Token);
        Assert.Equal(["suppliers.access"], profile!.Permissions);
        using var channels = await client.GetAsync("/api/channels", Token);
        Assert.Equal(HttpStatusCode.Forbidden, channels.StatusCode);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", (await List(client)).RequestToken);
        var input = new SupplierInput($"供货商{Guid.NewGuid():N}");
        var supplier = await Create(client, input);
        var url = $"{Url}/{supplier.Id}/contacts";
        using var anonymousContacts = await anonymous.GetAsync(url, Token);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousContacts.StatusCode);
        var person = new CustomerContactInput("商务", ["020-88888888"]);
        using var added = await client.PostAsJsonAsync(url, person, Token);
        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        var contact = Assert.Single((await client.GetFromJsonAsync<SupplierContactsModel>(url, Token))!.Items);

        using var changed = await admin.PutAsJsonAsync($"{roles}/{role.Id}",
            grant with { permissions = new[] { PermissionCatalog.ChannelsAccess } }, Token);
        changed.EnsureSuccessStatusCode();
        using var denied = await client.GetAsync(Url, Token);
        using var deniedContacts = await client.GetAsync(url, Token);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, deniedContacts.StatusCode);
        await AssertWritesRejected(client, Url, supplier.Id, input, HttpStatusCode.Forbidden);
        await AssertWritesRejected(client, url, contact.Id, person, HttpStatusCode.Forbidden);

        admin.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        await AssertWritesRejected(admin, Url, supplier.Id, input, HttpStatusCode.BadRequest);
        await AssertWritesRejected(admin, url, contact.Id, person, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task DirectoryNormalizesFieldsEnforcesUniquenessAndPagesLiteralMatchesInCreationOrder()
    {
        using var client = await Admin();
        var prefix = $"Acme{Guid.NewGuid():N}";
        var name = prefix + "集团";
        var first = await Create(client, new($" {name} ", " 光纤\n跳线 ", " 地址 ", " 备注 ",
            " 010-12345678 ", " Info@example.org ", " https://example.org "));
        Assert.Equal(new SupplierModel(first.Id, name, "光纤\n跳线", "地址", "备注",
            "010-12345678", "Info@example.org", "https://example.org"), first);
        var second = await Create(client, new($"乙{Guid.NewGuid():N}", $"产品{prefix}%_\\光模块"));
        await Create(client, new($"丙{Guid.NewGuid():N}", Address: prefix, Notes: prefix));
        var duplicate = new SupplierInput($"  {name} ");
        using var conflict = await client.PostAsJsonAsync(Url, duplicate, Token);
        using var rename = await client.PutAsJsonAsync($"{Url}/{second.Id}", duplicate, Token);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal(409, (await conflict.Content.ReadFromJsonAsync<RequestResponse>(Token))!.Status);
        Assert.Equal(HttpStatusCode.Conflict, rename.StatusCode);
        var url = $"{Url}/{first.Id}";
        using var edit = await client.PutAsJsonAsync(url, new { fullName = $" {name}新 ", supplyScope = " \t", address = "",
            phone = " ", email = " contact@example.org " }, Token);
        Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
        var updated = new SupplierModel(first.Id, name + "新", null, null, null, null, "contact@example.org", null);
        Assert.Equal(updated, await edit.Content.ReadFromJsonAsync<SupplierModel>(Token));
        var query = $"?search={prefix.ToLowerInvariant()}";
        var page = await List(client, query + "&pageSize=1");
        Assert.Equal(2, page.Total);
        Assert.Equal(second, Assert.Single(page.Items));
        Assert.Equal(updated, Assert.Single((await List(client, query + "&pageSize=1&page=2")).Items));
        Assert.Equal(second, Assert.Single((await List(client, query + "%25_%5C")).Items));
        Assert.Empty((await List(client, query + "_")).Items);
        var beyond = await List(client, query + "&pageSize=1&page=3");
        Assert.Equal(2, beyond.Total);
        Assert.Empty(beyond.Items);
        using var deleted = await client.DeleteAsync(url, Token);
        using var repeated = await client.DeleteAsync(url, Token);
        using var missing = await client.PutAsJsonAsync(url, duplicate, Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
    }

    [Fact]
    public async Task InvalidFieldsAndPageBoundsAreRejectedBeforeWriting()
    {
        using var client = await Admin();
        var prefix = Guid.NewGuid().ToString("N");
        var text = new string('字', 2000);
        var input = new SupplierInput(prefix.PadRight(200, '名'), text[..1000], text[..500], text,
            new string('1', 100), "info@" + new string('a', 245) + ".org", "https://example.org/" + text[..480]);
        var supplier = await Create(client, input);
        object[] invalid = [new { supplyScope = "设备" }, input with { FullName = " \t" },
            input with { FullName = input.FullName + "字" }, input with { SupplyScope = text[..1001] },
            input with { Phone = text[..101] }, input with { Email = text[..255] }, input with { Website = text[..501] },
            input with { Address = text[..501] }, input with { Notes = text + "字" }, input with { Notes = "空\0字符" }];
        foreach (var body in invalid)
        {
            using var create = await client.PostAsJsonAsync(Url, body, Token);
            using var edit = await client.PutAsJsonAsync($"{Url}/{supplier.Id}", body, Token);
            Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
        }
        foreach (var query in new[] { "page=0", "page=1000001", "pageSize=0", "pageSize=101", "search=%00" })
        {
            using var response = await client.GetAsync($"{Url}?{query}", Token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }
        Assert.Equal(supplier, Assert.Single((await List(client, $"?search={prefix}")).Items));
    }

    [Fact]
    public async Task ContactWritesUseRouteOwnershipSharedValidationAndFullReplacement()
    {
        using var client = await Admin();
        var supplier = await Create(client, new($"甲{Guid.NewGuid():N}"));
        var other = await Create(client, new($"乙{Guid.NewGuid():N}"));
        var url = $"{Url}/{supplier.Id}/contacts";
        var list = (await client.GetFromJsonAsync<SupplierContactsModel>(url, Token))!;
        Assert.Empty(list.Items);
        client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", list.RequestToken);
        var input = new { supplierId = other.Id, name = " 张宁 ", phones = new[] { " 020-88888888 " },
            emails = new[] { " Sales@example.org " }, position = "经理", gender = "female", isEmployed = false, attitude = " 支持 " };
        using var added = await client.PostAsJsonAsync(url, input, Token);
        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        var json = await added.Content.ReadFromJsonAsync<JsonElement>(Token);
        Assert.Equal(["attitude", "emails", "gender", "id", "isEmployed", "name", "notes", "phones", "position", "salutation", "supplierId"],
            json.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal));
        var contact = json.Deserialize<SupplierContactModel>(JsonSerializerOptions.Web)!;
        Assert.Equal(supplier.Id, contact.SupplierId);
        Assert.Equal("张宁", contact.Name);
        Assert.Equal(["020-88888888"], contact.Phones);
        Assert.Equal(["Sales@example.org"], contact.Emails);
        Assert.Equal("支持", contact.Attitude);
        var wrong = $"{Url}/{other.Id}/contacts/{contact.Id}";
        using var editOther = await client.PutAsJsonAsync(wrong, input with { name = "越权" }, Token);
        using var deleteOther = await client.DeleteAsync(wrong, Token);
        Assert.Equal(HttpStatusCode.NotFound, editOther.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, deleteOther.StatusCode);
        var item = $"{url}/{contact.Id}";
        using var invalid = await client.PutAsJsonAsync(item, input with { emails = new[] { "a@b.c", " A@B.C " } }, Token);
        using var blankPhone = await client.PostAsJsonAsync(url, input with { phones = [" "] }, Token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, blankPhone.StatusCode);
        Assert.Equivalent(contact, Assert.Single((await client.GetFromJsonAsync<SupplierContactsModel>(url, Token))!.Items), strict: true);
        using var edit = await client.PutAsJsonAsync(item, new CustomerContactInput("李工", []), Token);
        Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
        var updated = (await edit.Content.ReadFromJsonAsync<SupplierContactModel>(Token))!;
        Assert.Equal("李工", updated.Name);
        Assert.Empty(updated.Phones);
        Assert.Empty(updated.Emails);
        Assert.Null(updated.Gender);
        Assert.Null(updated.IsEmployed);
        Assert.Null(updated.Attitude);
        Assert.Null(updated.Position);
        using var delete = await client.DeleteAsync(item, Token);
        using var repeated = await client.DeleteAsync(item, Token);
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
    }

    [Fact]
    public async Task ContactPagesAreStableAndParentDeletionCascadesOnlyWithinTheSupplier()
    {
        using var client = await Admin();
        var supplier = await Create(client, new($"甲{Guid.NewGuid():N}"));
        var other = await Create(client, new($"乙{Guid.NewGuid():N}"));
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTimeOffset.UtcNow;
        var contacts = Enumerable.Range(1, 31).Select(i => new SupplierContact
        {
            SupplierId = supplier.Id, Name = $"联系人{i}", Phones = ["020-88888888"], CreatedAt = now
        }).OrderByDescending(c => c.Id).ToArray();
        contacts[0].CreatedAt = now.AddDays(-1);
        db.SupplierContacts.AddRange(contacts);
        db.SupplierContacts.Add(new SupplierContact { SupplierId = other.Id, Name = "保留", Phones = ["020-88888888"] });
        await db.SaveChangesAsync(Token);
        var url = $"{Url}/{supplier.Id}/contacts";
        var first = (await client.GetFromJsonAsync<SupplierContactsModel>(url, Token))!;
        var last = (await client.GetFromJsonAsync<SupplierContactsModel>(url + "?page=2", Token))!;
        Assert.Equal(30, first.Items.Length);
        Assert.Single(last.Items);
        Assert.Equal(2, last.Page);
        Assert.Equal(31, last.Total);
        Assert.Equal(contacts.OrderBy(c => c.CreatedAt).ThenBy(c => c.Id).Select(c => c.Id),
            first.Items.Concat(last.Items).Select(c => c.Id));
        using var invalid = await client.GetAsync(url + "?page=0", Token);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var deleted = await client.DeleteAsync($"{Url}/{supplier.Id}", Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        using var missing = await client.GetAsync(url, Token);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        await AssertWritesRejected(client, url, contacts[0].Id, new CustomerContactInput("已删除", ["020-88888888"]), HttpStatusCode.NotFound);
        Assert.False(await db.SupplierContacts.AnyAsync(c => c.SupplierId == supplier.Id, Token));
        Assert.True(await db.SupplierContacts.AnyAsync(c => c.SupplierId == other.Id, Token));
    }

    [Fact]
    public async Task DatabaseRejectsBlankNamesAndInvalidOrOrphanedContacts()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(Token);
        var supplier = new Supplier { FullName = $"供应商{Guid.NewGuid():N}" };
        db.Suppliers.Add(supplier);
        await db.SaveChangesAsync(Token);
        async Task Reject(object entity, string constraint)
        {
            db.Add(entity);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(Token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(entity).State = EntityState.Detached;
        }
        await Reject(new Supplier { FullName = " \t" }, "CK_Suppliers_FullName");
        await Reject(new Supplier { FullName = supplier.FullName }, "IX_Suppliers_FullName");
        await Reject(new SupplierContact { SupplierId = supplier.Id, Name = "电话过多",
            Phones = Enumerable.Range(0, 11).Select(i => $"138001380{i:00}").ToArray() }, "CK_SupplierContacts_Phones");
        await Reject(new SupplierContact { SupplierId = Guid.NewGuid(), Name = "无归属", Phones = ["020-88888888"] },
            "FK_SupplierContacts_Suppliers_SupplierId");
    }
}
