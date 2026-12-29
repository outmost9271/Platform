using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Infrastructure.Database;
using Role = Platform.Web.Shared.Role;
using StackExchange.Redis;

namespace Platform.ATrustLab;

// A separate test executable. No MVC controllers, fallback to the CRM SPA, local login or test identity endpoint.
internal static class LabHost
{
    internal const string GrantFile = "/run/atrust-grants/direct.json";

    public static async Task Main(string[] args)
    {
        if (args is ["--sync-grants"])
        {
            await GrantSync.RunAsync();
            return;
        }
        if (args.Length != 0) throw new InvalidOperationException("未知联调模式。");
        var builder = WebApplication.CreateSlimBuilder();
        // Neither the incoming callback nor the outbound authorization URL belongs in request logs.
        builder.Logging.ClearProviders();
        builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "yyyy-MM-dd HH:mm:ss "; });
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.None);
        builder.Logging.AddFilter("Microsoft.EntityFrameworkCore", LogLevel.None);
        builder.Logging.AddFilter("Platform.ATrustLab", LogLevel.Information);
        builder.Configuration.AddJsonFile("/run/secrets/atrust.json", optional: false, reloadOnChange: false);
        var options = builder.Configuration.GetRequiredSection("ATrustLab").Get<LabOptions>()!;
        options.Validate();
        var password = (await File.ReadAllTextAsync("/run/secrets/db-password")).Trim();
        var connection = new Npgsql.NpgsqlConnectionStringBuilder
        {
            Host = "db", Database = "platform_atrust_lab", Username = "lab", Password = password
        };
        builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(connection.ConnectionString));
        builder.Services.AddSingleton(options);
        builder.Services.AddSingleton<IDirectGrants>(new FileGrants(options.ResourceName, GrantFile, TimeProvider.System));
        builder.Services.AddSingleton(_ => ConnectionMultiplexer.Connect("cache:6379,abortConnect=true"));
        builder.Services.AddSingleton<ILabSessions, RedisSessions>();
        using var http = new HttpClient(new SocketsHttpHandler
        {
            AllowAutoRedirect = false, UseCookies = false, UseProxy = false,
            PooledConnectionLifetime = TimeSpan.FromMinutes(2)
        }) { Timeout = TimeSpan.FromSeconds(10) };
        builder.Services.AddSingleton(http);
        builder.Services.AddScoped<LabFlow>();
        builder.WebHost.ConfigureKestrel(k =>
        {
            k.AddServerHeader = false;
            k.Limits.MaxRequestBodySize = 2048;
            k.ListenLocalhost(8080);
            k.ListenAnyIP(18443, side => side.UseHttps(System.Security.Cryptography.X509Certificates.X509Certificate2
                .CreateFromPemFile("/run/secrets/tls.crt", "/run/secrets/tls.key")));
        });
        await using var app = builder.Build();
        await using (var scope = app.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
            if (!await db.Users.AnyAsync()) await SeedAsync(db);
            await scope.ServiceProvider.GetRequiredService<ConnectionMultiplexer>().GetDatabase().PingAsync();
        }
        app.Run(async ctx =>
        {
            if (ctx.Connection.LocalPort == 8080 && ctx.Request.Path == "/healthz" &&
                ctx.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip))
            {
                var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
                var cache = ctx.RequestServices.GetRequiredService<ConnectionMultiplexer>();
                ctx.Response.StatusCode = await db.Database.CanConnectAsync(ctx.RequestAborted) && cache.IsConnected ? 200 : 503;
                return;
            }
            await ctx.RequestServices.GetRequiredService<LabFlow>().HandleAsync(ctx);
        });
        await app.RunAsync();
    }

    // This database is exclusive to this executable. No imports, local passwords or administrator identities.
    private static async Task SeedAsync(AppDbContext db)
    {
        UserInfo Sample(string name, string display) => new()
        {
            UserName = name, NormalizedUserName = name.ToUpperInvariant(), RealName = display,
            Email = name + "@example.invalid", EmailConfirmed = true, Role = Role.User,
            SecurityStamp = Guid.NewGuid().ToString("N")
        };
        var personal = Sample("lab-personal", "联调个人账号");
        var shared = Sample("lab-shared", "联调共享账号");
        db.Users.AddRange(personal, shared);
        db.ATrustBindings.AddRange(
            new ATrustBinding { DirectoryName = "示例甲", LoginName = "sample", UserId = personal.Id },
            new ATrustBinding { DirectoryName = "示例甲", LoginName = "sample", UserId = shared.Id },
            new ATrustBinding { DirectoryName = "示例乙", LoginName = "sample", UserId = shared.Id });
        await db.SaveChangesAsync();
    }
}

