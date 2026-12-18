using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed partial class CustomerModulesTests(WebApplicationTestFactory factory)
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
    public async Task CustomerCountsOnlyIncludeThisCustomerAndHideProjectsWithoutPermission()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}";
            using var contact = await client.PostAsJsonAsync(url + "/contacts",
                new CustomerContactInput("本客户联系人", ["13800138000"]), token);
            contact.EnsureSuccessStatusCode();
            using var entry = await client.PostAsJsonAsync(url + "/follow-ups",
                new { date = "2026-05-18", content = "首次沟通", followUpType = "opportunitySource" }, token);
            entry.EnsureSuccessStatusCode();
            var details = (await client.GetFromJsonAsync<CustomerDetailsModel>(url, token))!;
            Assert.Equal(new CustomerRecordCounts(1, null, 0, 1), details.Counts);
            var (admin, _, _) = await IntegrationTestClient.CreateUserClientAsync(factory, Role.Admin);
            using (admin)
                Assert.Equal(new CustomerRecordCounts(1, 0, 0, 1),
                    (await admin.GetFromJsonAsync<CustomerDetailsModel>(url, token))!.Counts);
        }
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
            using var response = await client.PostAsJsonAsync(url, new
            {
                name = "  张三  ", phones = new[] { " +86 13800138000 ", "020-88888888" },
                salutation = "黎工", position = "经理", notes = "跟进采购", gender = "female", isEmployed = false,
                emails = new[] { "  Zhang.San+Work@Sub-Domain.Example\t", "a@b.c" }, attitude = "  积极跟进\n愿意试用  "
            }, token);
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var contact = (await response.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
            Assert.Equal("张三", contact.Name);
            Assert.Equal(customer.Id, contact.CustomerId);
            Assert.Equal(new[] { "+86 13800138000", "020-88888888" }, contact.Phones);
            Assert.Equal("黎工", contact.Salutation);
            Assert.Equal("female", contact.Gender);
            Assert.False(contact.IsEmployed);
            Assert.Equal(["Zhang.San+Work@Sub-Domain.Example", "a@b.c"], contact.Emails);
            Assert.Equal("积极跟进\n愿意试用", contact.Attitude);
            var (otherClient, other) = await Setup();
            using (otherClient)
            {
                using var wrongUpdate = await otherClient.PutAsJsonAsync($"/api/customers/{other.Id}/contacts/{contact.Id}", new CustomerContactInput("错误修改", ["13800138000"]), token);
                using var wrongDelete = await otherClient.DeleteAsync($"/api/customers/{other.Id}/contacts/{contact.Id}", token);
                Assert.Equal(HttpStatusCode.NotFound, wrongUpdate.StatusCode);
                Assert.Equal(HttpStatusCode.NotFound, wrongDelete.StatusCode);
            }
            var maxEmail = $"{new string('a', 150)}@{new string('b', 100)}.co";
            var emails = Enumerable.Range(1, 9).Select(i => $"user{i}@example.org").Append(maxEmail).ToArray();
            var attitude = new string('好', 1000);
            using var edit = await client.PutAsJsonAsync($"{url}/{contact.Id}", new
            {
                name = "张三更新", phones = new[] { "13900139000" }, salutation = " ", notes = "新备注",
                gender = "male", isEmployed = true, emails = emails.Select(email => $" {email} "), attitude = $" {attitude} "
            }, token);
            Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
            var edited = (await edit.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
            Assert.Equal(new[] { "13900139000" }, edited.Phones);
            Assert.Null(edited.Salutation);
            Assert.Equal("新备注", edited.Notes);
            var list = (await client.GetFromJsonAsync<CustomerContactsModel>(url, token))!;
            Assert.Equal(1, list.Total);
            foreach (var saved in new[] { edited, Assert.Single(list.Items) })
            {
                Assert.Equal("male", saved.Gender);
                Assert.True(saved.IsEmployed);
                Assert.Equal(emails, saved.Emails);
                Assert.Equal(attitude, saved.Attitude);
            }
            using var deleted = await client.DeleteAsync($"{url}/{contact.Id}", token);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
            using var missing = await client.DeleteAsync($"{url}/{contact.Id}", token);
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task LegacyRequestsPreserveOptionalContactFieldsUntilExplicitlyCleared(bool useEmptyArray)
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}/contacts";
            var legacy = new { name = "原联系人", phones = new[] { "13800138000" } };
            using var created = await client.PostAsJsonAsync(url, legacy, token);
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var json = await created.Content.ReadFromJsonAsync<JsonElement>(token);
            Assert.Equal(JsonValueKind.Null, json.GetProperty("gender").ValueKind);
            Assert.Equal(JsonValueKind.Null, json.GetProperty("isEmployed").ValueKind);
            Assert.Empty(json.GetProperty("emails").EnumerateArray());
            Assert.Equal(JsonValueKind.Null, json.GetProperty("attitude").ValueKind);
            var editUrl = $"{url}/{json.GetProperty("id").GetGuid()}";
            var input = new CustomerContactInput(legacy.name, legacy.phones)
            {
                Gender = "female", IsEmployed = false, Emails = ["User@example.org"], Attitude = "支持"
            };
            using var populated = await client.PutAsJsonAsync(editUrl, input, token);
            populated.EnsureSuccessStatusCode();
            using var renamed = await client.PutAsJsonAsync(editUrl, legacy with { name = "新姓名" }, token);
            renamed.EnsureSuccessStatusCode();
            var preserved = (await renamed.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
            Assert.Equal("新姓名", preserved.Name);
            Assert.Equal("female", preserved.Gender);
            Assert.False(preserved.IsEmployed);
            Assert.Equal(["User@example.org"], preserved.Emails);
            Assert.Equal("支持", preserved.Attitude);

            using var cleared = await client.PutAsJsonAsync(editUrl, new
            {
                legacy.name, legacy.phones, gender = (string?)null, isEmployed = (bool?)null,
                emails = useEmptyArray ? Array.Empty<string>() : null, attitude = useEmptyArray ? " \t " : null
            }, token);
            cleared.EnsureSuccessStatusCode();
            var stored = Assert.Single((await client.GetFromJsonAsync<CustomerContactsModel>(url, token))!.Items);
            Assert.Null(stored.Gender);
            Assert.Null(stored.IsEmployed);
            Assert.Empty(stored.Emails);
            Assert.Null(stored.Attitude);
        }
    }

    [Fact]
    public async Task InvalidContactFieldsDoNotCreateOrOverwriteContacts()
    {
        var token = TestContext.Current.CancellationToken;
        var (client, customer) = await Setup();
        using (client)
        {
            var url = $"/api/customers/{customer.Id}/contacts";
            var input = new { name = "原联系人", phones = new[] { "13800138000" }, gender = "male", emails = new[] { "A@b.c" }, attitude = "支持" };
            using var created = await client.PostAsJsonAsync(url, input, token);
            created.EnsureSuccessStatusCode();
            var contact = (await created.Content.ReadFromJsonAsync<CustomerContactModel>(token))!;
            foreach (var invalid in new[]
            {
                input with { gender = "" }, input with { gender = "Male" }, input with { gender = "other" },
                input with { attitude = new string('好', 1001) },
                input with { emails = ["A@b.c", " a@B.C "] },
                input with { emails = Enumerable.Range(1, 11).Select(i => $"u{i}@example.org").ToArray() }
            })
            {
                using var response = await client.PostAsJsonAsync(url, invalid, token);
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            }
            using var wrongType = await client.PostAsJsonAsync(url, new { input.name, input.phones, isEmployed = "false" }, token);
            Assert.Equal(HttpStatusCode.BadRequest, wrongType.StatusCode);
            foreach (var address in new[]
            {
                null, "", " \t ", "@b.c", "a@b", "a@@b.c", "a b@c.d", "张三 <a@b.c>", "<a@b.c>", "a,b@c.d",
                ".a@b.c", "a.@b.c", "a..b@c.d", "a@.b.c", "a@b..c", "a@b.c.", "a@b-.c", "a@-b.c", "a@b_c.d",
                new string('x', 251) + "@b.c"
            })
            {
                using var response = await client.PutAsJsonAsync($"{url}/{contact.Id}",
                    input with { name = "不应写入", emails = ["other@example.org", address!] }, token);
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            }
            var stored = Assert.Single((await client.GetFromJsonAsync<CustomerContactsModel>(url, token))!.Items);
            Assert.Equal(input.name, stored.Name);
            Assert.Equal(input.emails, stored.Emails);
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
                new CustomerContactInput($"联系人{i}", ["13800138000"]) { Emails = ["shared@example.org"] }, token)));
            foreach (var response in responses) { Assert.Equal(HttpStatusCode.Created, response.StatusCode); response.Dispose(); }
            var list = (await client.GetFromJsonAsync<CustomerContactsModel>(url, token))!;
            Assert.Equal(2, list.Total);
            Assert.All(list.Items, c =>
            {
                Assert.Equal(["13800138000"], c.Phones);
                Assert.Equal(["shared@example.org"], c.Emails);
            });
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

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task StartupMigratesLegacyContactAddressesOnceAndEnforcesConstraintsInTheUpgradedSchema(bool hasArrays)
    {
        var token = TestContext.Current.CancellationToken;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        var customerId = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"""
            CREATE SCHEMA contact_upgrade_test;
            SET LOCAL search_path TO contact_upgrade_test, pg_catalog;
            CREATE TABLE "Customers" ("Id" uuid PRIMARY KEY, "FullName" text NOT NULL);
            INSERT INTO "Customers" VALUES ({customerId}, '原客户');
            CREATE TABLE "CustomerContacts" (
                "Id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "CustomerId" uuid REFERENCES "Customers" ("Id"),
                "Name" text NOT NULL, "Phone" text, "Email" text, "Position" text, "Notes" text, "CreatedAt" timestamptz DEFAULT now()
            );
            INSERT INTO "CustomerContacts" ("CustomerId", "Name", "Phone", "Email", "Notes") VALUES
                ({customerId}, '甲', ' 13800138000 ', E'  User@Example.org\t', '保留备注'),
                ({customerId}, '乙', '13900139000', E'  \t ', NULL),
                ({customerId}, '丙', NULL, 'NoPhone@Example.org', NULL),
                ({customerId}, '丁', '13600136000', NULL, NULL);
            """, token);
        if (hasArrays)
        {
            // A partially upgraded table may still have the single email alongside newer addresses.
            await db.Database.ExecuteSqlRawAsync("""
                ALTER TABLE "CustomerContacts" ADD COLUMN "Phones" text[] NOT NULL DEFAULT ARRAY[]::text[],
                    ADD COLUMN "Emails" text[] NOT NULL DEFAULT ARRAY[]::text[];
                UPDATE "CustomerContacts" SET "Phones" = ARRAY[btrim("Phone")] WHERE "Phone" IS NOT NULL;
                UPDATE "CustomerContacts" SET "Emails" = ARRAY['user@example.org'] WHERE "Name" = '甲';
                UPDATE "CustomerContacts" SET "Emails" = ARRAY['New@Example.org'] WHERE "Name" = '丙';
                ALTER TABLE "CustomerContacts" DROP COLUMN "Phone", ADD CONSTRAINT "CK_CustomerContacts_Phones"
                    CHECK (cardinality("Phones") BETWEEN 1 AND 10 AND array_position("Phones", NULL) IS NULL) NOT VALID;
                """, token);
        }
        await CustomerContactSchema.EnsureAsync(db);
        var contacts = await db.CustomerContacts.ToDictionaryAsync(c => c.Name, token);
        Assert.Equal(4, contacts.Count);
        Assert.Equal(["13800138000"], contacts["甲"].Phones);
        Assert.Equal([hasArrays ? "user@example.org" : "User@Example.org"], contacts["甲"].Emails);
        Assert.Equal("保留备注", contacts["甲"].Notes);
        Assert.Empty(contacts["乙"].Emails);
        Assert.Empty(contacts["丙"].Phones);
        string[] noPhoneEmails = hasArrays ? ["New@Example.org", "NoPhone@Example.org"] : ["NoPhone@Example.org"];
        Assert.Equal(noPhoneEmails, contacts["丙"].Emails);
        Assert.Empty(contacts["丁"].Emails);
        contacts["甲"].Emails = [];
        contacts["乙"].IsEmployed = false;
        await db.SaveChangesAsync(token);
        await CustomerContactSchema.EnsureAsync(db);
        var restarted = await db.CustomerContacts.AsNoTracking().ToDictionaryAsync(c => c.Name, token);
        Assert.Empty(restarted["甲"].Emails);
        Assert.False(restarted["乙"].IsEmployed);
        Assert.Equal(noPhoneEmails, restarted["丙"].Emails);
        Assert.Equal("原客户", await db.Customers.Select(c => c.FullName).SingleAsync(token));

        async Task CheckConstraint(CustomerContact invalid, string constraint)
        {
            db.CustomerContacts.Add(invalid);
            var error = await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync(token));
            Assert.Equal(constraint, Assert.IsType<PostgresException>(error.InnerException).ConstraintName);
            db.Entry(invalid).State = EntityState.Detached;
        }
        await CheckConstraint(new() { CustomerId = customerId, Name = "无电话" }, "CK_CustomerContacts_Phones");
        await CheckConstraint(new() { CustomerId = customerId, Name = "性别", Phones = ["13800138000"], Gender = "other" }, "CK_CustomerContacts_Gender");
        await CheckConstraint(new() { CustomerId = customerId, Name = "邮箱", Phones = ["13800138000"],
            Emails = Enumerable.Range(1, 11).Select(i => $"u{i}@example.org").ToArray() }, "CK_CustomerContacts_Emails");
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
