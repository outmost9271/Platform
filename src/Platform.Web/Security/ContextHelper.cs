using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Security.Tokens;

namespace Platform.Web.Security;

public static class ContextHelper
{
    // A business query may recheck permissions after waiting for a lock. It must see revocation,
    // but must not adopt a promotion that happened after RequirePrivilege authorized this request.
    internal static IQueryable<UserInfo> ActiveActor(AppDbContext db, Guid id)
    {
        var active = db.Users.AsNoTracking().Where(u => u.Id == id && !u.IsDisabled);
        if (db.Users.Local.FindEntry(id)?.Entity is { } actor)
            active = active.Where(u => u.Role == actor.Role && u.SecurityStamp == actor.SecurityStamp);
        return active;
    }

    /// <summary>
    /// Checks if the current request has the specified privilege.
    /// </summary>
    /// <param name="context">The request context.</param>
    /// <param name="privilege">The privilege to check against.</param>
    /// <returns></returns>
    private static async Task<bool> HasPrivilege(HttpContext context, Role privilege)
    {
        if (privilege == Role.Admin && context.FromATrust()) return false;
        var userId = context.User.FindFirstValue(ClaimTypes.NameIdentifier);

        if (context.User.Identity?.IsAuthenticated is not true || !Guid.TryParse(userId, out var id))
            return false;

        var dbContext = context.RequestServices.GetRequiredService<AppDbContext>();
        return await ActiveActor(dbContext, id).AnyAsync(user =>
            user.Role == Role.Admin || user.Role == Role.User && privilege == Role.User, context.RequestAborted);
    }

    /// <summary>
    /// Checks if the current request has a valid token.
    /// </summary>
    /// <param name="context">The request context.</param>
    /// <returns></returns>
    public static async Task<bool> HasValidToken(HttpContext context)
    {
        if (context.FromATrust()) return false;
        var value = context.Request.Headers.Authorization.FirstOrDefault()?.Split(' ');

        if (value is not ["Bearer", { Length: > 0 } token])
            return false;

        var tokenService = context.RequestServices.GetRequiredService<ITokenService>();
        return await tokenService.ValidateToken(token);
    }

    /// <summary>
    /// Checks if the current request has <see cref="Role.Admin" /> privileges.
    /// </summary>
    /// <param name="context">The request context.</param>
    /// <returns></returns>
    public static Task<bool> HasAdmin(HttpContext context) => HasPrivilege(context, Role.Admin);

    /// <summary>
    /// Checks if the current request has <see cref="Role.User" /> privileges.
    /// </summary>
    /// <param name="context">The request context.</param>
    /// <returns></returns>
    public static Task<bool> HasUser(HttpContext context) => HasPrivilege(context, Role.User);
}
