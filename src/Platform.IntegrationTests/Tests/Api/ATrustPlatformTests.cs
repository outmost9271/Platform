using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Mvc.Testing.Handlers;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Admin.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

// The lab tests also bind East/alex. Use a separate database and serialize the factory's process-wide settings.
[CollectionDefinition(nameof(ATrustPlatformCollection), DisableParallelization = true)]
public sealed class ATrustPlatformCollection : ICollectionFixture<WebApplicationTestFactory>;

[Collection(nameof(ATrustPlatformCollection))]
public sealed class ATrustPlatformTests(WebApplicationTestFactory factory) : IAsyncLifetime
{
    private const string Origin = "https://crm.invalid";
    private const string Endpoint = "https://sso.invalid:8443";
    private const string Gateway = "192.0.2.1";
    private const string Internal = "http://intranet.invalid";
    private const string Direct = "192.0.2.2";
    private const string Profile = "/api/Account/Profile";
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private sealed class Exchange : IATrustExchange
    {
        public Uri Authorize(Uri callback, string state) => new(QueryHelpers.AddQueryString(
            Endpoint + "/authorize", new Dictionary<string, string?> { ["redirectUrl"] = callback.AbsoluteUri, ["state"] = state }));

        public Task<ATrustIdentity> ExchangeAsync(string code, CancellationToken cancellationToken)
        {
            Assert.Equal("abc", code);
            return Task.FromResult(new ATrustIdentity("East", "alex", "auth/qywechat/https", "qywechat", "", 1));
        }
    }

