using System.Security.Claims;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Localization;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Features.ServiceTickets;
using Platform.Web.Infrastructure.Logging;
using Serilog;

namespace Platform.Web.Security;

/// <summary>
/// Authorization filter for privilege
/// </summary>
/// <param name="privilege"> The privilege required </param>
/// <param name="allowToken"> Whether to allow token authentication </param>
/// <param name="permission"> Optional business permission required for standard accounts </param>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public class RequirePrivilegeAttribute(Role privilege, bool allowToken = false, string? permission = null)
    : Attribute, IAsyncAuthorizationFilter
{
    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var logger =
            context.HttpContext.RequestServices.GetRequiredService<ILogger<RequirePrivilegeAttribute>>();

        // Admin-only actions also exist outside /api/admin (tokens, uploads, approval settings, contracts).
        var portal = context.HttpContext.Features.Get<ATrustRequest>();
        if (portal != null && (privilege == Role.Admin || allowToken))
        {
            context.Result = new Microsoft.AspNetCore.Mvc.StatusCodeResult(StatusCodes.Status403Forbidden);
            return;
        }

        if (allowToken && await ContextHelper.HasValidToken(context.HttpContext))
            return;

        var dbContext = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
        var localizer =
            context.HttpContext.RequestServices.GetRequiredService<IStringLocalizer<Program>>();
        var diagnosticContext =
            context.HttpContext.RequestServices.GetRequiredService<IDiagnosticContext>();

        var id = context.HttpContext.User.FindFirstValue(ClaimTypes.NameIdentifier);

        UserInfo? user = null;

        if (id is not null && context.HttpContext.User.Identity?.IsAuthenticated is true &&
            Guid.TryParse(id, out var guid))
            user = await dbContext.Users.SingleOrDefaultAsync(u => u.Id == guid);

        // Never inherit a new account type between gateway authentication and MVC authorization.
        if (user is null || portal != null && portal.Selected?.Matches(user) != true)
        {
            context.Result = AccessError(context, StatusCodes.Status401Unauthorized, "login_required", localizer[nameof(Resources.Program.Auth_LoginRequired)]);
            return;
        }

        diagnosticContext.Set("UserId", user.Id);
        diagnosticContext.Set("UserName", user.UserName ?? "Anonymous");

        if (context.HttpContext.Connection.RemoteIpAddress is { } ip)
            diagnosticContext.Set("IP", ip);

        var allowed = !user.IsDisabled && (user.Role == Role.Admin ||
            user.Role == Role.User && privilege == Role.User &&
            (permission is null || await PermissionCatalog.HasGrantAsync(dbContext, user.Id, permission,
                context.HttpContext.RequestAborted)));

        if (allowed)
        {
            if (DateTimeOffset.UtcNow - user.LastVisitedUtc > TimeSpan.FromSeconds(5))
            {
                user.UpdateByHttpContext(context.HttpContext);
                await dbContext.SaveChangesAsync(); // avoid to update ConcurrencyStamp
            }
            return;
        }

        if (privilege == Role.Admin || permission is not null)
            logger.Log(
                StaticLocalizer[nameof(Resources.Program.Auth_PathAccessForbidden),
                    context.HttpContext.Request.Path], user,
                TaskStatus.Denied);

        context.Result = AccessError(context, StatusCodes.Status403Forbidden, "forbidden", localizer[nameof(Resources.Program.Auth_AccessForbidden)]);
    }

    private static Microsoft.AspNetCore.Mvc.IActionResult AccessError(AuthorizationFilterContext context, int status, string code, string message) =>
        context.ActionDescriptor.RouteValues.TryGetValue("controller", out var controller) && controller == "ServiceTickets"
            ? ServiceTicketWrites.Error(context.HttpContext, status, code, message)
            : RequestResponse.Result(message, status);
}

/// <summary>
/// User required
/// </summary>
public class RequireUserAttribute() : RequirePrivilegeAttribute(Role.User);

/// <summary>
/// An explicit business permission, or a global administrator account.
/// </summary>
public sealed class RequirePermissionAttribute(string permission) : RequirePrivilegeAttribute(Role.User, permission: permission);

/// <summary>
/// Admin privilege required
/// </summary>
public class RequireAdminAttribute() : RequirePrivilegeAttribute(Role.Admin);

/// <summary>
/// Admin privilege required, but allow token authentication
/// </summary>
public class RequireAdminOrTokenAttribute() : RequirePrivilegeAttribute(Role.Admin, true);
