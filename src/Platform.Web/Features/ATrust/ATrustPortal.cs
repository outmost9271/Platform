using System.Net;
using System.Security.Claims;
using Microsoft.Extensions.DependencyInjection.Extensions;
using StackExchange.Redis;

namespace Platform.Web.Features.ATrust;

// The web resource and the LAN share an application, not a login scheme. Determine the
// boundary from the TCP peer and original Host, before any forwarded headers are applied.
internal sealed class ATrustPortal
{
    public bool Enabled { get; init; }
    public Uri PublicOrigin { get; init; } = null!;
    public Uri Endpoint { get; init; } = null!;
    public string Gateway { get; init; } = "";
    public string AppId { get; init; } = "";
    public string AppSecret { get; init; } = "";
    public string[] Directories { get; init; } = [];
    public int SessionSeconds { get; init; } = 900;
    public string AuthorizationMode { get; init; } = "DirectSnapshot";
    public string ResourceName { get; init; } = "";
    public bool UseTestMemoryStore { get; init; }
    internal string Origin => PublicOrigin.GetLeftPart(UriPartial.Authority);
    internal bool IsSource(IPAddress? ip) => ip?.MapToIPv6().Equals(IPAddress.Parse(Gateway).MapToIPv6()) == true;
    internal bool IsHost(HostString host) => string.Equals(host.Host.TrimEnd('.'), PublicOrigin.IdnHost,
        StringComparison.OrdinalIgnoreCase);

    internal bool Accepts(ATrustIdentity actor) => actor.Status == 1 && actor.DirectoryType == "qywechat" &&
        actor.AuthMethod == "auth/qywechat/https" && Directories.Contains(actor.DirectoryName, StringComparer.Ordinal);

    internal static ATrustPortal Load(IConfiguration config, IHostEnvironment environment)
    {
        var section = config.GetSection("ATrust");
        var path = section["ConfigurationFile"];
        if (!string.IsNullOrWhiteSpace(path))
        {
            using var file = File.OpenRead(path);
            using var settings = (ConfigurationRoot)new ConfigurationBuilder().AddJsonStream(file).Build();
            section = settings.GetRequiredSection("ATrust");
            return Validate(section.Get<ATrustPortal>()!, environment);
        }
        return section.GetValue<bool>("Enabled") ? Validate(section.Get<ATrustPortal>()!, environment) : new();
    }

    private static ATrustPortal Validate(ATrustPortal value, IHostEnvironment environment)
    {
        static bool OriginOnly(Uri? uri) => uri is { IsAbsoluteUri: true, Scheme: "https", PathAndQuery: "/", Fragment: "", UserInfo: "" };
        if (!value.Enabled || !OriginOnly(value.PublicOrigin) || !OriginOnly(value.Endpoint) ||
            value.PublicOrigin.HostNameType != UriHostNameType.Dns || value.PublicOrigin.Host == value.Endpoint.Host ||
            !IPAddress.TryParse(value.Gateway, out var peer) || IPAddress.IsLoopback(peer) ||
            peer.Equals(IPAddress.Any) || peer.Equals(IPAddress.IPv6Any) ||
            string.IsNullOrWhiteSpace(value.AppId) || string.IsNullOrWhiteSpace(value.AppSecret) ||
            value.Directories.Length == 0 || value.Directories.Any(d => string.IsNullOrWhiteSpace(d) || d.Contains('*')) ||
            value.SessionSeconds is < 30 or > 3600 || value.UseTestMemoryStore && !environment.IsDevelopment() ||
            value.AuthorizationMode is not ("Bindings" or "DirectSnapshot") ||
            value.AuthorizationMode == "DirectSnapshot" && string.IsNullOrWhiteSpace(value.ResourceName))
            throw new InvalidOperationException("零信任入口的配置不完整或无效。");
        return value;
    }
}

internal sealed class ATrustRequest
{
    public string Version { get; set; } = "anonymous";
    public DateTimeOffset? ExpiresAt { get; set; }
    public bool CanSwitch { get; set; }
    public PortalTarget? Selected { get; set; }
}

