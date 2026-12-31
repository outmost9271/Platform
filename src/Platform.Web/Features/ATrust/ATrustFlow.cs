using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Logging;

namespace Platform.Web.Features.ATrust;

internal sealed class ATrustFlow(ATrustPortal settings, PortalTickets tickets, IATrustExchange exchange,
    IDirectGrants grants, AppDbContext db, SignInManager<UserInfo> signIn, ILogger<ATrustFlow> logger)
{
    private const string Prefix = "/sso/atrust";
    private const string Login = "/account/login";
    private string? _audit;

    internal async Task<bool> AuthorizeAsync(HttpContext ctx)
    {
        ctx.Response.Headers.CacheControl = "no-store";
        try { return await HandleAsync(ctx); }
        catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { return false; }
        catch (Exception ex) when (!ctx.Response.HasStarted)
        {
            // Never log query strings, response data, headers or exception messages from the provider.
            logger.LogWarning("零信任认证不可用：{Failure}", ex.GetType().Name);
            ctx.Response.StatusCode = 503;
            await ctx.Response.WriteAsJsonAsync(new { status = "unavailable" });
            return false;
        }
    }

    internal async Task ExecuteAsync(HttpContext ctx, RequestDelegate next)
    {
        try { await next(ctx); }
        finally
        {
            if (_audit != null)
                logger.Log($"{_audit} 状态 {ctx.Response.StatusCode}", ctx,
                    ctx.Response.StatusCode < 400 ? TaskStatus.Success : TaskStatus.Denied);
        }
    }

    private async Task<bool> HandleAsync(HttpContext ctx)
    {
        var request = ctx.Request;
        var path = request.Path.Value?.TrimEnd('/') ?? "";
        var get = HttpMethods.IsGet(request.Method);
        var post = HttpMethods.IsPost(request.Method);
        var endpoint = ctx.GetEndpoint()?.Metadata.GetMetadata<ControllerActionDescriptor>();
        var view = ctx.Features.Get<ATrustRequest>()!;
        var api = request.Path.StartsWithSegments("/api");
        var sso = request.Path.StartsWithSegments(Prefix);
        var loginPage = path.Equals(Login, StringComparison.OrdinalIgnoreCase);
        if (sso) ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
        if (request.Path.StartsWithSegments("/hub") || request.Path.StartsWithSegments("/admin") ||
            request.Path.StartsWithSegments("/api/admin") || request.Path.StartsWithSegments("/api/tokens") ||
            request.Path.StartsWithSegments("/api/captcha") || request.Path.StartsWithSegments("/api/passkey") ||
            endpoint?.ControllerName is "Passkey" or "ApiToken" ||
            (endpoint?.ControllerName == "Account" || request.Path.StartsWithSegments("/api/account")) &&
            endpoint?.ActionName is not ("Profile" or "LogOut"))
            return Fail(ctx, 403);
        if (get && path == Prefix + "/start")
            return await StartAsync(ctx, "/reports");
        if (get && path == Prefix + "/callback") return await CallbackAsync(ctx);
        if (get && (path.Equals("/api/config", StringComparison.OrdinalIgnoreCase) ||
                    path.Equals("/favicon.webp", StringComparison.OrdinalIgnoreCase))) return true;
        if (sso && !(get && path == Prefix + "/session" || post && path is Prefix + "/choose" or Prefix + "/logout"))
            return Fail(ctx, 404);

        var ticket = await tickets.ReadAsync(ctx);
        var status = ticket?.Status ?? (request.Cookies.ContainsKey(PortalTickets.Cookie) ? "expired" : "anonymous");
        var write = !get && !HttpMethods.IsHead(request.Method);
        if (write && request.Headers.Origin.ToString() != settings.Origin) return Fail(ctx, 403);
        if (post && endpoint?.ControllerName == "Account" && endpoint.ActionName == "LogOut")
        {
            if (ticket?.Status != "authenticated" || !MatchesView(ctx, ticket)) return Fail(ctx, 401);
            if (!await ConsumeAsync(ctx, ticket)) return Fail(ctx, 409);
            await SignOutAsync(ctx, ticket);
            ctx.Response.StatusCode = 200;
            return false;
        }
        if (sso && post) return await SubmitAsync(ctx, path, ticket);

        List<PortalTarget>? allowed = null;
        if (ticket?.Actor is { } actor)
        {
            allowed = await EligibleAsync(actor, ticket.Grant, ctx.RequestAborted);
            if (allowed.Count == 0 || (ticket.Selected != null && !allowed.Any(c => SameAccount(c, ticket.Selected))))
            {
                if (await ConsumeAsync(ctx, ticket)) await tickets.IssueAsync(ctx, new PortalTicket("denied"));
                status = "denied";
                ticket = null;
            }
        }
        if (sso && get)
        {
            var picking = status == "choose" && ticket?.Offered != null;
            var choices = picking ? ticket!.Offered!.Where(c => allowed!.Any(a => SameAccount(a, c)))
                .Select(c => new { id = c.Id.ToString("N"), title = c.Title }).ToArray() : [];
            if (picking && choices.Length == 0) status = "denied";
            await ctx.Response.WriteAsJsonAsync(new { status, nonce = picking ? ticket!.Nonce : null, choices,
                version = ticket?.Version ?? "anonymous" });
            return false;
        }
        if (loginPage && get && status != "authenticated")
        {
            view.Version = ticket?.Version ?? "anonymous";
            return true;
        }
        var document = get && !api && endpoint == null && !Path.HasExtension(path);
        if (status != "authenticated" || ticket?.Selected is not { } target || ticket.Actor == null)
        {
            if (!document) return Fail(ctx, 401);
            if (status == "anonymous") return await StartAsync(ctx, SafeTarget(request));
            return Redirect(ctx, Login);
        }
        // A fresh entry via the public domain or application center must check the upstream identity.
        if (document && path.Length == 0) return await StartAsync(ctx, "/reports");
        if (document && request.Path.StartsWithSegments("/account") &&
            !path.Equals("/account/profile", StringComparison.OrdinalIgnoreCase)) return Redirect(ctx, "/reports");
        if ((write || request.Headers.ContainsKey("X-ATrust-View")) && !MatchesView(ctx, ticket))
            return Fail(ctx, 401);
        var user = await db.Users.AsNoTracking().SingleOrDefaultAsync(u => u.Id == target.UserId, ctx.RequestAborted);
        if (user == null || !target.Matches(user) || !await signIn.CanSignInAsync(user)) return Fail(ctx, 401);
        var principal = await signIn.CreateUserPrincipalAsync(user);
        if (principal.Identity is not ClaimsIdentity identity) return Fail(ctx, 401);
        identity.AddClaim(new Claim(ClaimTypes.AuthenticationMethod, "ATrust"));
        ctx.User = principal;
        view.Version = ticket.Version;
        view.Selected = target;
        view.ExpiresAt = ticket.ExpiresAt;
        view.CanSwitch = allowed!.Count > 1;
        if (write && endpoint != null) _audit = $"零信任 {ActorLabel(ticket)} {endpoint.ControllerName}.{endpoint.ActionName}";
        return true;
    }

    private async Task<bool> StartAsync(HttpContext ctx, string returnTo)
    {
        if (ctx.Request.Cookies.ContainsKey(PortalTickets.Cookie)) await tickets.ReadAsync(ctx, true);
        var pending = new PortalTicket("pending", returnTo);
        var uri = exchange.Authorize(new Uri(settings.PublicOrigin, Prefix + "/callback"), pending.Nonce);
        await tickets.IssueAsync(ctx, pending);
        ctx.Response.Redirect(uri.AbsoluteUri);
        return false;
    }

    private async Task<bool> CallbackAsync(HttpContext ctx)
    {
        var state = ctx.Request.Query["state"];
        var code = ctx.Request.Query["code"];
        var pending = await tickets.ReadAsync(ctx);
        if (pending?.Status != "pending" || state.Count != 1 || state[0] != pending.Nonce ||
            code.Count != 1 || string.IsNullOrWhiteSpace(code[0]) || !await ConsumeAsync(ctx, pending))
            return Redirect(ctx, Login);
        ATrustIdentity actor;
        try { actor = await exchange.ExchangeAsync(code[0]!, ctx.RequestAborted); }
        catch (InvalidOperationException) { return await StopAsync(ctx, "unavailable"); }
        if (!settings.Accepts(actor)) return await StopAsync(ctx, "denied");
        var grant = await GrantAsync(actor, ctx.RequestAborted);
        if (!grant.HasValue) return await StopAsync(ctx, "denied");
        var choices = await EligibleAsync(actor, grant, ctx.RequestAborted);
        if (choices.Count == 0) return await StopAsync(ctx, "denied");
        if (choices.Count == 1) return await SignInAsync(ctx, actor, grant.Value, choices[0], pending.ReturnTo);
        await tickets.IssueAsync(ctx, new PortalTicket("choose", pending.ReturnTo, actor, grant, Offered: choices.ToArray()));
        return Redirect(ctx, Login);
    }

    private async Task<bool> SubmitAsync(HttpContext ctx, string path, PortalTicket? ticket)
    {
        if (ticket is not { Status: "choose", Actor: not null, Offered: not null, Grant: not null } ||
            !ctx.Request.HasFormContentType || ctx.Request.ContentLength is null or > 2048) return Fail(ctx, 403);
        var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);
        if (form["nonce"].Count != 1 || form["nonce"][0] != ticket.Nonce || !await ConsumeAsync(ctx, ticket))
            return Fail(ctx, 403);
        if (path == Prefix + "/logout")
        {
            await SignOutAsync(ctx, ticket);
            return Redirect(ctx, Login);
        }
        var offered = form["choice"].Count == 1 ? ticket.Offered.SingleOrDefault(c => c.Id.ToString("N") == form["choice"][0]) : null;
        if (offered == null) return await StopAsync(ctx, "denied");
        return await SignInAsync(ctx, ticket.Actor, ticket.Grant.Value, offered, ticket.ReturnTo);
    }

    private async Task<bool> SignInAsync(HttpContext ctx, ATrustIdentity actor, Guid grant, PortalTarget target, string returnTo)
    {
        var fresh = await EligibleAsync(actor, grant, ctx.RequestAborted);
        if (!fresh.Any(c => SameAccount(c, target))) return await StopAsync(ctx, "denied");
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == target.UserId, ctx.RequestAborted);
        if (user == null || !target.Matches(user) || !await signIn.CanSignInAsync(user)) return await StopAsync(ctx, "denied");
        user.LastSignedInUtc = DateTimeOffset.UtcNow;
        user.UpdateByHttpContext(ctx);
        await db.SaveChangesAsync(ctx.RequestAborted);
        var ticket = new PortalTicket("authenticated", returnTo, actor, grant, target);
        await tickets.IssueAsync(ctx, ticket, settings.SessionSeconds);
        logger.Log($"零信任登录 {ActorLabel(ticket)}", user, TaskStatus.Success);
        return Redirect(ctx, returnTo);
    }

    private async Task SignOutAsync(HttpContext ctx, PortalTicket ticket)
    {
        await tickets.IssueAsync(ctx, new PortalTicket("signedOut"), settings.SessionSeconds);
        logger.Log($"零信任退出本平台 {ActorLabel(ticket)}", ctx, TaskStatus.Success);
    }

    private ValueTask<Guid?> GrantAsync(ATrustIdentity actor, CancellationToken token) =>
        settings.AuthorizationMode == "DirectSnapshot"
            ? grants.RevisionAsync(actor.DirectoryName, actor.LoginName, token)
            : ValueTask.FromResult<Guid?>(Guid.Empty);

    private async Task<List<PortalTarget>> EligibleAsync(ATrustIdentity actor, Guid? grant, CancellationToken ct)
    {
        if (!settings.Accepts(actor) || grant == null || await GrantAsync(actor, ct) != grant) return [];
        var candidates = await (from b in db.ATrustBindings.AsNoTracking()
            join u in db.Users on b.UserId equals u.Id
            where b.DirectoryName == actor.DirectoryName && b.LoginName == actor.LoginName && b.Enabled
                && !u.IsDisabled && u.EmailConfirmed && u.SecurityStamp != null && u.SecurityStamp != "" && u.UserName != null
                && (!u.LockoutEnabled || u.LockoutEnd == null || u.LockoutEnd <= DateTimeOffset.UtcNow)
            orderby u.UserName
            select new { b.Id, b.Revision, b.UserId, u.Role, u.UserName, u.NormalizedUserName, u.RealName, u.SecurityStamp })
            .ToListAsync(ct);
        return candidates.Where(c => ATrustBinding.Supports(c.Role, c.UserName, c.NormalizedUserName))
            .Select(c => new PortalTarget(c.Id, c.Revision, c.UserId, c.Role, c.SecurityStamp!,
                c.RealName == "" ? c.UserName! : c.RealName + "（" + c.UserName + "）")).ToList();
    }

    private async Task<bool> ConsumeAsync(HttpContext ctx, PortalTicket ticket) =>
        (await tickets.ReadAsync(ctx, true))?.Version == ticket.Version;

    private static bool MatchesView(HttpContext ctx, PortalTicket ticket) =>
        ctx.Request.Headers["X-ATrust-View"].ToString() == ticket.Version;

    private static string ActorLabel(PortalTicket t) =>
        $"{t.Actor!.DirectoryName}/{t.Actor.LoginName} → 用户 {t.Selected?.UserId}，绑定 {t.Selected?.Id}";

    private static bool SameAccount(PortalTarget x, PortalTarget y) => x.Id == y.Id && x.Revision == y.Revision &&
        x.UserId == y.UserId && x.Role == y.Role && x.Stamp == y.Stamp;

    private static string SafeTarget(HttpRequest request)
    {
        var path = request.Path.ToUriComponent();
        if (path is not ("/reports" or "/customers" or "/suppliers" or "/channels" or "/marketing" or "/projects" or "/projects/approvals") &&
            !path.StartsWith("/reports/service-tickets/", StringComparison.Ordinal)) return "/reports";
        return request.QueryString.ToString().Length <= 2048 ? path + request.QueryString : path;
    }

    private async Task<bool> StopAsync(HttpContext ctx, string status)
    {
        await tickets.IssueAsync(ctx, new PortalTicket(status));
        return Redirect(ctx, Login);
    }

    private static bool Redirect(HttpContext ctx, string dest)
    {
        ctx.Response.StatusCode = 303;
        ctx.Response.Headers.Location = dest;
        return false;
    }

    private static bool Fail(HttpContext ctx, int status)
    {
        ctx.Response.StatusCode = status;
        return false;
    }
}