    private readonly WebApplicationFactory<global::Program> _app = factory.WithWebHostBuilder(builder =>
    {
        builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["ATrust:Enabled"] = "true", ["ATrust:PublicOrigin"] = Origin, ["ATrust:Endpoint"] = Endpoint,
            ["ATrust:AppId"] = "test-app", ["ATrust:AppSecret"] = "fake-key", ["ATrust:Gateway"] = Gateway,
            ["ATrust:SessionSeconds"] = "900", ["ATrust:AuthorizationMode"] = "Bindings",
            ["ATrust:ManageBindings"] = "true", ["ATrust:UseTestMemoryStore"] = "true",
            ["ATrust:Directories:0"] = "East", ["ATrust:Directories:1"] = "West"
        }));
        builder.ConfigureTestServices(services => services.AddSingleton<IATrustExchange>(new Exchange()));
    });

    private readonly CookieContainer _adminCookies = new();
    private readonly List<Guid> _users = [];
    private readonly LoginModel _login = new() { UserName = TestDataSeeder.RandomName(), Password = $"Aa1!{Guid.NewGuid():N}" };
    private HttpClient _admin = null!;
    private Guid? _builtInBindingId;

    // The browser sees HTTPS (and sends Secure cookies); the gateway's connection to Platform is HTTP.
    private HttpClient Browser(CookieContainer? cookies = null, string origin = Origin, string peer = Gateway,
        WebApplicationFactory<global::Program>? app = null)
    {
        var transport = (app ?? _app).Server.CreateHandler(context =>
        {
            context.Connection.RemoteIpAddress = IPAddress.Parse(peer);
            context.Connection.LocalPort = 8080;
            context.Request.Scheme = "http";
        });
        return new HttpClient(new CookieContainerHandler(cookies ?? new()) { InnerHandler = transport })
            { BaseAddress = new Uri(origin) };
    }

    public async ValueTask InitializeAsync()
    {
        _admin = Browser(_adminCookies, Internal, Direct);
        await TestDataSeeder.CreateUserAsync(_app.Services, _login.UserName, _login.Password, role: Role.Admin, token: Token);
        using var login = await _admin.PostAsJsonAsync("/api/Account/LogIn", _login, Token);
        login.EnsureSuccessStatusCode();
        await AddCsrf(_admin);
    }

    private static async Task AddCsrf(HttpClient client)
    {
        var csrf = await client.GetFromJsonAsync<PasskeyAntiforgeryModel>("/api/passkey/token", Token);
        client.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf!.Token);
    }

    public async ValueTask DisposeAsync()
    {
        await using var app = _app;
        using var admin = _admin;
        if (_builtInBindingId is { } bindingId)
        {
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.ATrustBindings.Where(b => b.Id == bindingId).ExecuteDeleteAsync(Token);
        }
        foreach (var id in _users)
        {
            using var deleted = await admin.DeleteAsync($"/api/admin/users/{id}", Token);
            deleted.EnsureSuccessStatusCode();
        }
    }

    private sealed record Binding(Guid Id, Guid Revision);
    private sealed record Choice(string Id, string Title);
    private sealed record Session(string Status, string Version, string? Nonce = null, Choice[]? Choices = null);

    private async Task<UserInfo> User()
    {
        using var scope = _app.Services.CreateScope();
        var name = TestDataSeeder.RandomName();
        var user = new UserInfo { UserName = name, Email = $"{name}@example.local", EmailConfirmed = true, Role = Role.User };
        var manager = scope.ServiceProvider.GetRequiredService<UserManager<UserInfo>>();
        Assert.True((await manager.CreateAsync(user)).Succeeded); // No password, passkeys or business roles.
        _users.Add(user.Id);
        return user;
    }

    private static string Bindings(UserInfo user) => $"/api/admin/users/{user.Id}/atrust-bindings";

    private async Task<Binding> Bind(UserInfo user, string directoryName = "East", HttpClient? owner = null)
    {
        using var response = await (owner ?? _admin).PostAsJsonAsync(Bindings(user), new { directoryName, loginName = "alex" }, Token);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<Binding>(Token))!;
    }

    private async Task<(UserInfo User, Binding Binding)> BindBuiltIn(HttpClient owner)
    {
        var profile = await ATrustBindingTests.LoginBuiltIn(owner);
        await AddCsrf(owner);
        using var scope = _app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.AsNoTracking().SingleAsync(u => u.Id == profile.UserId, Token);
        var binding = await Bind(user, owner: owner);
        _builtInBindingId = binding.Id;
        return (user, binding);
    }

    private static async Task Rejected(Task<HttpResponseMessage> request)
    {
        using var response = await request;
        Assert.InRange((int)response.StatusCode, 400, 499);
    }

    private static async Task<string> Start(HttpClient client)
    {
        using var start = await client.GetAsync("/sso/atrust/start", Token);
        Assert.Equal(HttpStatusCode.Found, start.StatusCode);
        var location = start.Headers.Location!;
        Assert.Equal(Endpoint, location.GetLeftPart(UriPartial.Authority));
        var query = QueryHelpers.ParseQuery(location.Query);
        Assert.Equal(Origin + "/sso/atrust/callback", query["redirectUrl"].ToString());
        var state = Assert.Single(query["state"]);
        Assert.False(string.IsNullOrWhiteSpace(state));
        return QueryHelpers.AddQueryString("/sso/atrust/callback?code=abc", "state", state);
    }

    private static async Task Redirect(Task<HttpResponseMessage> request, string path)
    {
        using var response = await request;
        Assert.Equal(HttpStatusCode.SeeOther, response.StatusCode);
        Assert.Equal(path, response.Headers.Location?.OriginalString);
    }

    private static async Task<Session> Current(HttpClient client, string status)
    {
        var session = await client.GetFromJsonAsync<Session>("/sso/atrust/session", Token);
        Assert.Equal(status, session!.Status);
        if (status == "authenticated") Assert.False(string.IsNullOrWhiteSpace(session.Version));
        return session;
    }

    private static async Task<ProfileUserInfoModel> Identity(HttpClient client, UserInfo user)
    {
        var profile = await client.GetFromJsonAsync<ProfileUserInfoModel>(Profile, Token);
        Assert.Equal(user.Id, profile!.UserId);
        Assert.Equal(user.Role, profile.Role);
        Assert.Equal(user.IsBuiltInAdministrator, profile.IsBuiltInAdministrator);
        Assert.True(profile.ATrustLogin);
        Assert.False(profile.CanManageATrustBindings);
        return profile;
    }

    private static async Task Choose(HttpClient client, Session picker, Binding binding, string destination)
    {
        using var form = new FormUrlEncodedContent(new Dictionary<string, string>
            { ["nonce"] = picker.Nonce!, ["choice"] = binding.Id.ToString("N") });
        await Redirect(client.PostAsync("/sso/atrust/choose", form, Token), destination);
    }

    [Fact]
    public async Task BuiltInAdministratorGetsBusinessAccessButNeverManagementOrSecurityEndpoints()
    {
        using var owner = Browser(origin: Internal, peer: Direct);
        var (user, _) = await BindBuiltIn(owner);
        var cookies = new CookieContainer();
        using var client = Browser(cookies);
        await Redirect(client.GetAsync(await Start(client), Token), "/reports");
        var session = await Current(client, "authenticated");
        client.DefaultRequestHeaders.Add("Origin", Origin);
        client.DefaultRequestHeaders.Add("X-ATrust-View", session.Version);
        var profile = await Identity(client, user);
        Assert.Equal(Role.Admin, profile.Role);
        Assert.False(profile.CanSwitchATrust);
        Assert.NotNull(profile.ATrustExpiresAt);
        using var business = await client.GetAsync("/api/sales-projects", Token);
        Assert.Equal(HttpStatusCode.OK, business.StatusCode);

        static async Task Forbidden(Task<HttpResponseMessage> request)
        {
            using var response = await request;
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }
        foreach (var path in new[] { "/admin/users", "/api/Admin/Users", Bindings(user), "/hub/admin", "/api/tokens",
            "/api/passkey/token", "/api/captcha", $"/api/sales-orders/{Guid.NewGuid()}/contracts/file" })
            await Forbidden(client.GetAsync(path, Token));
        await Forbidden(client.PostAsJsonAsync("/api/tokens", new { name = "must not issue" }, Token));
        await Forbidden(client.PostAsJsonAsync("/api/Account/LogIn", _login, Token));
        await Forbidden(client.PutAsJsonAsync("/api/Account/ChangePassword", new { }, Token));
        await Forbidden(client.PutAsJsonAsync("/api/Account/Update", new { bio = "blocked" }, Token));
        await Forbidden(client.PutAsJsonAsync("/api/sales-projects/approval-settings", new { }, Token));
        await Forbidden(client.DeleteAsync($"/api/assets/{new string('a', 64)}", Token));
        await Identity(client, user);

        // Reissue the same protected session at its absolute deadline without sleeping or changing the server clock.
        var tickets = _app.Services.GetRequiredService<PortalTickets>();
        var context = new DefaultHttpContext();
        context.Request.Headers.Cookie = cookies.GetCookieHeader(new Uri(Origin));
        var ticket = await tickets.ReadAsync(context, consume: true);
        Assert.NotNull(ticket);
        Assert.Equal(ticket.ExpiresAt.ToString("O"), profile.ATrustExpiresAt);
        await tickets.IssueAsync(context, ticket, seconds: 0);
        using var expired = Browser();
        expired.DefaultRequestHeaders.Add("Cookie", context.Response.Headers.SetCookie.ToString().Split(';')[0]);
        await Current(expired, "expired");
        await Rejected(expired.GetAsync(Profile, Token));
    }

    private sealed class SnapshotGrants : IDirectGrants
    {
        public GrantSnapshot Snapshot { get; } = new("test-app", 1, new());
        public long Now { get; set; } = 1;
        public ValueTask<Guid?> RevisionAsync(string directory, string login, CancellationToken cancellationToken) =>
            ValueTask.FromResult(Snapshot.Lookup("test-app", GrantSnapshot.Fingerprint(directory, login), Now)?.Revision);
    }

    [Fact]
    public async Task BuiltInAdministratorCannotBypassChangedExpiredOrOversizedDirectGrants()
    {
        using var owner = Browser(origin: Internal, peer: Direct);
        var (user, _) = await BindBuiltIn(owner);
        var grants = new SnapshotGrants();
        await using var app = _app.WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ATrust:AuthorizationMode"] = "DirectSnapshot", ["ATrust:ResourceName"] = "test-app"
            }));
            builder.ConfigureTestServices(services => services.AddSingleton<IDirectGrants>(grants));
        });
        using var client = Browser(app: app);
        var key = GrantSnapshot.Fingerprint("East", "alex");
        var entry = new GrantEntry("direct", 2, Guid.NewGuid());
        grants.Snapshot.Users.Add(key, entry);
        await Redirect(client.GetAsync(await Start(client), Token), "/reports");
        await Identity(client, user);
        grants.Snapshot.Users[key] = entry with { Revision = Guid.NewGuid() };
        await Rejected(client.GetAsync(Profile, Token));
        await Redirect(client.GetAsync(await Start(client), Token), "/reports");
        grants.Now = entry.Until;
        await Rejected(client.GetAsync(Profile, Token));
        await Redirect(client.GetAsync(await Start(client), Token), "/account/login");
        grants.Snapshot.Users[key] = entry with { Until = long.MaxValue, Revision = Guid.NewGuid() };
        for (var i = 0; i < GrantSnapshot.MaxRows; i++) grants.Snapshot.Users.Add($"another-{i}", entry);
        await Redirect(client.GetAsync(await Start(client), Token), "/account/login");
        await Current(client, "denied");
    }

    [Fact]
    public async Task MixedPickerNeverCombinesPrivilegesOrRevivesARevokedAdministratorChoice()
    {
        using var owner = Browser(origin: Internal, peer: Direct);
        var (admin, elevated) = await BindBuiltIn(owner);
        var user = await User();
        var ordinary = await Bind(user);
        using var client = Browser();
        using var stale = Browser();
        async Task<Session> Pick(HttpClient browser)
        {
            await Redirect(browser.GetAsync(await Start(browser), Token), "/account/login");
            var picker = await Current(browser, "choose");
            Assert.Equal(2, picker.Choices!.Length);
            Assert.Contains(picker.Choices, c => c.Id == elevated.Id.ToString("N") && c.Title.Contains(admin.UserName!));
            return picker;
        }
        client.DefaultRequestHeaders.Add("Origin", Origin);
        stale.DefaultRequestHeaders.Add("Origin", Origin);
        var oldChoice = await Pick(stale);
        await Choose(client, await Pick(client), ordinary, "/reports");
        Assert.True((await Identity(client, user)).CanSwitchATrust);
        await Rejected(client.GetAsync("/api/sales-projects", Token));
        var previous = await Current(client, "authenticated");
        await Choose(client, await Pick(client), elevated, "/reports");
        Assert.True((await Identity(client, admin)).CanSwitchATrust);
        using var oldRequest = new HttpRequestMessage(HttpMethod.Get, Profile);
        oldRequest.Headers.Add("X-ATrust-View", previous.Version);
        await Rejected(client.SendAsync(oldRequest, Token));

        var item = $"{Bindings(admin)}/{elevated.Id}";
        using var disabled = await owner.PutAsJsonAsync(item, new { enabled = false, elevated.Revision }, Token);
        disabled.EnsureSuccessStatusCode();
        var revision = (await disabled.Content.ReadFromJsonAsync<Binding>(Token))!.Revision;
        using var enabled = await owner.PutAsJsonAsync(item, new { enabled = true, revision }, Token);
        enabled.EnsureSuccessStatusCode();
        await Choose(stale, oldChoice, elevated, "/account/login");
        await Current(stale, "denied");
        await Rejected(client.GetAsync(Profile, Token));
        await Current(client, "denied");
        await Choose(client, await Pick(client), elevated, "/reports");
        revision = (await enabled.Content.ReadFromJsonAsync<Binding>(Token))!.Revision;
        using var deleted = await owner.DeleteAsync($"{item}?revision={revision}", Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await Rejected(client.GetAsync(Profile, Token));
        await Redirect(client.GetAsync(await Start(client), Token), "/reports");
        Assert.False((await Identity(client, user)).CanSwitchATrust);
    }

    [Fact]
    public async Task PromotionNeverConvertsAnExistingBindingChoiceOrSessionIntoAdministratorAccess()
    {
        var user = await User();
        var binding = await Bind(user);
        using var active = Browser();
        using var untouched = Browser();
        foreach (var browser in new[] { active, untouched })
            await Redirect(browser.GetAsync(await Start(browser), Token), "/reports");
        var other = await User();
        await Bind(other);
        using var picker = Browser();
        picker.DefaultRequestHeaders.Add("Origin", Origin);
        await Redirect(picker.GetAsync(await Start(picker), Token), "/account/login");
        var choices = await Current(picker, "choose");
        var url = $"/api/admin/users/{user.Id}";
        using var scope = _app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.Users.SingleAsync(u => u.Id == user.Id, Token); // Simulate a request authorized before a lock wait.
        using var promoted = await _admin.PutAsJsonAsync(url, new { role = Role.Admin }, Token);
        promoted.EnsureSuccessStatusCode();
        Assert.False(await ContextHelper.ActiveActor(db, user.Id).AnyAsync(Token));
        await Rejected(active.GetAsync(Profile, Token));
        await Rejected(active.GetAsync("/api/sales-projects", Token));
        await Choose(picker, choices, binding, "/account/login");
        await Current(picker, "denied");
        await Redirect(active.GetAsync(await Start(active), Token), "/reports");
        Assert.False((await Identity(active, other)).CanSwitchATrust);
        using var demoted = await _admin.PutAsJsonAsync(url, new { role = Role.User }, Token);
        demoted.EnsureSuccessStatusCode();
        await Rejected(untouched.GetAsync(Profile, Token));
    }

    [Fact]
    public async Task BuiltInSessionAndFreshLoginRequireTheReservedAdministratorAndAnEligibleAccount()
    {
        using var owner = Browser(origin: Internal, peer: Direct);
        var (admin, _) = await BindBuiltIn(owner);
        using var scope = _app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var account = await db.Users.SingleAsync(u => u.Id == admin.Id, Token);
        using var client = Browser();
        foreach (var invalidate in new Action<UserInfo>[]
        {
            u => u.Role = Role.User, u => u.UserName = TestDataSeeder.RandomName(),
            u => u.NormalizedUserName = TestDataSeeder.RandomName().ToUpperInvariant(),
            u => u.IsDisabled = true, u => u.EmailConfirmed = false, u => u.SecurityStamp = null,
            u => { u.LockoutEnabled = true; u.LockoutEnd = DateTimeOffset.UtcNow.AddHours(1); }
        })
        {
            await Redirect(client.GetAsync(await Start(client), Token), "/reports");
            await Identity(client, admin);
            try
            {
                invalidate(account);
                await db.SaveChangesAsync(Token);
                await Rejected(client.GetAsync(Profile, Token));
                await Redirect(client.GetAsync(await Start(client), Token), "/account/login");
                await Current(client, "denied");
            }
            finally
            {
                account.Role = admin.Role;
                account.UserName = admin.UserName;
                account.NormalizedUserName = admin.NormalizedUserName;
                account.SecurityStamp = admin.SecurityStamp;
                account.IsDisabled = admin.IsDisabled;
                account.EmailConfirmed = admin.EmailConfirmed;
                account.LockoutEnabled = admin.LockoutEnabled;
                account.LockoutEnd = admin.LockoutEnd;
                await db.SaveChangesAsync(Token);
            }
        }
    }

    [Fact]
    public async Task GatewayRejectsInternalPasswordCookieBearerAndPasskeySignIn()
    {
        using var client = Browser();
        await Current(client, "anonymous");
        client.DefaultRequestHeaders.Add("Origin", Origin);
        await Rejected(client.PostAsJsonAsync("/api/Account/LogIn", _login, Token));
        using var issued = await _admin.PostAsJsonAsync("/api/tokens", new { name = "ATrust boundary" }, Token);
        issued.EnsureSuccessStatusCode();
        var token = await issued.Content.ReadJsonAsync<ApiTokenResponse>();
        client.DefaultRequestHeaders.Authorization = new("Bearer", token!.Token);
        await Rejected(client.GetAsync(Profile, Token));
        client.DefaultRequestHeaders.Authorization = null;

        client.DefaultRequestHeaders.Add("Cookie", _adminCookies.GetCookieHeader(new Uri(Internal)));
        await Rejected(client.GetAsync(Profile, Token));
        client.DefaultRequestHeaders.Add("X-Forwarded-For", Direct);
        client.DefaultRequestHeaders.Add("X-Forwarded-Host", "intranet.invalid");
        await Rejected(client.GetAsync(Profile, Token));
        await Rejected(client.PostAsJsonAsync("/api/Account/LogIn", _login, Token));

        // A valid anonymous antiforgery pair must not open the passkey ceremony on the gateway.
        var cookies = new CookieContainer();
        using var guest = Browser(cookies, Internal, Direct);
        await AddCsrf(guest);
        using var options = await guest.PostAsync("/api/passkey/options", null, Token);
        options.EnsureSuccessStatusCode();
        using var passkey = Browser();
        passkey.DefaultRequestHeaders.Add("Origin", Origin);
        passkey.DefaultRequestHeaders.Add("Cookie", cookies.GetCookieHeader(new Uri(Internal)));
        passkey.DefaultRequestHeaders.Add("X-CSRF-TOKEN", guest.DefaultRequestHeaders.GetValues("X-CSRF-TOKEN"));
        await Rejected(passkey.PostAsync("/api/passkey/options", null, Token));
    }

    [Fact]
    public async Task CallbackIsSingleUseAndForwardedHeadersCannotSubstituteForThePeerOrHost()
    {
        var user = await User();
        await Bind(user);
        var cookies = new CookieContainer();
        using var external = Browser(cookies);
        var callback = await Start(external);
        var pending = cookies.GetCookieHeader(new Uri(Origin));
        Assert.NotEmpty(pending);
        await Redirect(external.GetAsync(callback, Token), "/reports");
        await Identity(external, user);
        using var replay = Browser();
        replay.DefaultRequestHeaders.Add("Cookie", pending);
        await Redirect(replay.GetAsync(callback, Token), "/account/login");
        await Rejected(replay.GetAsync(Profile, Token));

        var active = cookies.GetCookieHeader(new Uri(Origin));
        using var mixed = Browser();
        mixed.DefaultRequestHeaders.Add("Cookie", active + "; " + _adminCookies.GetCookieHeader(new Uri(Internal)));
        await Rejected(mixed.GetAsync("/api/admin/users", Token));

        foreach (var (origin, peer) in new[] { (Origin, Direct), (Internal, Gateway) })
        {
            using var forged = Browser(origin: origin, peer: peer);
            forged.DefaultRequestHeaders.Add("Cookie", active);
            forged.DefaultRequestHeaders.Add("X-Forwarded-For", Gateway);
            forged.DefaultRequestHeaders.Add("X-Forwarded-Host", "crm.invalid");
            forged.DefaultRequestHeaders.Add("X-Forwarded-Proto", "https");
            await Rejected(forged.GetAsync(Profile, Token));
        }
    }

    [Fact]
    public async Task ChoosingAnAccountReplacesRatherThanCombinesPrivilegesAndRejectsOldViewWrites()
    {
        var first = await User();
        var second = await User();
        await Bind(first);
        using var role = await _admin.PostAsJsonAsync("/api/admin/roles",
            new { name = TestDataSeeder.RandomName(), permissions = new[] { PermissionCatalog.ProjectsAccess } }, Token);
        role.EnsureSuccessStatusCode();
        var grant = await role.Content.ReadFromJsonAsync<BusinessRoleModel>(Token);
        using var assigned = await _admin.PutAsync($"/api/admin/roles/users/{first.Id}/{grant!.Id}", null, Token);
        assigned.EnsureSuccessStatusCode();

        using var client = Browser();
        await Redirect(client.GetAsync(await Start(client), Token), "/reports");
        var previous = await Current(client, "authenticated");
        Assert.Contains(PermissionCatalog.ProjectsAccess, (await Identity(client, first)).Permissions);
        using var projects = await client.GetAsync("/api/sales-projects", Token);
        Assert.Equal(HttpStatusCode.OK, projects.StatusCode);

        await Bind(second);
        await Redirect(client.GetAsync(await Start(client), Token), "/account/login");
        var picker = await Current(client, "choose");
        Assert.False(string.IsNullOrWhiteSpace(picker.Nonce));
        Assert.Equal(2, picker.Choices!.Length);
        var choice = Assert.Single(picker.Choices, c => c.Title.Contains(second.UserName!, StringComparison.Ordinal));
        Assert.False(string.IsNullOrWhiteSpace(choice.Id));
        await Rejected(client.GetAsync(Profile, Token));
        client.DefaultRequestHeaders.Add("Origin", Origin);
        using var form = new FormUrlEncodedContent(new Dictionary<string, string>
            { ["nonce"] = picker.Nonce, ["choice"] = choice.Id });
        await Redirect(client.PostAsync("/sso/atrust/choose", form, Token), "/reports");
        var active = await Current(client, "authenticated");
        Assert.NotEqual(previous.Version, active.Version);
        Assert.Empty((await Identity(client, second)).Permissions);
        await Rejected(client.GetAsync("/api/sales-projects", Token));

        async Task<HttpResponseMessage> Logout(string? version, string origin = Origin)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/Account/LogOut");
            request.Headers.Add("Origin", origin);
            if (version != null) request.Headers.Add("X-ATrust-View", version);
            return await client.SendAsync(request, Token);
        }

        await Rejected(Logout(null));
        await Rejected(Logout(previous.Version));
        await Rejected(Logout(active.Version, "https://other.invalid"));
        await Identity(client, second);
        using var exit = await Logout(active.Version);
        Assert.Equal(HttpStatusCode.OK, exit.StatusCode);
        await Current(client, "signedOut");
        await Rejected(client.GetAsync(Profile, Token));
    }

    [Fact]
    public async Task SameLoginInAnotherDirectoryDoesNotAuthorizeAndRevocationTakesEffectOnTheNextRequest()
    {
        var user = await User();
        await Bind(user, "West");
        using var client = Browser();
        await Redirect(client.GetAsync(await Start(client), Token), "/account/login");
        await Rejected(client.GetAsync(Profile, Token));

        async Task SignIn()
        {
            await Redirect(client.GetAsync(await Start(client), Token), "/reports");
            await Identity(client, user);
        }

        var binding = await Bind(user);
        await SignIn();
        var item = $"{Bindings(user)}/{binding.Id}";
        using var disabled = await _admin.PutAsJsonAsync(item, new { enabled = false, binding.Revision }, Token);
        disabled.EnsureSuccessStatusCode();
        await Rejected(client.GetAsync(Profile, Token));
        var revision = (await disabled.Content.ReadFromJsonAsync<Binding>(Token))!.Revision;
        using var enabled = await _admin.PutAsJsonAsync(item, new { enabled = true, revision }, Token);
        enabled.EnsureSuccessStatusCode();
        await SignIn();
        revision = (await enabled.Content.ReadFromJsonAsync<Binding>(Token))!.Revision;
        using var deleted = await _admin.DeleteAsync($"{item}?revision={revision}", Token);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await Rejected(client.GetAsync(Profile, Token));

        await Bind(user);
        await SignIn();
        using var deactivated = await _admin.PutAsJsonAsync($"/api/admin/users/{user.Id}", new { active = false }, Token);
        deactivated.EnsureSuccessStatusCode();
        await Rejected(client.GetAsync(Profile, Token));
    }
}
