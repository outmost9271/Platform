using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Primitives;
using Platform.ATrustLab;
using Platform.Web.Features.ATrust;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public sealed class ATrustBindingTests : IDisposable
{
    private const string Switch = "ATrust:ManageBindings";
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private readonly WebApplicationTestFactory _factory;
    private readonly IConfiguration _configuration;
    private readonly string? _original;

    public ATrustBindingTests(WebApplicationTestFactory factory)
    {
        _factory = factory;
        _configuration = factory.Services.GetRequiredService<IConfiguration>();
        _original = _configuration[Switch];
        _configuration[Switch] = "true";
    }

    public void Dispose() => _configuration[Switch] = _original;

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private sealed record Binding(Guid Id, string DirectoryName, string LoginName, bool Enabled, Guid Revision);

    private static string Url(Guid userId) => $"/api/admin/users/{userId}/atrust-bindings";

    private static async Task AddCsrf(HttpClient client)
    {
        var csrf = await client.GetFromJsonAsync<PasskeyAntiforgeryModel>("/api/passkey/token", Token);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf!.Token);
    }

    private static async Task Expect(HttpStatusCode status, Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.Equal(status, response.StatusCode);
    }

    private static async Task<Binding> Saved(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<Binding>(Token))!;
    }

    private static UserInfo PendingUser() => new()
    {
        UserName = TestDataSeeder.RandomName(), Role = Role.User, IsDisabled = true,
        EmailConfirmed = false, SecurityStamp = Guid.NewGuid().ToString()
    };

    [Fact]
    public async Task ManagementRequiresExplicitOptInAdminAndAntiforgeryAndRejectsNonBuiltInAdminTargets()
    {
        var (admin, actor, _) = await IntegrationTestClient.CreateAdminClientAsync(_factory);
        var (client, user, _) = await IntegrationTestClient.CreateUserClientAsync(_factory, Role.User);
        using var guest = _factory.CreateClient();
        var url = Url(user.Id);
        var input = new { directoryName = "Staff", loginName = "Alice" };
        var id = Guid.NewGuid();
        _configuration[Switch] = null;
        await Expect(HttpStatusCode.NotFound, guest.GetAsync(url, Token));
        _configuration[Switch] = "invalid";
        await Expect(HttpStatusCode.NotFound, admin.GetAsync(url, Token));
        _configuration[Switch] = "false";
        await Expect(HttpStatusCode.NotFound, admin.GetAsync(url, Token));
        await Expect(HttpStatusCode.NotFound, admin.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.NotFound, admin.PutAsync($"{url}/{id}", null, Token));
        await Expect(HttpStatusCode.NotFound, admin.DeleteAsync($"{url}/{id}", Token));

        _configuration[Switch] = "true";
        await Expect(HttpStatusCode.Unauthorized, guest.GetAsync(url, Token));
        await Expect(HttpStatusCode.Forbidden, client.GetAsync(url, Token));
        await AddCsrf(client);
        await Expect(HttpStatusCode.Forbidden, client.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.BadRequest, admin.PostAsJsonAsync(url, input, Token));
        await AddCsrf(admin);
        await Expect(HttpStatusCode.BadRequest, admin.GetAsync(Url(actor.Id), Token));
        await Expect(HttpStatusCode.BadRequest, admin.PostAsJsonAsync(Url(actor.Id), input, Token));
        await Expect(HttpStatusCode.BadRequest, admin.PutAsJsonAsync($"{Url(actor.Id)}/{id}",
            new { enabled = true, revision = Guid.NewGuid() }, Token));
        await Expect(HttpStatusCode.BadRequest, admin.DeleteAsync($"{Url(actor.Id)}/{id}?revision={Guid.NewGuid()}", Token));
        await Expect(HttpStatusCode.NotFound, admin.PostAsJsonAsync(Url(Guid.NewGuid()), input, Token));
        await Expect(HttpStatusCode.BadRequest, admin.PostAsJsonAsync(url,
            new { input.directoryName, input.loginName, userId = actor.Id }, Token));
        Assert.Empty((await admin.GetFromJsonAsync<Binding[]>(url, Token))!);
    }

    internal static async Task<ProfileUserInfoModel> LoginBuiltIn(HttpClient client)
    {
        // The development-only initializer creates this account in the test container.
        await Expect(HttpStatusCode.OK, client.PostAsJsonAsync("/api/Account/LogIn",
            new LoginModel { UserName = UserInfo.BuiltInAdministratorName, Password = "Admin@2022" }, Token));
        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>("/api/Account/Profile", Token);
        Assert.True(profile!.IsBuiltInAdministrator);
        Assert.True(profile.CanManageATrustBindings);
        Assert.False(profile.ATrustLogin);
        return profile;
    }

    [Fact]
    public async Task OnlyTheBuiltInAdministratorMayReadAndChangeItsOwnBindings()
    {
        using var self = _factory.CreateClient();
        var owner = await LoginBuiltIn(self);
        var (admin, other, _) = await IntegrationTestClient.CreateAdminClientAsync(_factory);
        await AddCsrf(admin);
        var url = Url(owner.UserId);
        var input = new { directoryName = "Staff", loginName = TestDataSeeder.RandomName() };
        await Expect(HttpStatusCode.BadRequest, self.PostAsJsonAsync(url, input, Token));
        await AddCsrf(self);
        await Expect(HttpStatusCode.BadRequest, self.PostAsJsonAsync(Url(other.Id), input, Token));
        var binding = await Saved(self.PostAsJsonAsync(url, input, Token));
        var second = await Saved(self.PostAsJsonAsync(url, new { directoryName = "West", input.loginName }, Token));
        await Expect(HttpStatusCode.Conflict, self.PostAsJsonAsync(url, input, Token));
        Assert.Equal(new[] { binding, second }, await self.GetFromJsonAsync<Binding[]>(url, Token));

        var item = $"{url}/{binding.Id}";
        var disable = new { enabled = false, binding.Revision };
        await Expect(HttpStatusCode.Forbidden, admin.GetAsync(url, Token));
        await Expect(HttpStatusCode.Forbidden, admin.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.Forbidden, admin.PutAsJsonAsync(item, disable, Token));
        await Expect(HttpStatusCode.Forbidden, admin.DeleteAsync($"{item}?revision={binding.Revision}", Token));
        await Expect(HttpStatusCode.BadRequest, admin.DeleteAsync($"/api/admin/users/{owner.UserId}/password", Token));
        await Expect(HttpStatusCode.BadRequest, admin.PutAsJsonAsync($"/api/admin/users/{owner.UserId}",
            new { email = "other@example.local" }, Token));

        var disabled = await Saved(self.PutAsJsonAsync(item, disable, Token));
        Assert.False(disabled.Enabled);
        await Expect(HttpStatusCode.Conflict, self.DeleteAsync($"{item}?revision={binding.Revision}", Token));
        await Expect(HttpStatusCode.NoContent, self.DeleteAsync($"{item}?revision={disabled.Revision}", Token));
        Assert.Equal(second, Assert.Single((await self.GetFromJsonAsync<Binding[]>(url, Token))!));
        await Expect(HttpStatusCode.NoContent, self.DeleteAsync($"{url}/{second.Id}?revision={second.Revision}", Token));
    }

    [Fact]
    public async Task ExactDirectoryAndLoginPairsAreUniquePerUserWithoutActivatingPendingAccounts()
    {
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(_factory);
        await AddCsrf(admin);
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = PendingUser();
        var other = PendingUser();
        db.Users.AddRange(user, other);
        await db.SaveChangesAsync(Token);
        var url = Url(user.Id);
        Task<HttpResponseMessage> Add(string? directoryName, string? loginName) =>
            admin.PostAsJsonAsync(url, new { directoryName, loginName }, Token);
        foreach (var invalid in new[] { null, "  ", "\tstaff", "a\0b", "end\n", "a\u0085b", new string('名', 129) })
        {
            await Expect(HttpStatusCode.BadRequest, Add(invalid, "Alice"));
            await Expect(HttpStatusCode.BadRequest, Add("East/Staff", invalid));
        }

        var first = await Saved(Add(" East/Staff ", "　Alice "));
        Assert.True(first.Enabled);
        Assert.NotEqual(Guid.Empty, first.Id);
        Assert.NotEqual(Guid.Empty, first.Revision);
        Assert.Equal("East/Staff", first.DirectoryName);
        Assert.Equal("Alice", first.LoginName);
        await Expect(HttpStatusCode.Conflict, Add("East/Staff", "Alice"));
        var sameLeaf = await Saved(Add("West/Staff", "Alice"));
        var caseDirectory = await Saved(Add("east/Staff", "Alice"));
        var caseLogin = await Saved(Add("East/Staff", "alice"));
        var limit = new string('名', 128);
        var longest = await Saved(Add($" {limit}", $"{limit} "));
        var shared = await Saved(admin.PostAsJsonAsync(Url(other.Id), new { first.DirectoryName, first.LoginName }, Token));
        Assert.NotEqual(first.Id, shared.Id);
        Assert.Equal(new[] { first, caseLogin, sameLeaf, caseDirectory, longest },
            await admin.GetFromJsonAsync<Binding[]>(url, Token));
        var stored = await db.Users.AsNoTracking().SingleAsync(u => u.Id == user.Id, Token);
        Assert.True(stored.IsDisabled);
        Assert.False(stored.EmailConfirmed);
        Assert.Null(stored.PasswordHash);
        Assert.Equal(Role.User, stored.Role);
        Assert.Equal(user.SecurityStamp, stored.SecurityStamp);
        Assert.False(await db.UserRoles.AnyAsync(r => r.UserId == user.Id, Token));

        await Expect(HttpStatusCode.OK, admin.DeleteAsync($"/api/admin/users/{user.Id}", Token));
        await Expect(HttpStatusCode.NotFound, admin.GetAsync(url, Token));
        Assert.False(await db.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "ATrustBindings" WHERE "UserId" = {user.Id}
            """).AnyAsync(Token));
        Assert.Equal(shared, Assert.Single((await admin.GetFromJsonAsync<Binding[]>(Url(other.Id), Token))!));
    }

    private sealed class TestSessions : ILabSessions
    {
        private readonly Dictionary<string, LabSession> _data = new();
        public Task PutAsync(string key, LabSession session, TimeSpan lifetime)
        {
            _data.Add(key, session);
            return Task.CompletedTask;
        }
        public Task<LabSession?> ReadAsync(string key, bool consume) =>
            Task.FromResult(consume ? _data.Remove(key, out var old) ? old : null : _data.GetValueOrDefault(key));
    }

    private sealed class TestGrants : IDirectGrants
    {
        public Guid? Revision { get; set; } = Guid.NewGuid();
        public ValueTask<Guid?> RevisionAsync(string directory, string login, CancellationToken token) =>
            ValueTask.FromResult(Revision);
    }

    private sealed class IdentityResponse : HttpMessageHandler
    {
        public string Directory { get; set; } = "East";
        public string Method { get; set; } = "auth/qywechat/https";
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { code = 0, data = new { name = "alex", userDirectoryName = Directory,
                    userDirectoryType = "qywechat", authMethod = Method, status = 1 } })
            });
    }

    [Fact]
    public async Task LabUsesBoundIdentitiesOnlyAndRevokesTheSelectedSessionOnSwitchOrDisable()
    {
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(_factory);
        await AddCsrf(admin);
        var first = (await IntegrationTestClient.CreateUserClientAsync(_factory, Role.User)).Item2;
        var second = (await IntegrationTestClient.CreateUserClientAsync(_factory, Role.User)).Item2;
        var personal = await Saved(admin.PostAsJsonAsync(Url(first.Id), new { directoryName = "East", loginName = "alex" }, Token));
        var shared = await Saved(admin.PostAsJsonAsync(Url(second.Id), new { directoryName = "East", loginName = "alex" }, Token));
        var other = await Saved(admin.PostAsJsonAsync(Url(second.Id), new { directoryName = "West", loginName = "alex" }, Token));
        using var scope = _factory.Services.CreateScope();
        var settings = new LabOptions
        {
            Endpoint = new Uri("https://sso.invalid"), PublicOrigin = new Uri("https://crm.invalid"),
            AppId = "test-app", AppSecret = "fake-key", Gateway = "192.0.2.1",
            ResourceName = "test-only",
            Allowed = [new("East", "alex", "qywechat", "auth/qywechat/https"), new("West", "alex", "qywechat", "auth/qywechat/https")]
        };
        settings.Validate();
        Assert.Equal(900, settings.SessionSeconds);
        var source = new IdentityResponse();
        using var http = new HttpClient(source);
        var sessions = new TestSessions();
        var grants = new TestGrants();
        var flow = new LabFlow(settings, http, sessions, grants, scope.ServiceProvider.GetRequiredService<AppDbContext>(),
            NullLogger<LabFlow>.Instance);
        string? key = null;
        async Task<HttpResponse> Send(string path, string? nonce = null, string? choice = null, bool direct = false)
        {
            var context = new DefaultHttpContext { RequestAborted = Token };
            context.Connection.LocalPort = 18443;
            context.Connection.RemoteIpAddress = IPAddress.Parse(direct ? "192.0.2.2" : settings.Gateway);
            context.Request.Headers["X-Forwarded-For"] = settings.Gateway;
            context.Request.Scheme = "https";
            context.Request.Host = new HostString(settings.PublicOrigin.Host);
            context.Request.Path = path.Split('?')[0];
            if (path.Contains('?')) context.Request.QueryString = new QueryString(path[path.IndexOf('?')..]);
            context.Request.Method = nonce == null ? "GET" : "POST";
            if (key != null) context.Request.Headers.Cookie = $"__Host-ATrustLab={key}";
            if (nonce != null)
            {
                context.Request.Headers.Origin = "https://crm.invalid";
                context.Request.ContentType = "application/x-www-form-urlencoded";
                context.Request.Form = new FormCollection(new Dictionary<string, StringValues> { ["nonce"] = nonce, ["choice"] = choice });
            }
            await flow.HandleAsync(context);
            if (context.Response.Headers.SetCookie.LastOrDefault() is { } cookie)
                key = cookie.Split(';')[0].Split('=')[1];
            return context.Response;
        }
        async Task<int> Enter()
        {
            var start = await Send("/sso/atrust/start");
            Assert.Equal(302, start.StatusCode);
            var query = QueryHelpers.ParseQuery(new Uri(start.Headers.Location.ToString()).Query);
            var callback = $"/sso/atrust/callback?state={query["state"]}&code=demo";
            var result = await Send(callback);
            Assert.Equal("no-referrer", result.Headers["Referrer-Policy"].ToString());
            Assert.Equal(403, (await Send(callback)).StatusCode);
            return result.StatusCode;
        }
        Assert.Equal(403, (await Send("/sso/atrust/start", direct: true)).StatusCode);
        Assert.Equal(404, (await Send("/api/Account/LogIn", "no-local-logins")).StatusCode);
        Assert.Equal(303, await Enter());
        var picker = await sessions.ReadAsync(key!, false);
        Assert.Null(picker!.BindingId);
        var formPage = await Send("/");
        Assert.Equal("same-origin", formPage.Headers["Referrer-Policy"].ToString());
        Assert.Contains("script-src 'nonce-", formPage.Headers.ContentSecurityPolicy.ToString());
        Assert.Equal(303, (await Send("/?unexpected=1")).StatusCode);
        Assert.Equal(403, (await Send("/sso/atrust/choose", "bad", $"{personal.Id:N}:{personal.Revision:N}")).StatusCode);
        Assert.Equal(403, (await Send("/sso/atrust/choose", picker.Nonce, $"{other.Id:N}:{other.Revision:N}")).StatusCode);
        Assert.Equal(303, await Enter());
        picker = await sessions.ReadAsync(key!, false);
        Assert.Equal(303, (await Send("/sso/atrust/choose", picker!.Nonce, $"{shared.Id:N}:{shared.Revision:N}")).StatusCode);
        var oldKey = key!;
        var active = await sessions.ReadAsync(oldKey, false);
        Assert.Equal(shared.Id, active!.BindingId);
        Assert.NotEqual(picker.ViewId, active.ViewId);
        Assert.InRange((active.ExpiresAt - DateTimeOffset.UtcNow).TotalSeconds, 890, 900);
        Assert.Equal(200, (await Send("/")).StatusCode);
        source.Directory = "West";
        Assert.Equal(303, await Enter());
        Assert.Null(await sessions.ReadAsync(oldKey, false));
        Assert.Equal(other.Id, (await sessions.ReadAsync(key!, false))!.BindingId);
        await Saved(admin.PutAsJsonAsync($"{Url(second.Id)}/{other.Id}", new { enabled = false, other.Revision }, Token));
        Assert.Equal(403, (await Send("/")).StatusCode);
        Assert.Equal(403, await Enter());
        source.Directory = "East";
        source.Method = "auth/psw/default";
        Assert.Equal(403, await Enter());
        source.Method = "auth/qywechat/https";
        Assert.Equal(303, await Enter());
        var pendingKey = key!;
        picker = await sessions.ReadAsync(pendingKey, false);
        grants.Revision = null;
        Assert.Equal(403, (await Send("/sso/atrust/choose", picker!.Nonce, $"{shared.Id:N}:{shared.Revision:N}")).StatusCode);
        Assert.Null(await sessions.ReadAsync(pendingKey, false));
        Assert.Equal(403, await Enter());
        grants.Revision = Guid.NewGuid();
        Assert.Equal(303, await Enter());
        picker = await sessions.ReadAsync(key!, false);
        Assert.Equal(303, (await Send("/sso/atrust/choose", picker!.Nonce, $"{personal.Id:N}:{personal.Revision:N}")).StatusCode);
        var revoked = key!;
        // Even if authorization was restored between requests, its old session must not revive.
        grants.Revision = Guid.NewGuid();
        Assert.Equal(403, (await Send("/")).StatusCode);
        Assert.Null(await sessions.ReadAsync(revoked, false));
        Assert.Equal(303, await Enter());
        var logoutKey = key!;
        grants.Revision = null; // Outages must never prevent explicit local logout.
        var exit = await Send("/sso/atrust/logout", (await sessions.ReadAsync(logoutKey, false))!.Nonce);
        Assert.Equal(200, exit.StatusCode);
        Assert.False(exit.Headers.ContainsKey("Location"));
        Assert.Null(await sessions.ReadAsync(logoutKey, false));
        var signedOut = await Send("/sso/atrust/signed-out");
        Assert.Equal(200, signedOut.StatusCode);
        Assert.False(signedOut.Headers.ContainsKey("Location"));
    }

    [Fact]
    public async Task ChangesEnforceOwnershipAndRevisionAndNeverReviveAnOldBinding()
    {
        var (admin, _, _) = await IntegrationTestClient.CreateAdminClientAsync(_factory);
        await AddCsrf(admin);
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = PendingUser();
        var other = PendingUser();
        db.Users.AddRange(user, other);
        await db.SaveChangesAsync(Token);
        var url = Url(user.Id);
        var input = new { directoryName = "Staff", loginName = "Alice" };
        var original = await Saved(admin.PostAsJsonAsync(url, input, Token));
        var item = $"{url}/{original.Id}";
        var wrong = $"{Url(other.Id)}/{original.Id}";
        var disable = new { enabled = false, original.Revision };
        await Expect(HttpStatusCode.NotFound, admin.PutAsJsonAsync(wrong, disable, Token));
        await Expect(HttpStatusCode.NotFound, admin.DeleteAsync($"{wrong}?revision={original.Revision}", Token));
        await Expect(HttpStatusCode.BadRequest, admin.PutAsJsonAsync(item, new { original.Revision }, Token));
        await Expect(HttpStatusCode.BadRequest, admin.PutAsJsonAsync(item, new { enabled = false }, Token));
        await Expect(HttpStatusCode.BadRequest, admin.DeleteAsync(item, Token));
        await Expect(HttpStatusCode.BadRequest, admin.DeleteAsync($"{item}?revision={Guid.Empty}", Token));
        await Expect(HttpStatusCode.Conflict, admin.PutAsJsonAsync(item, new { enabled = true, original.Revision }, Token));

        var writes = await Task.WhenAll(admin.PutAsJsonAsync(item, disable, Token), admin.PutAsJsonAsync(item, disable, Token));
        using var winner = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.OK);
        using var conflict = Assert.Single(writes, r => r.StatusCode == HttpStatusCode.Conflict);
        var disabled = (await winner.Content.ReadFromJsonAsync<Binding>(Token))!;
        Assert.False(disabled.Enabled);
        Assert.NotEqual(original.Revision, disabled.Revision);
        Assert.Equal(disabled, Assert.Single((await admin.GetFromJsonAsync<Binding[]>(url, Token))!));
        await Expect(HttpStatusCode.Conflict, admin.PostAsJsonAsync(url, input, Token));
        await Expect(HttpStatusCode.Conflict, admin.PutAsJsonAsync(item, new { enabled = true, original.Revision }, Token));
        var enabled = await Saved(admin.PutAsJsonAsync(item, new { enabled = true, disabled.Revision }, Token));
        Assert.True(enabled.Enabled);
        Assert.Equal(original.Id, enabled.Id);
        Assert.NotEqual(original.Revision, enabled.Revision);
        Assert.NotEqual(disabled.Revision, enabled.Revision);
        await Expect(HttpStatusCode.Conflict, admin.DeleteAsync($"{item}?revision={original.Revision}", Token));
        await Expect(HttpStatusCode.NoContent, admin.DeleteAsync($"{item}?revision={enabled.Revision}", Token));
        var replacement = await Saved(admin.PostAsJsonAsync(url, input, Token));
        Assert.NotEqual(original.Id, replacement.Id);
        Assert.NotEqual(enabled.Revision, replacement.Revision);
        await Expect(HttpStatusCode.NotFound, admin.DeleteAsync($"{item}?revision={enabled.Revision}", Token));
        Assert.Equal(replacement, Assert.Single((await admin.GetFromJsonAsync<Binding[]>(url, Token))!));
    }
}
