using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Security;

namespace Platform.Web.Features.DirectorySync;

[RequireAdmin, ApiController, AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[Route("api/admin/directory-sync")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class DirectorySyncController(AppDbContext db, IAntiforgery antiforgery) : ControllerBase
{
    private const int PageSize = 30;
    private SyncWorker Worker => HttpContext.RequestServices.GetRequiredService<SyncWorker>();
    public sealed record StartRequest([Required] string Mode, string Scope = "directory", bool FullScan = false);

    [HttpGet]
    public async Task<IActionResult> Runs(CancellationToken token, [Range(1, 1000000)] int page = 1)
    {
        var owners = await ProjectOwners(token);
        var query = db.Set<SyncRun>().AsNoTracking();
        var total = await query.CountAsync(token);
        var runs = await query.OrderByDescending(x => x.StartedAt).ThenByDescending(x => x.Id)
            .Skip((page - 1) * PageSize).Take(PageSize).ToListAsync(token);
        return Ok(new
        {
            configured = Worker.Configured, intervalHours = Worker.IntervalHours, organizationEnabled = Worker.OrganizationEnabled,
            projectsEnabled = owners.Count == Worker.Projects?.Count, projectOwnerCount = Worker.Projects?.Count ?? 0,
            salesOrdersEnabled = Worker.SalesOrders != null, salesOrderDepartment = FxReader.SalesDepartment,
            salesOrderConnected = Worker.SalesOrders != null && SalesOrderWebSource.Connected,
            projectOwners = owners.Values.OrderBy(x => x.Name),
            requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken,
            total, pageSize = PageSize,
            items = runs.Select(r => new
            {
                r.Id, r.Mode, r.Trigger, r.Status, r.Message, r.Rules,
                startedAt = r.StartedAt.ToString("O"), finishedAt = r.FinishedAt?.ToString("O"),
                counts = JsonSerializer.Deserialize<SyncCount[]>(r.Counts)
            })
        });
    }

    [HttpPost]
    public async Task<IActionResult> Start(StartRequest request, CancellationToken token)
    {
        if (request.Mode is not ("preview" or "apply") || request.Scope is not ("directory" or "organization" or "projects" or "sales-orders")) return BadRequest();
        if (request.FullScan && request.Scope != "sales-orders") return BadRequest();
        if (request.Scope != "sales-orders" && !Worker.Configured) return RequestResponse.Result("当前实例未配置纷享只读凭据。", 409);
        if (request.Scope == "organization" && !Worker.OrganizationEnabled)
            return RequestResponse.Result("未配置允许同步的组织范围。", 409);
        var run = new SyncRun
        {
            Mode = request.Mode, Trigger = $"{User.Identity?.Name} · {User.FindFirstValue(ClaimTypes.NameIdentifier)}",
            Rules = request.Scope switch
            {
                "organization" => SyncRun.Organization, "projects" => SyncRun.Projects,
                "sales-orders" => SyncRun.SalesOrders, _ => SyncRun.Directory
            }
        };
        if (run.Rules == SyncRun.SalesOrders)
        {
            if (Worker.SalesOrders is not { } scope) return RequestResponse.Result("未配置销售订单网页身份与授权部门。", 409);
            if (!SalesOrderWebSource.Connected) return RequestResponse.Result("销售订单网页未连接，请启动连接器并刷新。", 409);
            run.OwnerSet = scope.Key;
            run.FullOrderScan = request.FullScan;
            if (run.Mode == "apply" && !await db.Set<SyncRun>().AnyAsync(r => r.Rules == SyncRun.SalesOrders &&
                    r.OwnerSet == run.OwnerSet && r.Tenant == scope.Tenant && r.Mode == "preview" &&
                    (r.Status == "succeeded" || r.Status == "warning"), token))
                return RequestResponse.Result("请先试算云信安销售部的订单，再确认执行。", 409);
        }
        if (run.Rules == SyncRun.Projects)
        {
            if (Worker.Projects is not { } roster || (await ProjectOwners(token)).Count != roster.Count)
                return RequestResponse.Result("需核实项目负责人名单、人数和本地账号。", 409);
            run.OwnerSet = roster.Fingerprint;
            if (run.Mode == "apply" && !await db.Set<SyncRun>().AnyAsync(r => r.Rules == SyncRun.Projects &&
                    r.OwnerSet == run.OwnerSet && r.Mode == "preview" && (r.Status == "succeeded" || r.Status == "warning"), token))
                return RequestResponse.Result("请先对当前负责人名单试算，再确认执行。", 409);
        }
        if (!await Worker.EnqueueAsync(db, run, token)) return RequestResponse.Result("已有同步批次正在运行。", 409);
        return Accepted(new { run.Id });
    }

    private async Task<Dictionary<string, ProjectOwner>> ProjectOwners(CancellationToken ct) =>
        Worker.Projects is { } scope ? await scope.ResolveAsync(db, ct) : [];

    [HttpGet("entries")]
    public async Task<IActionResult> Entries(CancellationToken token, Guid? runId = null,
        [StringLength(32)] string? kind = null, [StringLength(32)] string? action = null,
        [StringLength(200)] string? search = null, [Range(1, 1000000)] int page = 1)
    {
        var q = db.Set<SyncEntry>().AsNoTracking();
        if (runId.HasValue) q = q.Where(x => x.RunId == runId);
        if (!string.IsNullOrEmpty(kind)) q = q.Where(x => x.Kind == kind);
        if (action == "issues") q = q.Where(x => x.Issue);
        else if (!string.IsNullOrEmpty(action)) q = q.Where(x => x.Action == action);
        if (search?.Trim() is { Length: > 0 } term)
        {
            var like = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            var id = Guid.TryParse(term, out var parsed) ? parsed : Guid.Empty;
            q = q.Where(x => x.TargetId == id || x.RunId == id || EF.Functions.ILike(x.Name, like, "\\") ||
                EF.Functions.ILike(x.SourceId, like, "\\") || EF.Functions.ILike(x.Reason, like, "\\") ||
                x.SourceCode != null && EF.Functions.ILike(x.SourceCode, like, "\\"));
        }
        var total = await q.CountAsync(token);
        var data = await (from e in q join r in db.Set<SyncRun>() on e.RunId equals r.Id
            orderby r.StartedAt descending, e.Issue descending, e.RunId, e.Kind, e.SourceId
            select new { Entry = e, r.StartedAt, r.Mode, r.Rules }).Skip((page - 1) * PageSize).Take(PageSize).ToListAsync(token);
        var history = HttpContext.RequestServices.GetRequiredService<SyncHistory>();
        return Ok(new
        {
            total, pageSize = PageSize,
            items = data.Select(row =>
            {
                var e = row.Entry;
                return new
                {
                    e.RunId, row.Mode, row.Rules, startedAt = row.StartedAt.ToString("O"), e.Kind, e.SourceId, e.SourceCode,
                    e.Name, e.TargetId, e.Action, e.Reason, e.Issue, sourceModifiedAt = e.SourceModifiedAt?.ToString("O"),
                    changes = e.Changes is null ? [] : history.Read<FieldChange[]>(e.Changes)
                };
            })
        });
    }
}
