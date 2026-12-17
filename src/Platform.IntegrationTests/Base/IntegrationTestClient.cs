using System.Net.Http.Json;
using System.Text.Json;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Serialization;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Base;

public static class IntegrationTestClient
{
    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        Converters = { new DateTimeOffsetJsonConverter(), new IPAddressJsonConverter() }
    };

    public static async Task<(HttpClient Client, TestDataSeeder.SeededUser User, string Password)> CreateUserClientAsync(
        WebApplicationTestFactory factory, Role role = Role.Admin, string? password = null)
    {
        password ??= "P@ssw0rd!123";
        var user = await TestDataSeeder.CreateUserAsync(factory.Services, TestDataSeeder.RandomName(), password,
            role: role, token: TestContext.Current.CancellationToken);
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/Account/LogIn",
            new LoginModel { UserName = user.UserName, Password = password }, JsonOptions,
            TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return (client, user, password);
    }

    public static Task<(HttpClient Client, TestDataSeeder.SeededUser User, string Password)> CreateAdminClientAsync(
        WebApplicationTestFactory factory) => CreateUserClientAsync(factory);

    public static async Task<T?> ReadJsonAsync<T>(this HttpContent content) =>
        await content.ReadFromJsonAsync<T>(JsonOptions, TestContext.Current.CancellationToken);
}

public sealed class TestArrayResponse<T>
{
    public T[] Data { get; set; } = [];
    public int Length { get; set; }
    public int Total { get; set; }
}
