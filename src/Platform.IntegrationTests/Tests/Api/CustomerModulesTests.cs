using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Models;
using Platform.Web.Models.Data;
using Platform.Web.Models.Request.Customers;
using Platform.Web.Utils;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class CustomerModulesTests(WebApplicationTestFactory factory)
{
    private async Task<(HttpClient Client, CustomerModel Customer)> Setup()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        var list = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", list.RequestToken);
        using var created = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"模块测试{Guid.NewGuid():N}", "原简称"), token);
        created.EnsureSuccessStatusCode();
        return (client, (await created.Content.ReadFromJsonAsync<CustomerModel>(token))!);
    }

    [Fact]
    public async Task BaseAndAliasAreIndependentModules()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}";
            using var alias = await client.PutAsJsonAsync(url + "/alias", new CustomerAliasInput("  新简称  "), token);
            Assert.Equal(HttpStatusCode.NoContent, alias.StatusCode);
            using var basic = await client.PutAsJsonAsync(url + "/base", new CustomerBaseInput(customer.FullName, "revoked"), token);
            Assert.Equal(HttpStatusCode.OK, basic.StatusCode);
            var details = (await client.GetFromJsonAsync<CustomerDetailsModel>(url, token))!;
            Assert.Equal("新简称", details.Customer.ShortName);
            Assert.Equal("revoked", details.Customer.RegistrationStatus);
            using var cleared = await client.PutAsJsonAsync(url + "/alias", new CustomerAliasInput("   "), token);
            Assert.Equal(HttpStatusCode.NoContent, cleared.StatusCode);
            Assert.Null((await client.GetFromJsonAsync<CustomerDetailsModel>(url, token))!.Customer.ShortName);
            using var longAlias = await client.PutAsJsonAsync(url + "/alias", new CustomerAliasInput(new string('a', 101)), token);
            Assert.Equal(HttpStatusCode.BadRequest, longAlias.StatusCode);
            await using var scope = factory.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Null(db.Model.FindEntityType(typeof(Customer))!.FindProperty("ShortName"));
            Assert.False(await db.CustomerAliases.AnyAsync(a => a.CustomerId == customer.Id, token));
        }
    }

    [Fact]
    public async Task ContactsCanBeCreatedEditedDeletedAndAreScopedToTheirCustomer()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}/contacts";
            using var response = await client.PostAsJsonAsync(url, new CustomerContactInput("  张三  ", [" +86 13800138000 ", "020-88888888"], "黎工", "经理", "跟进采购"), token);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var contact = (await response.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
            Assert.Equal("张三", contact.Name);
            Assert.Equal(customer.Id, contact.CustomerId);
            Assert.Equal(new[] { "+86 13800138000", "020-88888888" }, contact.Phones);
            Assert.Equal("黎工", contact.Salutation);
            var (otherClient, other) = await Setup();
            using (otherClient)
            {
                using var wrongUpdate = await otherClient.PutAsJsonAsync($"/api/customers/{other.Id}/contacts/{contact.Id}", new CustomerContactInput("错误修改", ["13800138000"]), token);
                using var wrongDelete = await otherClient.DeleteAsync($"/api/customers/{other.Id}/contacts/{contact.Id}", token);
                Assert.Equal(HttpStatusCode.NotFound, wrongUpdate.StatusCode);
                Assert.Equal(HttpStatusCode.NotFound, wrongDelete.StatusCode);
            }
            using var edit = await client.PutAsJsonAsync($"{url}/{contact.Id}", new CustomerContactInput("张三更新", ["13900139000"], Salutation: " ", Notes: "新备注"), token);
            Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
            var edited = (await edit.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
            Assert.Equal(new[] { "13900139000" }, edited.Phones);
            Assert.Null(edited.Salutation);
            Assert.Equal("新备注", edited.Notes);
            var list = (await client.GetFromJsonAsync<CustomerContactsModel>(url, token))!;
            Assert.Equal(1, list.Total);
            Assert.Single(list.Items);
            using var deleted = await client.DeleteAsync($"{url}/{contact.Id}", token);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
            using var missing = await client.DeleteAsync($"{url}/{contact.Id}", token);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }
    }

    [Fact]
    public async Task MultipleContactsArePeersAndCustomerDeletionCascades()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}/contacts";
            var responses = await Task.WhenAll(Enumerable.Range(0, 2).Select(i => client.PostAsJsonAsync(url,
                new CustomerContactInput($"联系人{i}", ["13800138000"]), token)));
            foreach (var response in responses) { Assert.Equal(HttpStatusCode.Created, response.StatusCode); response.Dispose(); }
            var list = (await client.GetFromJsonAsync<CustomerContactsModel>(url, token))!;
            Assert.Equal(2, list.Total);
            Assert.All(list.Items, c => Assert.Equal(new[] { "13800138000" }, c.Phones));
            Assert.Null(typeof(CustomerContactModel).GetProperty("IsPrimary"));
            Assert.Null(typeof(CustomerContactModel).GetProperty("Email"));
            using var deleted = await client.DeleteAsync($"/api/customers/{customer.Id}", token);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
            await using var scope = factory.Services.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.CustomerContacts.AnyAsync(c => c.CustomerId == customer.Id, token));
            Assert.False(await db.CustomerAliases.AnyAsync(c => c.CustomerId == customer.Id, token));
        }
    }

    [Fact]
    public async Task ContactValidationAndMutationAuthenticationAreEnforced()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}/contacts";
            foreach (var input in new[] {
                new CustomerContactInput("  ", ["13800138000"]),
                new CustomerContactInput(new string('a', 101), ["13800138000"]),
                new CustomerContactInput("姓名", []), new CustomerContactInput("姓名", [""]),
                new CustomerContactInput("姓名", ["invalid"]),
                new CustomerContactInput("姓名", ["13800138000", " 13800138000 "]),
                new CustomerContactInput("姓名", Enumerable.Range(0, 11).Select(i => $"138001380{i:00}").ToArray()),
                new CustomerContactInput("姓名", ["13800138000"], Salutation: new string('a', 101)),
                new CustomerContactInput("姓名", ["13800138000"], Notes: new string('a', 1001)) })
            {
                using var invalid = await client.PostAsJsonAsync(url, input, token);
                Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            }
            client.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
            using var noCsrf = await client.PostAsJsonAsync(url, new CustomerContactInput("姓名", ["13800138000"]), token);
            Assert.Equal(HttpStatusCode.BadRequest, noCsrf.StatusCode);
            using var anonymous = factory.CreateClient();
            using var denied = await anonymous.GetAsync(url, token);
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        }
    }
}
