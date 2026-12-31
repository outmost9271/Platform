using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.MarketingPlans;

internal sealed record MarketingAccess(Guid? PrimaryGroupId, bool IsAdmin, bool CanUseChannels)
{
    public static IQueryable<UserInfo> ActiveUsers(AppDbContext db) =>
        db.Users.AsNoTracking().Where(u => u.EmailConfirmed && !u.IsDisabled);

    public IQueryable<Department> VisibleGroups(AppDbContext db, Guid actorId) => db.Departments.AsNoTracking()
        .Where(d => IsAdmin || d.Id == PrimaryGroupId || d.LeaderId == actorId);

    // Resolve authorization in the same snapshot as the plans and business records.
    public static async Task<MarketingAccess?> ForActor(AppDbContext db, Guid actorId, CancellationToken token)
    {
        var actor = await ContextHelper.ActiveActor(db, actorId).Where(u => u.EmailConfirmed)
            .Select(u => new { u.Role, u.PrimaryDepartmentId }).SingleOrDefaultAsync(token);
        if (actor == null) return null;
        if (actor.Role == Role.Admin) return new(actor.PrimaryDepartmentId, true, true);
        if (actor.Role != Role.User) return null;

        var grants = await PermissionCatalog.GrantedCodes(db, actorId).Distinct().ToArrayAsync(token);
        if (!grants.Contains(PermissionCatalog.ProjectsAccess)) return null;
        return new(actor.PrimaryDepartmentId, false, grants.Contains(PermissionCatalog.ChannelsAccess));
    }
}
