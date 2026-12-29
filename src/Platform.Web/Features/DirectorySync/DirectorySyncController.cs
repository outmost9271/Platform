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
    public sealed record StartRequest([Required] string Mode, string Scope = "directory");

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
        if (request.Mode is not ("preview" or "apply") || request.Scope is not ("directory" or "organization" or "projects")) return BadRequest();
        if (!Worker.Configured) return RequestResponse.Result("当前实例未配置纷享只读凭据。", 409);
        if (request.Scope == "organization" && !Worker.OrganizationEnabled)
            return RequestResponse.Result("未配置允许同步的组织范围。", 409);
        var run = new SyncRun
        {
            Mode = request.Mode, Trigger = $"{User.Identity?.Name} · {User.FindFirstValue(ClaimTypes.NameIdentifier)}",
            Rules = request.Scope switch
            {
                "organization" => SyncRun.Organization, "projects" => SyncRun.Projects, _ => SyncRun.Directory
            }
        };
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

    [HttpGet("projects")]
    public async Task<IActionResult> Projects(CancellationToken token, [Range(1, 1000000)] int page = 1,
        [StringLength(200)] string? search = null, Guid? ownerId = null, [StringLength(200)] string? stage = null,
        bool issuesOnly = false)
    {
        var owners = await ProjectOwners(token);
        if (Worker.Projects is not { } roster || owners.Count != roster.Count)
            return Ok(new { configured = false, total = 0, pageSize = PageSize, items = Array.Empty<object>(),
                owners = Array.Empty<object>(), stages = Array.Empty<string>() });
        var ownerSet = roster.Fingerprint;
        var authorized = db.Set<SyncRun>().Where(r => r.Rules == SyncRun.Projects && r.Mode == "apply" && r.OwnerSet == ownerSet)
            .Select(r => r.Id);
        var all = db.Set<ImportedProject>().AsNoTracking().Where(x => authorized.Contains(x.RunId));
        var stages = await all.Where(x => x.Stage != null).Select(x => x.Stage).Distinct().OrderBy(x => x).ToArrayAsync(token);
        var q = all;
        if (ownerId != null) q = q.Where(x => x.OwnerId == ownerId);
        if (stage?.Trim() is { Length: > 0 } original) q = q.Where(x => x.Stage == original);
        if (issuesOnly) q = q.Where(x => x.Issue != "");
        if (search?.Trim() is { Length: > 0 } term)
        {
            var like = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            q = q.Where(x => EF.Functions.ILike(x.Name, like, "\\") || EF.Functions.ILike(x.SourceId, like, "\\") ||
                (x.CustomerName != null && EF.Functions.ILike(x.CustomerName, like, "\\")) ||
                (x.ChannelName != null && EF.Functions.ILike(x.ChannelName, like, "\\")));
        }
        var total = await q.CountAsync(token);
        var rows = await q.OrderByDescending(x => x.Active).ThenByDescending(x => x.SourceModifiedAt).ThenBy(x => x.Id)
            .Skip((page - 1) * PageSize).Take(PageSize).ToListAsync(token);
        var history = HttpContext.RequestServices.GetRequiredService<SyncHistory>();
        return Ok(new
        {
            configured = true, total, pageSize = PageSize, owners = owners.Values.OrderBy(x => x.Name), stages,
            items = rows.Select(x =>
            {
                var d = history.Read<ProjectDetail>(x.Detail);
                return new { x.Id, x.SourceId, x.Name, x.OwnerId, d.OwnerName, x.CustomerId, x.CustomerName,
                    x.ChannelId, x.ChannelName, d.Contacts, d.SourceType, d.ProjectType, d.ProjectStatus, x.Stage,
                    d.ExpectedSigningDate, x.OpportunityAmount, x.Issue, x.Active, updatedAt = x.UpdatedAt.ToString("O"),
                    sourceModifiedAt = x.SourceModifiedAt?.ToString("O"), fields = d.Fields.Select(f => new { label = f.Key, value = f.Value }) };
            })
        });
    }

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
