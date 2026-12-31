using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Platform.Web.Features.Account.Models;
using StackExchange.Redis;
using Role = Platform.Web.Shared.Role;

namespace Platform.Web.Features.ATrust;

internal sealed record PortalTarget(Guid Id, Guid Revision, Guid UserId, Role Role, string Stamp, string Title)
{
    internal bool Matches(UserInfo user) => UserId == user.Id && Role == user.Role && Stamp == user.SecurityStamp &&
        ATrustBinding.Supports(user.Role, user.UserName, user.NormalizedUserName) && !user.IsDisabled && user.EmailConfirmed &&
        (!user.LockoutEnabled || user.LockoutEnd == null || user.LockoutEnd <= DateTimeOffset.UtcNow);
}

internal sealed record PortalTicket(string Status, string ReturnTo = "/reports", ATrustIdentity? Actor = null,
    Guid? Grant = null, PortalTarget? Selected = null, PortalTarget[]? Offered = null)
{
    public string Version { get; init; } = Guid.NewGuid().ToString("N");
    public string Nonce { get; init; } = PortalTickets.Token();
    public DateTimeOffset ExpiresAt { get; init; }
    public override string ToString() => Status;
}

// Opaque host-only cookie. Tickets are server-side, purpose-separated from ASP.NET Identity,
// with an absolute lifetime. GETDEL also arbitrates concurrent callbacks and selection submits.
internal sealed class PortalTickets : IDisposable
{
    internal const string Cookie = "__Host-PlatformATrust";
    private readonly ConnectionMultiplexer? _redis;
    private readonly IDataProtector _protector;
    private readonly ConcurrentDictionary<string, string>? _test;
    private readonly string _prefix;

    public PortalTickets(ATrustPortal options, IDataProtectionProvider provider, ConnectionMultiplexer? redis)
    {
        _redis = redis;
        if (redis == null)
        {
            if (!options.UseTestMemoryStore) throw new InvalidOperationException("零信任会话缓存不可用。");
            _test = new();
        }
        _prefix = "platform:atrust:v2:" + GrantSnapshot.Fingerprint(options.Origin, options.AppId, options.AuthorizationMode) + ":";
        _protector = provider.CreateProtector(_prefix);
    }

    internal static string Token() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
    private static CookieOptions Attributes() => new()
    {
        Secure = true, HttpOnly = true, Path = "/", SameSite = SameSiteMode.Lax, IsEssential = true
    };

    internal async Task IssueAsync(HttpContext ctx, PortalTicket ticket, int seconds = 300)
    {
        var id = Token();
        var body = _protector.Protect(JsonSerializer.Serialize(ticket with { ExpiresAt = DateTimeOffset.UtcNow.AddSeconds(seconds) }));
        if (_test != null) _test[_prefix + id] = body;
        else if (!await _redis!.GetDatabase().StringSetAsync(_prefix + id, body, TimeSpan.FromSeconds(seconds)))
            throw new InvalidOperationException("零信任会话无法保存。");
        ctx.Response.Cookies.Append(Cookie, id, Attributes());
    }

    internal async Task<PortalTicket?> ReadAsync(HttpContext ctx, bool consume = false)
    {
        var id = ctx.Request.Cookies[Cookie];
        if (id?.Length != 64 || !id.All(char.IsAsciiHexDigit)) return null;
        var key = _prefix + id;
        string? body;
        if (_test != null) body = consume ? _test.TryRemove(key, out var value) ? value : null : _test.GetValueOrDefault(key);
        else
        {
            var db = _redis!.GetDatabase();
            body = consume ? (string?)await db.StringGetDeleteAsync(key) : (string?)await db.StringGetAsync(key);
        }
        if (body == null) return null;
        try
        {
            var ticket = JsonSerializer.Deserialize<PortalTicket>(_protector.Unprotect(body));
            return ticket?.ExpiresAt > DateTimeOffset.UtcNow ? ticket : null;
        }
        catch (Exception ex) when (ex is CryptographicException or JsonException) { return null; }
    }

    public void Dispose() => _redis?.Dispose();
}
