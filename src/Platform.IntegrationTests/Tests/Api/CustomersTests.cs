using System.Net;
using System.Net.Http.Json;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class CustomersTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task CustomersRequireLoginAndCsrf()
    {
        var token = TestContext.Current.CancellationToken;
        using var anonymous = factory.CreateClient();
        using var denied = await anonymous.GetAsync("/api/customers", token);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (client)
        {
            using var response = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel("客户", null), token);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            using var edit = await client.PutAsJsonAsync($"/api/customers/{Guid.NewGuid()}", new CreateCustomerModel("客户", null), token);
            using var delete = await client.DeleteAsync($"/api/customers/{Guid.NewGuid()}", token);
            Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, delete.StatusCode);
        }
    }

    [Fact]
    public async Task EditAndDeletePersistChangesAndReportMissingCustomers()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (client)
        {
            var initial = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", initial.RequestToken);
            var original = $"编辑测试{Guid.NewGuid():N}";
            using var created = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel(original, "原简称", "revoked"), token);
            var customer = (await created.Content.ReadFromJsonAsync<CustomerModel>(token))!;
            var url = $"/api/customers/{customer.Id}";
            using var edited = await client.PutAsJsonAsync(url, new CreateCustomerModel($"  {original}更新  ", "  ", "normal"), token);
            Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
            var updated = (await edited.Content.ReadFromJsonAsync<CustomerModel>(token))!;
            Assert.Equal(customer.Id, updated.Id);
            Assert.Equal($"{original}更新", updated.FullName);
            Assert.Null(updated.ShortName);
            Assert.Equal("normal", updated.RegistrationStatus);
            var list = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            Assert.Contains(list.Items, c => c.Id == customer.Id && c.FullName == updated.FullName && c.ShortName == null);
            using var deleted = await client.DeleteAsync(url, token);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
            using var repeated = await client.DeleteAsync(url, token);
            Assert.Equal(HttpStatusCode.NotFound, repeated.StatusCode);
            using var gone = await client.PutAsJsonAsync(url, new CreateCustomerModel(original, null), token);
            Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);
            var after = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            Assert.Equal(initial.Total, after.Total);
            Assert.DoesNotContain(after.Items, c => c.Id == customer.Id);
        }
    }

    [Fact]
    public async Task CompanyFieldsRoundTripThroughBothEditorsAndRejectInvalidValues()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (client)
        {
            var list = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", list.RequestToken);
            var input = new CreateCustomerModel($"档案{Guid.NewGuid():N}", "简称", CreditCode: " 001A ",
                Industry: " 制造业 ", Address: " 东区 ", Notes: " 第一行\n第二行 ");
            using var created = await client.PostAsJsonAsync("/api/customers", input, token);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var customer = (await created.Content.ReadFromJsonAsync<CustomerModel>(token))!;
            var url = $"/api/customers/{customer.Id}";
            Assert.Equal(("001A", "制造业", "东区", "第一行\n第二行"),
                (customer.CreditCode, customer.Industry, customer.Address, customer.Notes));
            Assert.Equal(customer, (await client.GetFromJsonAsync<CustomerDetailsModel>(url, token))!.Customer);

            var text = new string('字', 2000);
            var basic = new CustomerBaseInput(input.FullName, customer.RegistrationStatus, text[..64], text[..200], text[..500], text);
            using var edited = await client.PutAsJsonAsync(url + "/base", basic, token);
            var expected = customer with { CreditCode = basic.CreditCode, Industry = basic.Industry, Address = basic.Address, Notes = text };
            Assert.Equal(expected, await edited.Content.ReadFromJsonAsync<CustomerModel>(token));
            foreach (var invalid in new[] { basic with { CreditCode = text[..65] }, basic with { Industry = text[..201] },
                basic with { Address = text[..501] }, basic with { Notes = text + "字" }, basic with { Notes = "空\0字符" } })
            {
                using var add = await client.PostAsJsonAsync("/api/customers", invalid, token);
                using var edit = await client.PutAsJsonAsync(url + "/base", invalid, token);
                Assert.Equal(HttpStatusCode.BadRequest, add.StatusCode);
                Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
            }
            Assert.Equal(expected, (await client.GetFromJsonAsync<CustomerDetailsModel>(url, token))!.Customer);
            using var cleared = await client.PutAsJsonAsync(url, input with { CreditCode = " ", Industry = null, Address = "", Notes = "\t" }, token);
            cleared.EnsureSuccessStatusCode();
            Assert.Equal(customer with { CreditCode = null, Industry = null, Address = null, Notes = null },
                (await client.GetFromJsonAsync<CustomerDetailsModel>(url, token))!.Customer);
        }
    }

    [Fact]
    public async Task EditRejectsDuplicatesAndInvalidInputWithoutChangingTheCustomer()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using (client)
        {
            var initial = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", initial.RequestToken);
            var prefix = Guid.NewGuid().ToString("N");
            using var first = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel(prefix + "A", null), token);
            using var second = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel(prefix + "B", null), token);
            var customer = (await second.Content.ReadFromJsonAsync<CustomerModel>(token))!;
            var url = $"/api/customers/{customer.Id}";
            using var duplicate = await client.PutAsJsonAsync(url, new CreateCustomerModel(prefix + "A", null), token);
            Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
            foreach (var input in new[] {
                new CreateCustomerModel("   ", null),
                new CreateCustomerModel(new string('a', 201), null),
                new CreateCustomerModel(prefix + "B", new string('a', 101)),
                new CreateCustomerModel(prefix + "B", null, "invalid") })
            {
                using var invalid = await client.PutAsJsonAsync(url, input, token);
                Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
            }
            var after = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            Assert.Contains(after.Items, c => c.Id == customer.Id && c.FullName == prefix + "B");
        }
    }

    [Fact]
    public async Task CreateNormalizesNamesPersistsStatusAndRejectsConcurrentDuplicates()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (client)
        {
            var initial = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", initial.RequestToken);
            var name = $"测试客户{Guid.NewGuid():N}";
            var input = new CreateCustomerModel($"  {name}  ", "  客户简称  ", "revoked");
            var responses = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ => client.PostAsJsonAsync("/api/customers", input, token)));
            Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Created);
            Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Conflict);
            var created = (await responses.Single(r => r.StatusCode == HttpStatusCode.Created).Content.ReadFromJsonAsync<CustomerModel>(token))!;
            Assert.Equal(name, created.FullName);
            Assert.Equal("客户简称", created.ShortName);
            Assert.Equal("revoked", created.RegistrationStatus);
            var list = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            Assert.Contains(list.Items, c => c.Id == created.Id && c.FullName == name);
            foreach (var response in responses) response.Dispose();
        }
    }

    [Fact]
    public async Task ExistingCustomersArePagedWithoutOverlappingRows()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using (client)
        {
            var initial = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", initial.RequestToken);
            var prefix = Guid.NewGuid().ToString("N");
            for (var i = 0; i < 31; i++)
            {
                using var created = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"分页客户{prefix}-{i}", null), token);
                Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            }
            var first = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers?page=1", token))!;
            var second = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers?page=2", token))!;
            Assert.Equal(initial.Total + 31, first.Total);
            Assert.Equal(30, first.Items.Length);
            Assert.NotEmpty(second.Items);
            Assert.Empty(first.Items.Select(c => c.Id).Intersect(second.Items.Select(c => c.Id)));
        }
    }

    [Fact]
    public async Task ListFiltersBeforePagingAndCountsOnlyEachCustomersContacts()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.User);
        using (client)
        {
            var initial = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", initial.RequestToken);
            var prefix = $"Acme{Guid.NewGuid():N}";
            using var create = await client.PostAsJsonAsync("/api/customers", new { fullName = prefix + "集团", registrationStatus = "normal" }, token);
            var customer = (await create.Content.ReadFromJsonAsync<CustomerModel>(token))!;
            Assert.Null(customer.ShortName);
            using var contact = await client.PostAsJsonAsync($"/api/customers/{customer.Id}/contacts",
                new CustomerContactInput("林工", ["13700000000", "010-12345678"]), token);
            contact.EnsureSuccessStatusCode();
            using var other = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel(
                $"独立客户{Guid.NewGuid():N}", prefix + "%_分部", "abnormal"), token);
            other.EnsureSuccessStatusCode();
            var url = $"/api/customers?search={prefix.ToLowerInvariant()}";
            var both = (await client.GetFromJsonAsync<CustomerListModel>(url, token))!;
            Assert.Equal(2, both.Total);
            Assert.Contains(both.Items, c => c.Id == customer.Id && c.ContactCount == 1);
            var alias = (await client.GetFromJsonAsync<CustomerListModel>(url + "%25_&status=abnormal", token))!;
            Assert.Equal(0, Assert.Single(alias.Items).ContactCount);
            var noMatch = (await client.GetFromJsonAsync<CustomerListModel>(url + "%25_&status=normal", token))!;
            Assert.Equal(0, noMatch.Total);
            Assert.Empty(noMatch.Items);
            var next = (await client.GetFromJsonAsync<CustomerListModel>(url + "&status=normal&page=2", token))!;
            Assert.Equal(1, next.Total);
            Assert.Empty(next.Items);
            using var invalid = await client.GetAsync("/api/customers?status=invalid", token);
            Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        }
    }

    [Fact]
    public async Task RejectsInvalidInputAndAllowsOptionalShortName()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, _, _) = await IntegrationTestClient.CreateAdminClientAsync(factory);
        using (client)
        {
            var initial = (await client.GetFromJsonAsync<CustomerListModel>("/api/customers", token))!;
            client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", initial.RequestToken);
            foreach (var invalid in new[] {
                new CreateCustomerModel("   ", null),
                new CreateCustomerModel(new string('a', 201), null),
                new CreateCustomerModel("客户", new string('a', 101)),
                new CreateCustomerModel("客户", null, "unknown") })
            {
                using var response = await client.PostAsJsonAsync("/api/customers", invalid, token);
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            }
            using var created = await client.PostAsJsonAsync("/api/customers", new CreateCustomerModel($"客户{Guid.NewGuid():N}", "   "), token);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var customer = (await created.Content.ReadFromJsonAsync<CustomerModel>(token))!;
            Assert.Null(customer.ShortName);
            Assert.Equal("normal", customer.RegistrationStatus);
            using var invalidPage = await client.GetAsync("/api/customers?page=0", token);
            Assert.Equal(HttpStatusCode.BadRequest, invalidPage.StatusCode);
        }
    }
}