internal sealed class LabOptions
{
    public required Uri PublicOrigin { get; init; }
    public required Uri Endpoint { get; init; }
    public required string Gateway { get; init; }
    public required string ResourceName { get; init; }
    public required string AppId { get; init; }
    public required string AppSecret { get; init; }
    public LabGrant[] Allowed { get; init; } = [];
    public int SessionSeconds { get; init; } = 900;

    public void Validate()
    {
        if (string.IsNullOrWhiteSpace(ResourceName) || !IPAddress.TryParse(Gateway, out var gateway) || IPAddress.IsLoopback(gateway) ||
            !PublicOrigin.IsAbsoluteUri || PublicOrigin.Scheme != Uri.UriSchemeHttps ||
            PublicOrigin.HostNameType != UriHostNameType.Dns || PublicOrigin.PathAndQuery != "/" ||
            PublicOrigin.UserInfo != "" || PublicOrigin.Fragment != "" || PublicOrigin.Host == Endpoint.Host ||
            SessionSeconds is < 30 or > 900 || Allowed.Any(g => !g.Valid))
            throw new InvalidOperationException("联调入口、网关或允许的企业微信身份配置无效。");
    }

    public bool Accepts(HttpContext ctx) => ctx.Connection.LocalPort == 18443 && ctx.Request.IsHttps &&
        string.Equals(ctx.Request.Host.Value, PublicOrigin.Authority, StringComparison.OrdinalIgnoreCase) &&
        ctx.Connection.RemoteIpAddress?.MapToIPv6().Equals(IPAddress.Parse(Gateway).MapToIPv6()) == true;

    public bool Allows(ATrustIdentity identity) => identity.Status == 1 && Allowed.Any(g =>
        g.DirectoryName == identity.DirectoryName && g.LoginName == identity.LoginName &&
        g.DirectoryType == identity.DirectoryType && g.AuthMethod == identity.AuthMethod);
}

// Only populate from a confirmed WeCom scan. No wildcard, directory-only or first-login grant.
internal sealed record LabGrant(string DirectoryName, string LoginName, string DirectoryType, string AuthMethod)
{
    internal bool Valid => new[] { DirectoryName, LoginName, DirectoryType, AuthMethod }
        .All(s => !string.IsNullOrWhiteSpace(s) && !s.Contains('*') && !s.Any(char.IsControl)) &&
        DirectoryType == "qywechat" && AuthMethod == "auth/qywechat/https";
}

internal interface ILabSessions
{
    Task PutAsync(string key, LabSession session, TimeSpan lifetime);
    Task<LabSession?> ReadAsync(string key, bool consume);
}

internal sealed class RedisSessions(ConnectionMultiplexer redis) : ILabSessions
{
    private readonly IDatabase _db = redis.GetDatabase();
    public async Task PutAsync(string key, LabSession session, TimeSpan lifetime) =>
        await _db.StringSetAsync("lab:" + key, JsonSerializer.Serialize(session), lifetime);

    public async Task<LabSession?> ReadAsync(string key, bool consume)
    {
        var value = consume ? await _db.StringGetDeleteAsync("lab:" + key) : await _db.StringGetAsync("lab:" + key);
        return value.IsNull ? null : JsonSerializer.Deserialize<LabSession>((string)value!);
    }
}