internal static class ATrustPortalExtensions
{
    internal static void AddATrustPortal(this IServiceCollection services)
    {
        services.AddSingleton(sp => ATrustPortal.Load(sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<IHostEnvironment>()));
        services.TryAddSingleton<IATrustExchange>(sp =>
        {
            var options = sp.GetRequiredService<ATrustPortal>();
            var logger = sp.GetRequiredService<ILogger<ATrustClient>>();
            // Do not apply the default retry handler, cookies, redirects or URL logging to single-use codes.
            var client = new HttpClient(new SocketsHttpHandler
            {
                AllowAutoRedirect = false, UseCookies = false, UseProxy = false,
                PooledConnectionLifetime = TimeSpan.FromMinutes(3)
            }) { Timeout = TimeSpan.FromSeconds(10) };
            return new ATrustClient(client, options.Endpoint, options.AppId, options.AppSecret,
                stage => logger.LogWarning("零信任身份兑换失败，阶段 {Stage}", stage));
        });
        services.AddSingleton<IDirectGrants>(sp => new FileGrants(sp.GetRequiredService<ATrustPortal>().ResourceName,
            "/run/atrust-grants/direct.json", TimeProvider.System));
        services.AddSingleton<PortalTickets>(sp =>
        {
            var options = sp.GetRequiredService<ATrustPortal>();
            var cache = sp.GetRequiredService<IConfiguration>().GetConnectionString("RedisCache");
            return new PortalTickets(options, sp.GetRequiredService<Microsoft.AspNetCore.DataProtection.IDataProtectionProvider>(),
                options.UseTestMemoryStore ? null : ConnectionMultiplexer.Connect(cache ?? throw new InvalidOperationException("零信任会话需要独立缓存。")));
        });
        services.AddScoped<ATrustFlow>();
    }

    internal static bool FromATrust(this HttpContext context) => context.Features.Get<ATrustRequest>() != null;

    internal static void UseATrustBoundary(this WebApplication app)
    {
        var options = app.Services.GetRequiredService<ATrustPortal>();
        app.Use(async (ctx, next) =>
        {
            var request = ctx.Request;
            var source = options.Enabled && options.IsSource(ctx.Connection.RemoteIpAddress);
            var publicHost = options.Enabled && options.IsHost(request.Host);
            if (source != publicHost)
            {
                ctx.Response.StatusCode = 403;
                return;
            }
            if (!source)
            {
                if (request.Path.StartsWithSegments("/sso/atrust")) { ctx.Response.StatusCode = 404; return; }
                await next(ctx);
                return;
            }
            if ((request.Host.Port ?? 443) != options.PublicOrigin.Port || request.Headers.ContainsKey("Authorization"))
            {
                ctx.Response.StatusCode = 403;
                return;
            }
            ctx.Features.Set(new ATrustRequest());
            request.Scheme = Uri.UriSchemeHttps;
            // Exclude the local Identity cookies and chunks even if a browser submits both sets.
            request.Headers.Cookie = string.Join("; ", request.Cookies
                .Where(c => c.Key == PortalTickets.Cookie || c.Key.EndsWith(".Antiforgery", StringComparison.Ordinal))
                .Select(c => $"{c.Key}={Uri.EscapeDataString(c.Value)}"));
            if (request.Path.Equals("/index.html")) request.Path = "/";
            if (request.Path.Value?.EndsWith(".html", StringComparison.OrdinalIgnoreCase) == true)
            { ctx.Response.StatusCode = 404; return; }
            ctx.Response.Headers["Referrer-Policy"] = "same-origin";
            await next(ctx);
        });
    }

    internal static void UseATrustIdentity(this WebApplication app)
    {
        var options = app.Services.GetRequiredService<ATrustPortal>();
        if (!options.Enabled) return;
        app.Use(async (ctx, next) =>
        {
            if (!ctx.FromATrust())
            {
                if (options.IsHost(ctx.Request.Host)) { ctx.Response.StatusCode = 403; return; }
                await next(ctx);
                return;
            }
            ctx.User = new ClaimsPrincipal(new ClaimsIdentity());
            var flow = ctx.RequestServices.GetRequiredService<ATrustFlow>();
            if (await flow.AuthorizeAsync(ctx)) await flow.ExecuteAsync(ctx, next);
        });
    }
}
