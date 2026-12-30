using System.ComponentModel.DataAnnotations;
using System.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Security;

namespace Platform.Web.Features.SalesOrders;

[ApiController, Route("api/sales-orders"), RequirePermission(PermissionCatalog.SalesOrdersAccess)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class SalesOrdersController(AppDbContext db) : ControllerBase
{
    private const int PageSize = 30;
    private IQueryable<SalesOrder> ActiveOrders => db.Set<SalesOrder>().AsNoTracking().Where(o => o.Active);

    // The application's default DateTimeOffset converter writes Unix milliseconds.
    private static string? Iso(DateTimeOffset? value) => value?.ToString("O");

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken token, [FromQuery, StringLength(200)] string? search = null,
        [FromQuery] string? ownerId = null, [FromQuery] string? status = null, [FromQuery, Range(1, 1000000)] int page = 1)
    {
        if (search?.Contains('\0') == true || ownerId?.Contains('\0') == true || status?.Contains('\0') == true)
            return BadRequest();

        var query = ActiveOrders;
        if (ownerId?.Trim() is { Length: > 0 } owner) query = query.Where(o => o.OwnerId == owner);
        if (status?.Trim() is { Length: > 0 } state) query = query.Where(o => o.Status == state);
        if (search?.Trim() is { Length: > 0 } term)
        {
            var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            query = query.Where(o => EF.Functions.ILike(o.SourceId, pattern, "\\") ||
                EF.Functions.ILike(o.OwnerName, pattern, "\\") ||
                o.Number != null && EF.Functions.ILike(o.Number, pattern, "\\") ||
                o.Name != null && EF.Functions.ILike(o.Name, pattern, "\\") ||
                o.CustomerName != null && EF.Functions.ILike(o.CustomerName, pattern, "\\") ||
                o.ProjectName != null && EF.Functions.ILike(o.ProjectName, pattern, "\\"));
        }

        // A sync can replace the active set and finish its run while the list is being read.
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(o => o.OrderDate.HasValue).ThenByDescending(o => o.OrderDate).ThenBy(o => o.Id)
            .Skip((page - 1) * PageSize).Take(PageSize)
            .Select(o => new
            {
                o.Id, o.SourceId, o.Number, o.Name, o.OwnerId, o.OwnerName, o.CustomerName, o.Amount, o.Currency,
                o.OrderDate, o.Status, o.ProjectName, sourceModifiedAt = Iso(o.SourceModifiedAt), syncedAt = Iso(o.SyncedAt)
            }).ToArrayAsync(token);
        var owners = await ActiveOrders.GroupBy(o => o.OwnerId).Select(group => new
        {
            id = group.Key,
            name = group.OrderByDescending(o => o.SyncedAt).ThenBy(o => o.Id).Select(o => o.OwnerName).First()
        }).OrderBy(o => o.name).ThenBy(o => o.id).ToArrayAsync(token);
        var statuses = await ActiveOrders.Where(o => o.Status != null && o.Status != "").Select(o => o.Status)
            .Distinct().OrderBy(s => s).ToArrayAsync(token);
        var lastSyncedAt = await db.Set<SyncRun>()
            .Where(r => r.Rules == SyncRun.SalesOrders && r.Mode == "apply" && (r.Status == "succeeded" || r.Status == "warning"))
            .MaxAsync(r => r.FinishedAt, token);
        await snapshot.CommitAsync(token);
        return Ok(new { items, page, pageSize = PageSize, total, owners, statuses, lastSyncedAt = Iso(lastSyncedAt) });
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Details(Guid id, CancellationToken token)
    {
        var admin = await ContextHelper.HasAdmin(HttpContext);
        var history = HttpContext.RequestServices.GetRequiredService<SyncHistory>();
        var order = await ActiveOrders.Where(o => o.Id == id).Select(o => new
        {
            o.Id, o.SourceId, o.Number, o.Name, o.OwnerId, o.OwnerName, o.CustomerName, o.Amount, o.Currency,
            o.OrderDate, o.Status, o.ProjectName, o.Remark, sourceModifiedAt = Iso(o.SourceModifiedAt), syncedAt = Iso(o.SyncedAt),
            webFields = SalesOrder.ReadWebFields(history, admin ? o.WebFields : null)
        }).SingleOrDefaultAsync(token);
        return order == null ? NotFound() : Ok(order);
    }
}
