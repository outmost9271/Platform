using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Net.Mime;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Storage;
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
        var canReadProjects = admin || await PermissionCatalog.HasGrantAsync(db,
            Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!), PermissionCatalog.ProjectsAccess, token);
        var history = HttpContext.RequestServices.GetRequiredService<SyncHistory>();
        var order = await ActiveOrders.Where(o => o.Id == id).Select(o => new
        {
            o.Id, o.SourceId, o.Number, o.Name, o.OwnerId, o.OwnerName, o.CustomerName, o.Amount, o.Currency,
            o.OrderDate, o.Status, o.ProjectName, o.Remark, sourceModifiedAt = Iso(o.SourceModifiedAt), syncedAt = Iso(o.SyncedAt),
            // The source project name is not an identity. Only follow a confirmed local link.
            linkedProjectId = canReadProjects ? db.Set<SalesProjectOrder>().Where(link => link.OrderId == o.Id)
                .Select(link => (Guid?)link.ProjectId).SingleOrDefault() : null,
            webFields = ReadProtected<Dictionary<string, string?>>(history, admin ? o.WebFields : null),
            contractFiles = ContractList(history, admin ? o.ContractFiles : null)
        }).SingleOrDefaultAsync(token);
        return order == null ? NotFound() : Ok(order);
    }

    [HttpGet("{id:guid}/contracts/{fileId}"), RequireAdmin]
    public async Task<IActionResult> DownloadContract(Guid id, string fileId, [FromServices] IBlobStorage storage, CancellationToken token)
    {
        if (!SalesOrderContract.IsHexId(fileId)) return NotFound();
        var snapshot = await ActiveOrders.Where(o => o.Id == id).Select(o => o.ContractFiles).SingleOrDefaultAsync(token);
        var history = HttpContext.RequestServices.GetRequiredService<SyncHistory>();
        var file = ReadContracts(history, snapshot)?.FirstOrDefault(f => f.Id == fileId);
        if (file == null) return NotFound();

        try
        {
            await using var source = await storage.OpenReadAsync(SalesOrderContract.StorageKey(file.Sha256), token);
            // S3 streams need not be seekable. Serve only the verified bytes, never a second read of the key.
            var buffer = new FileBufferingReadStream(source, 1024 * 1024, file.Size, Path.GetTempPath);
            Response.RegisterForDisposeAsync(buffer);
            var digest = await SHA256.HashDataAsync(buffer, token);
            if (buffer.Length != file.Size || Convert.ToHexStringLower(digest) != file.Sha256)
                return StatusCode(StatusCodes.Status503ServiceUnavailable);

            buffer.Position = 0;
            Response.Headers.XContentTypeOptions = "nosniff";
            return File(buffer, MediaTypeNames.Application.Octet, file.Name);
        }
        catch (FileNotFoundException) { return NotFound(); }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
        catch (Exception)
        {
            // Storage exceptions can contain the private key, local path or provider URL.
            return StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }

    private static object? ContractList(SyncHistory history, string? snapshot) =>
        ReadContracts(history, snapshot)?.Select(f => new { f.Id, f.Name, f.Size }).ToArray();

    private static SalesOrderContract[]? ReadContracts(SyncHistory history, string? snapshot)
    {
        var files = ReadProtected<SalesOrderContract[]>(history, snapshot);
        if (files is not { Length: > 0 }) return null;
        var ids = new HashSet<string>(StringComparer.Ordinal);
        return files.All(f => f is { IsValid: true } && ids.Add(f.Id)) ? files : null;
    }

    // A damaged supplement is unavailable for display/download; sync still reads snapshots strictly.
    private static T? ReadProtected<T>(SyncHistory history, string? snapshot) where T : class
    {
        if (snapshot == null) return null;
        try { return history.Read<T>(snapshot); }
        catch (Exception ex) when (ex is CryptographicException or JsonException or FormatException) { return null; }
    }
}
