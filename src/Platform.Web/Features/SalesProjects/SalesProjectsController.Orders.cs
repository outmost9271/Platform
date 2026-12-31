using System.Data;
using System.Globalization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.SalesProjects;

public sealed partial class SalesProjectsController
{
    private const string SalesOrderTaken = "销售订单已关联其他项目，请重新选择";
    private sealed record SalesOrderOption(Guid Id, string? Number, string? Name, string? ProjectName,
        DateOnly? OrderDate, string? Amount, string? Currency, string? Status);

    // Read the current role, not the tracked user from before a possible wait for the project lock.
    private async Task<(bool Admin, bool Channels, bool SalesOrders)> RelatedAccess(CancellationToken token)
    {
        var role = await db.Users.Where(u => u.Id == ActorId && !u.IsDisabled)
            .Select(u => (Role?)u.Role).SingleOrDefaultAsync(token);
        if (role == Role.Admin) return (true, true, true);
        if (role != Role.User) return (false, false, false);
        var grants = await PermissionCatalog.GrantedCodes(db, ActorId).Distinct().ToArrayAsync(token);
        return (false, grants.Contains(PermissionCatalog.ChannelsAccess),
            grants.Contains(PermissionCatalog.ProjectsAccess) && grants.Contains(PermissionCatalog.SalesOrdersAccess));
    }

    private IQueryable<SalesOrder> CustomerOrders(Guid customerId) => db.Set<SalesOrder>().AsNoTracking()
        .Where(o => o.Active && db.Customers.Any(c => c.Id == customerId && c.FullName == o.CustomerName));

    private IQueryable<SalesOrder> AvailableOrders(Guid customerId) => CustomerOrders(customerId)
        .Where(o => !db.Set<SalesProjectOrder>().Any(link => link.OrderId == o.Id));

    private static string? OrderAmount(decimal? amount) => amount?.ToString(CultureInfo.InvariantCulture);

    private static Task<SalesOrderOption[]> OrderOptions(IQueryable<SalesOrder> orders, CancellationToken token) =>
        orders.OrderByDescending(o => o.OrderDate.HasValue).ThenByDescending(o => o.OrderDate).ThenBy(o => o.Id)
            .Select(o => new SalesOrderOption(o.Id, o.Number, o.Name, o.ProjectName, o.OrderDate,
                OrderAmount(o.Amount), o.Currency, o.Status)).ToArrayAsync(token);

    [HttpGet("{id:guid}/sales-order-options"), RequirePermission(PermissionCatalog.SalesOrdersAccess)]
    public async Task<IActionResult> SalesOrderOptions(Guid id, CancellationToken token)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var project = await db.SalesProjects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == id, token);
        if (project == null) return NotFound();
        if (!CanManageProject(project.OwnerId, await Actor(token))) return Forbid();
        if (project.Stage == SalesProjectRules.ClosedStage) return Conflict(Error("项目已完结，仅支持查看"));
        if (project.Stage != SalesProjectRules.ClosingStage || project.Read().EarlyClosingFrom.HasValue)
            return BadRequest(Error("请按正常流程进入「项目完结」后选择销售订单"));
        return Ok(await OrderOptions(AvailableOrders(project.CustomerId), token));
    }

    private Task<SalesOrderOption[]> SelectedOrders(SalesProject project, ProjectContent content, CancellationToken token)
    {
        if (project.Result == "won")
            return OrderOptions(CustomerOrders(project.CustomerId).Where(o => db.Set<SalesProjectOrder>()
                .Any(link => link.OrderId == o.Id && link.ProjectId == project.Id)), token);
        if (project.Result == "open" && content.Stages.GetValueOrDefault(SalesProjectRules.ClosingStage)?.SalesOrderIds is { Length: > 0 } ids)
            return OrderOptions(AvailableOrders(project.CustomerId).Where(o => ids.Contains(o.Id)), token);
        return Task.FromResult<SalesOrderOption[]>([]);
    }

    // ChangeCore holds the project lock. Keep the customer's full name and the selected orders stable
    // through commit. Lock overlapping selections in the same order, regardless of draft order.
    private async Task<IActionResult?> ValidateSalesOrders(SalesProject project, Guid[] ids, CancellationToken token)
    {
        var access = await RelatedAccess(token);
        if (!access.SalesOrders || !access.Admin && project.OwnerId != ActorId) return Forbid();
        var locked = await db.Database.SqlQuery<Guid>($"""
            SELECT o."Id" AS "Value" FROM "SalesOrders" o
            JOIN "Customers" c ON c."Id" = {project.CustomerId} AND c."FullName" = o."CustomerName"
            WHERE o."Active" AND o."Id" = ANY({ids})
            ORDER BY o."Id" FOR SHARE OF c FOR UPDATE OF o
            """).ToArrayAsync(token);
        if (locked.Length != ids.Length) return BadRequest(Error("销售订单已失效或客户全称不一致，请重新选择"));
        // A competing completion may have committed while we waited. Use a new READ COMMITTED snapshot.
        if (await db.Set<SalesProjectOrder>().AnyAsync(link => ids.Contains(link.OrderId), token))
            return BadRequest(Error(SalesOrderTaken));
        return null;
    }
}
