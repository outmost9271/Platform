using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using static System.Net.WebUtility;

namespace Platform.ATrustLab;

internal sealed record LabSession(string Nonce, ATrustIdentity? Actor = null, Guid? BindingId = null,
    Guid? Revision = null, string? Stamp = null)
{
    // Public display generation, not a session key or an antiforgery token.
    public Guid ViewId { get; init; } = Guid.NewGuid();
    public Guid? GrantRevision { get; init; }
    public DateTimeOffset ExpiresAt { get; init; }
}

// Never issue a Platform login cookie. The only resource on this listener is an identity check page.
internal sealed class LabFlow(LabOptions options, HttpClient http, ILabSessions sessions, IDirectGrants grants,
    AppDbContext db, ILogger<LabFlow> logger)
{
    private readonly ATrustClient _client = new(http, options.Endpoint, options.AppId, options.AppSecret,
        stage => logger.LogWarning("零信任票据兑换失败，阶段：{Stage}", stage));
    private const string Cookie = "__Host-ATrustLab";
    private const string Start = "/sso/atrust/start";
    private const string Callback = "/sso/atrust/callback";
    private const string Choose = "/sso/atrust/choose";
    private const string Logout = "/sso/atrust/logout";
    private const string Retry = "<a href=\"" + Start + "\">使用零信任重新登录</a>";
    private static readonly TimeSpan Pending = TimeSpan.FromMinutes(5);
    private readonly TimeSpan _active = TimeSpan.FromSeconds(options.SessionSeconds);
    private static string RandomToken() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
    private sealed record Choice(Guid Id, Guid Revision, Guid UserId, string Name, string? Stamp);

    public async Task HandleAsync(HttpContext ctx)
    {
        var resp = ctx.Response;
        resp.Headers.CacheControl = "no-store";
        // A no-referrer document sends Origin: null on ordinary browser form POSTs.
        // Only the clean form URL may be sent to this origin. Never forward callback parameters.
        resp.Headers["Referrer-Policy"] = ctx.Request.Path == "/" && !ctx.Request.QueryString.HasValue
            ? "same-origin" : "no-referrer";
        resp.Headers.ContentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
        resp.Headers.XContentTypeOptions = "nosniff";
        if (!options.Accepts(ctx)) { resp.StatusCode = 403; return; }
        try { await DispatchAsync(ctx); }
        catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { }
        catch (Exception ex) when (!resp.HasStarted)
        {
            // In particular, do not log the URL, the response body or exceptions containing request data.
            logger.LogError("零信任联调失败：{FailureType}", ex.GetType().Name);
            await Page(ctx, 503, "暂时无法完成验证", "请重新发起登录。" + Retry);
        }
    }

    private async Task DispatchAsync(HttpContext ctx)
    {
        var req = ctx.Request;
        var path = req.Path.Value;
        var key = req.Cookies[Cookie];
        if (key?.Length != 64 || !key.All(char.IsAsciiHexDigit)) key = null;
        if (HttpMethods.IsGet(req.Method) && path == Start)
        {
            // Entering from the portal is a new authentication, never reuse the previous employee.
            if (key != null) await sessions.ReadAsync(key, true);
            var state = RandomToken();
            await SetAsync(ctx, new LabSession(state), Pending);
            ctx.Response.Redirect(_client.Authorize(new Uri(options.PublicOrigin, Callback), state).AbsoluteUri);
            return;
        }
        if (path == Callback && HttpMethods.IsGet(req.Method))
        {
            var state = req.Query["state"];
            var code = req.Query["code"];
            var pending = key == null ? null : await sessions.ReadAsync(key, false);
            if (pending is not { Actor: null } || state.Count != 1 || code.Count != 1 ||
                string.IsNullOrWhiteSpace(code[0]) || pending.Nonce != state[0] || await sessions.ReadAsync(key!, true) != pending)
            {
                await Page(ctx, 403, "登录请求已失效", Retry);
                return;
            }
            ctx.Response.Cookies.Delete(Cookie, CookieOptions());
            var actor = await _client.ExchangeAsync(code[0]!, ctx.RequestAborted);
            if (!options.Allows(actor))
            {
                // Operator can verify the actual directory type and authentication path during supervised enrollment.
                logger.LogWarning("拒绝未核准的零信任登录。目录类型 {Type}，认证方式 {Method}", actor.DirectoryType, actor.AuthMethod);
                await Page(ctx, 403, "尚未获准联调", "请核对所属企业、扫码方式及测试名单。" + Retry);
                return;
            }
            var grant = await grants.RevisionAsync(actor.DirectoryName, actor.LoginName, ctx.RequestAborted);
            if (grant == null) { await GrantDenied(ctx); return; }
            var choices = await ChoicesAsync(actor, ctx.RequestAborted);
            if (choices.Length == 0) { await Unavailable(ctx); return; }
            if (choices.Length == 1) await SignInAsync(ctx, actor, choices[0], grant.Value);
            else await SetAsync(ctx, new LabSession(RandomToken(), actor) { GrantRevision = grant }, Pending);
            RedirectHome(ctx);
            return;
        }

        if (HttpMethods.IsGet(req.Method) && path == "/sso/atrust/signed-out")
        {
            await Page(ctx, 200, "已退出本次联调", "零信任仍可能在线，换人使用前请先退出零信任。" + Retry);
            return;
        }
        var get = HttpMethods.IsGet(req.Method) && path == "/";
        if (get && req.QueryString.HasValue) { RedirectHome(ctx); return; }
        var post = HttpMethods.IsPost(req.Method) && path is Choose or Logout;
        if (!get && !post) { ctx.Response.StatusCode = 404; return; }
        var session = key == null ? null : await sessions.ReadAsync(key, false);
        if (session?.Actor is not { } current)
        {
            await Page(ctx, get ? 200 : 403, "当前未登录", Retry);
            return;
        }
        if (post)
        {
            if (!req.HasFormContentType || req.Headers.Origin.ToString() != options.PublicOrigin.GetLeftPart(UriPartial.Authority))
            {
                logger.LogWarning("拒绝来源或格式不符的联调表单。");
                await Page(ctx, 403, "请求来源验证失败", Retry);
                return;
            }
            var form = await req.ReadFormAsync(ctx.RequestAborted);
            if (form["nonce"].Count != 1 || form["nonce"][0] != session.Nonce || await sessions.ReadAsync(key!, true) != session)
            {
                await Page(ctx, 403, "表单已失效", Retry);
                return;
            }
            ctx.Response.Cookies.Delete(Cookie, CookieOptions());
            if (path == Logout)
            {
                logger.LogInformation("退出联调：目录 {Directory}，登录名 {Login}，绑定 {Binding}",
                    current.DirectoryName, current.LoginName, session.BindingId);
                await Page(ctx, 200, "已退出本次联调", "零信任仍可能在线，换人使用前请先退出零信任。" + Retry,
                    signedOut: true);
                return;
            }
            if (session.GrantRevision is not { } revision || !options.Allows(current) ||
                await grants.RevisionAsync(current.DirectoryName, current.LoginName, ctx.RequestAborted) != revision)
            { await GrantDenied(ctx); return; }
            if (session.BindingId != null || form["choice"].Count != 1)
            { await Unavailable(ctx); return; }
            var selected = (await ChoicesAsync(current, ctx.RequestAborted))
                .SingleOrDefault(c => $"{c.Id:N}:{c.Revision:N}" == form["choice"][0]);
            if (selected == null) { await Unavailable(ctx); return; }
            await SignInAsync(ctx, current, selected, revision);
            RedirectHome(ctx);
            return;
        }

        if (session.GrantRevision == null || !options.Allows(current) ||
            await grants.RevisionAsync(current.DirectoryName, current.LoginName, ctx.RequestAborted) != session.GrantRevision)
        {
            await sessions.ReadAsync(key!, true);
            ctx.Response.Cookies.Delete(Cookie, CookieOptions());
            await GrantDenied(ctx);
            return;
        }
        var permitted = await ChoicesAsync(current, ctx.RequestAborted);
        var active = permitted.SingleOrDefault(c => c.Id == session.BindingId && c.Revision == session.Revision &&
            c.Stamp == session.Stamp);
        if (permitted.Length == 0 || session.BindingId != null && active == null)
        {
            await sessions.ReadAsync(key!, true);
            ctx.Response.Cookies.Delete(Cookie, CookieOptions());
            await Unavailable(ctx);
            return;
        }
        var who = $"<p>{HtmlEncode(current.DirectoryName)} · {HtmlEncode(current.LoginName)}</p>";
        var nonce = $"<input type=hidden name=nonce value=\"{session.Nonce}\">";
        var exit = $"<form method=post action=\"{Logout}\">{nonce}<button>退出本次联调</button></form>";
        if (active == null)
        {
            var buttons = string.Concat(permitted.Select(c =>
                $"<button name=choice value=\"{c.Id:N}:{c.Revision:N}\">{HtmlEncode(c.Name)}</button>"));
            await Page(ctx, 200, "选择登录身份", who + $"<form method=post action=\"{Choose}\">{nonce}{buttons}</form>" + exit, session);
        }
        else
        {
            var change = permitted.Length > 1 ? $"<a href=\"{Start}\">重新验证并切换身份</a>" : "";
            await Page(ctx, 200, "身份验证通过", who + $"<p>本地身份：{HtmlEncode(active.Name)}</p>" + change + exit, session);
        }
    }

    private Task<Choice[]> ChoicesAsync(ATrustIdentity actor, CancellationToken ct) =>
        (from b in db.ATrustBindings.AsNoTracking()
         join u in db.Users on b.UserId equals u.Id
         where b.DirectoryName == actor.DirectoryName && b.LoginName == actor.LoginName && b.Enabled
            && !u.IsDisabled && u.Role == Role.User && u.EmailConfirmed && u.SecurityStamp != null
            && u.NormalizedUserName != UserInfo.BuiltInAdministratorName.ToUpperInvariant()
            && (!u.LockoutEnabled || u.LockoutEnd == null || u.LockoutEnd <= DateTimeOffset.UtcNow)
         orderby u.UserName
         select new Choice(b.Id, b.Revision, u.Id, u.RealName + "（" + u.UserName + "）", u.SecurityStamp))
        .ToArrayAsync(ct);

    private async Task SignInAsync(HttpContext ctx, ATrustIdentity actor, Choice choice, Guid grant)
    {
        var session = new LabSession(RandomToken(), actor, choice.Id, choice.Revision, choice.Stamp) { GrantRevision = grant };
        await SetAsync(ctx, session, _active);
        logger.LogInformation("联调验证通过：目录 {Directory}，登录名 {Login}，本地用户 {LocalUser}，绑定 {Binding}",
            actor.DirectoryName, actor.LoginName, choice.UserId, choice.Id);
    }

    private static CookieOptions CookieOptions() => new()
    {
        HttpOnly = true, Secure = true, SameSite = SameSiteMode.Lax, Path = "/"
    };

    private async Task SetAsync(HttpContext ctx, LabSession value, TimeSpan ttl)
    {
        var key = RandomToken();
        await sessions.PutAsync(key, value with { ExpiresAt = DateTimeOffset.UtcNow + ttl }, ttl);
        ctx.Response.Cookies.Append(Cookie, key, CookieOptions());
    }

    private static void RedirectHome(HttpContext ctx)
    {
        ctx.Response.StatusCode = 303;
        ctx.Response.Headers.Location = "/";
    }

    private static Task GrantDenied(HttpContext ctx) => Page(ctx, 403, "无法确认应用授权",
        "当前授权不可用或已变更，请重新登录或联系管理员。" + Retry, retire: true);

    private static Task Unavailable(HttpContext ctx) => Page(ctx, 403, "没有可用的本地身份",
        "请联系管理员核对账号绑定。" + Retry, retire: true);

    private static Task Page(HttpContext ctx, int code, string heading, string content,
        LabSession? session = null, bool signedOut = false, bool retire = false)
    {
        var script = "";
        if (session != null || signedOut || retire)
        {
            var nonce = RandomToken();
            var policy = ctx.Response.Headers.ContentSecurityPolicy.ToString();
            ctx.Response.Headers.ContentSecurityPolicy = $"{policy}; script-src 'nonce-{nonce}'";
            // A hidden tab must not keep rendering a previous identity. Never poll the gateway
            // (that would also distort its inactivity timeout). Redis remains authoritative.
            var remaining = session == null ? 0 : Math.Max(0, (long)(session.ExpiresAt - DateTimeOffset.UtcNow).TotalMilliseconds);
            script = $$"""
                <script nonce="{{nonce}}">
                (() => {
                  const version = '{{session?.ViewId.ToString("N") ?? (retire ? "denied" : "logout")}}';
                  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('atrust-lab-view') : null;
                  if (version === 'logout' || version === 'denied') {
                    history.replaceState(null, '', version === 'logout' ? '/sso/atrust/signed-out' : '/');
                    channel?.postMessage(version);
                    return;
                  }
                  const main = document.querySelector('main');
                  const deadline = Date.now() + {{remaining}};
                  const clear = () => { main.hidden = true; main.replaceChildren(); };
                  const refresh = () => { clear(); location.replace('/'); };
                  if (channel) {
                    channel.onmessage = e => { if (e.data !== version) refresh(); };
                    channel.postMessage(version);
                  }
                  addEventListener('pagehide', () => { channel?.close(); clear(); });
                  addEventListener('pageshow', e => { if (e.persisted) refresh(); });
                  document.addEventListener('visibilitychange', () => {
                    if (!document.hidden && Date.now() >= deadline) refresh();
                  });
                  setTimeout(refresh, {{remaining}} + 200);
                })();
                </script>
                """;
        }
        ctx.Response.ContentType = "text/html; charset=utf-8";
        ctx.Response.StatusCode = code;
        return ctx.Response.WriteAsync($$"""
            <!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{{heading}} · 零信任联调</title>
            <style>body{font:16px/1.65 system-ui;color:#202b3c;background:#f5f7fa;margin:0}main{margin:12vh auto;max-width:28rem;padding:32px;background:white;border-radius:12px}small{color:#53657a}h1{font-size:24px}a,button{display:block;margin-top:14px;color:#1758b0}button{font:inherit;width:100%;background:#eff5fc;border:1px solid #c4d7f0;padding:10px;border-radius:5px;cursor:pointer}form+form button{background:white;color:#394458}</style>
            <main><small>CRM · 隔离联调，不含业务数据</small><h1>{{heading}}</h1>{{content}}</main>{{script}}</html>
            """, ctx.RequestAborted);
    }
}
