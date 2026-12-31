using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.SalesProjects;

[ApiController, Route("api/sales-projects"), RequirePermission(PermissionCatalog.ProjectsAccess), AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed partial class SalesProjectsController(AppDbContext db, IAntiforgery antiforgery) : ControllerBase
{
    private Guid ActorId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private Task<UserInfo> Actor(CancellationToken token) => db.Users.SingleAsync(u => u.Id == ActorId, token);
    private static string UserName(UserInfo u) => string.IsNullOrWhiteSpace(u.RealName) ? u.UserName! : u.RealName;
    private static object Error(string message) => new { message };
    private async Task<bool> CanReadChannels(CancellationToken token) => (await RelatedAccess(token)).Channels;

    private static ProjectContactSnapshot[] ContactsFrom(Guid[] ids, string[] names) =>
        [.. ids.Zip(names, (id, name) => new ProjectContactSnapshot(id, name))];
    private static ChannelOptionModel[] ChannelsFrom(Guid[] ids, string[] names) =>
        [.. ids.Zip(names, (id, name) => new ChannelOptionModel(id, name))];

    [HttpGet("metadata")]
    public async Task<IActionResult> Metadata(CancellationToken token)
    {
        var actor = await Actor(token);
        var owners = await db.Users.Where(u => u.EmailConfirmed && !u.IsDisabled ||
                u.IsDisabled && db.SalesProjects.Any(p => p.OwnerId == u.Id))
            .OrderBy(u => u.RealName).ThenBy(u => u.Id)
            .Select(u => new { u.IsDisabled, Option = new { u.Id, name = u.RealName == "" ? u.UserName : u.RealName } })
            .ToArrayAsync(token);
        return Ok(new {
            requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken,
            userId = actor.Id, isAdmin = actor.Role == Role.Admin,
            canReadChannels = await CanReadChannels(token),
            canApprove = actor.Role == Role.Admin || await PermissionCatalog.HasGrantAsync(db, actor.Id, PermissionCatalog.ProjectsApprove, token),
            stageLayout = actor.ProjectStageLayout ?? "horizontal",
            stages = SalesProjectRules.Stages,
            users = owners.Where(u => !u.IsDisabled).Select(u => u.Option),
            filterUsers = owners.Select(u => u.Option)
        });
    }

    [HttpPut("stage-layout")]
    public async Task<IActionResult> SetStageLayout(ProjectStageLayoutInput input, CancellationToken token)
    {
        if (input.StageLayout is not ("horizontal" or "vertical")) return BadRequest(Error("请选择有效的项目进展布局"));
        var updated = await db.Users.Where(u => u.Id == ActorId && !u.IsDisabled)
            .ExecuteUpdateAsync(set => set.SetProperty(u => u.ProjectStageLayout, input.StageLayout), token);
        if (updated == 0) return Forbid();
        return Ok(new { input.StageLayout });
    }

    [HttpGet("customers")]
    public async Task<IActionResult> Customers(CancellationToken token, [FromQuery, StringLength(200)] string? search = null, Guid? selectedId = null)
    {
        var q = db.Customers.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search)) q = q.Where(c => c.FullName.Contains(search.Trim()));
        var items = await q.OrderBy(c => c.FullName).Take(30).Select(c => new { c.Id, name = c.FullName }).ToListAsync(token);
        if (selectedId is { } id && items.All(c => c.Id != id)) {
            var selected = await db.Customers.Where(c => c.Id == id).Select(c => new { c.Id, name = c.FullName }).SingleOrDefaultAsync(token);
            if (selected != null) items.Add(selected);
        }
        return Ok(items);
    }

    [HttpGet("contacts")]
    public async Task<IActionResult> Contacts([FromQuery] Guid customerId, CancellationToken token)
    {
        if (customerId == Guid.Empty) return BadRequest(Error("请选择客户"));
        return Ok(await db.CustomerContacts.AsNoTracking().Where(c => c.CustomerId == customerId)
            .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
            .Select(c => new { c.Id, c.Name, c.Position }).ToArrayAsync(token));
    }

    [HttpGet("channels"), RequirePermission(PermissionCatalog.ChannelsAccess)]
    public async Task<IActionResult> Channels([FromQuery] Guid customerId, CancellationToken token)
    {
        if (customerId == Guid.Empty) return BadRequest(Error("请选择客户"));
        return Ok(await db.CustomerChannels.Where(link => link.CustomerId == customerId)
            .OrderBy(link => link.Channel.FullName).ThenBy(link => link.ChannelId)
            .Select(link => new ChannelOptionModel(link.ChannelId, link.Channel.FullName)).ToArrayAsync(token));
    }

    private BadRequestObjectResult? FilterProjects(SalesProjectListQuery filter, out IQueryable<SalesProject> q,
        out IQueryable<SalesProject> stageDistribution, out SalesProjectBoard.ForecastSelection? selection,
        DateOnly? boardToday = null)
    {
        selection = null;
        q = stageDistribution = db.SalesProjects.AsNoTracking();
        if (filter.Validate(Request.Query) is { } error) return BadRequest(Error(error));
        if (!CustomerRecordRange.TryParse(filter.From, filter.To, out var range)) return BadRequest(Error("请选择有效的起止日期"));
        if (boardToday is { } today && range != null)
            selection = SalesProjectBoard.ForecastSelection.From(range, filter.DateField, today);

        switch (filter.DateField)
        {
            case "createdAt":
                q = q.InRange(range);
                break;
            case "updatedAt":
                if (range != null) q = q.Where(p => p.UpdatedAt >= range.StartUtc && p.UpdatedAt < range.UntilUtc);
                break;
            case "expectedSigningDate":
                if (range != null && selection is { } forecast)
                {
                    // Keep the full selection, next-quarter signings and wins closed in either quarter in one query.
                    var through = forecast.Next.End;
                    var lastSigning = range.To > through ? range.To : through;
                    q = q.Where(p => p.ExpectedSigningDate >= range.From && p.ExpectedSigningDate <= lastSigning ||
                        p.Result == "won" && p.CompletedDate >= forecast.Current.Start && p.CompletedDate <= through);
                }
                else if (range != null) q = q.Where(p => p.ExpectedSigningDate >= range.From && p.ExpectedSigningDate <= range.To);
                break;
            case "completedDate":
                if (range != null) q = q.Where(p => p.CompletedDate >= range.From && p.CompletedDate <= range.To);
                break;
            default:
                return BadRequest(Error("请选择有效的日期字段"));
        }
        if (filter.CustomerId is { } customer) q = q.Where(p => p.CustomerId == customer);
        if (filter.Search?.Trim() is { Length: > 0 } search)
            q = q.Where(p => p.Name.Contains(search) || p.Code.Contains(search) ||
                db.Customers.Any(c => c.Id == p.CustomerId && c.FullName.Contains(search)));
        if (filter.Mine) q = q.Where(p => p.OwnerId == ActorId);
        if (filter.Starred) q = q.Where(p => p.IsImportant);
        if (filter.OwnerId.Length > 0) q = q.Where(p => filter.OwnerId.Contains(p.OwnerId));
        if (filter.ProjectStatus.Length > 0) q = q.Where(p => filter.ProjectStatus.Contains(p.ProjectStatus));
        if (filter.ProjectType.Length > 0) q = q.Where(p => filter.ProjectType.Contains(p.ProjectType));
        if (filter.MinAmount is { } min) q = q.Where(p => p.OpportunityAmount >= min);
        if (filter.MaxAmount is { } max) q = q.Where(p => p.OpportunityAmount <= max);

        // Only the list's stage distribution excludes the stage and result filters.
        stageDistribution = q;
        if (filter.Stage.Length > 0) q = q.Where(p => filter.Stage.Contains(p.Stage));
        if (filter.Result.Length > 0) q = q.Where(p => filter.Result.Contains(p.Result));
        return null;
    }

    [HttpGet("board")]
    public async Task<IActionResult> Board([FromQuery] SalesProjectListQuery filter, CancellationToken token)
    {
        var today = BusinessDate.Today;
        if (FilterProjects(filter, out var projects, out _, out var selection, today) is { } error) return error;
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var history = HttpContext.RequestServices.GetRequiredService<SyncHistory>();
        return Ok(await SalesProjectBoard.Load(db, projects, filter, ActorId, today, selection, history, token));
    }

    [HttpGet]
    public async Task<IActionResult> List([FromQuery] SalesProjectListQuery filter, CancellationToken token)
    {
        if (FilterProjects(filter, out var q, out var distribution, out _) is { } error) return error;
        // This lane-local filter applies to the list only, never to the board summary or forecast.
        if (filter.IsLowRisk is { } lowRisk)
        {
            q = q.Where(p => p.IsLowRisk == lowRisk);
            distribution = distribution.Where(p => p.IsLowRisk == lowRisk);
        }
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var stageCounts = new int[SalesProjectRules.ClosedStage];
        var counts = await distribution.GroupBy(p => p.Stage).Select(g => new { Stage = g.Key, Count = g.Count() }).ToArrayAsync(token);
        foreach (var group in counts) stageCounts[group.Stage - 1] = group.Count;

        var page = filter.Page;
        int total;
        decimal? totalOpportunityAmount = null;
        if (filter.IsLowRisk.HasValue)
        {
            var totals = await q.GroupBy(_ => 1)
                .Select(g => new { Count = g.Count(), Amount = g.Sum(p => p.OpportunityAmount) })
                .SingleOrDefaultAsync(token);
            total = totals?.Count ?? 0;
            totalOpportunityAmount = totals?.Amount ?? 0m;
        }
        else total = await q.CountAsync(token);
        var canReadChannels = await CanReadChannels(token);
        var items = await (from p in q orderby p.UpdatedAt descending, p.Id
            join c in db.Customers on p.CustomerId equals c.Id
            join u in db.Users on p.OwnerId equals u.Id
            select new { p.Id, p.Code, p.Name, p.Stage, p.Result, p.OpportunityAmount, p.EstimatedGrossProfit, p.ProjectStatus,
                p.IsImportant, p.IsLowRisk, p.ProjectType, p.ExpectedSigningDate, p.UpdatedAt, p.OwnerId,
                analysisCount = db.SalesProjectAnalysisArchives.Count(a => a.ProjectId == p.Id),
                p.ContactsUnknown, contacts = ContactsFrom(p.ContactIds, p.ContactNames),
                channels = canReadChannels ? ChannelsFrom(p.ChannelIds, p.ChannelNames) : null,
                stagePath = SalesProjectRules.StagePath(SalesProjectRules.IsSimplifiedType(p.ProjectType)),
                customerName = c.FullName, ownerName = u.RealName == "" ? u.UserName : u.RealName })
            .Skip((page - 1) * 20).Take(20).ToArrayAsync(token);
        if (totalOpportunityAmount.HasValue) return Ok(new { items, total, page, stageCounts, totalOpportunityAmount });
        return Ok(new { items, total, page, stageCounts });
    }

    // Only redact a fresh read for this response, never the aggregate used by a write.
    private static ProjectContent ReadForResponse(SalesProject project, bool canReadChannels, bool canReadSalesOrders = false)
    {
        var content = project.Read();
        if (!canReadSalesOrders)
            foreach (var stage in content.Stages.Values) stage.SalesOrderIds = null;
        if (!canReadChannels)
        {
            content.FollowUps = [.. content.FollowUps.Select(f => f with { Channels = null })];
            foreach (var quote in content.Quotes)
                quote.Partners = [.. quote.Partners.Select(p => p with { ChannelId = null, Name = null })];
        }
        return content;
    }

    private async Task<object> Details(SalesProject p, CancellationToken token)
    {
        var access = await RelatedAccess(token);
        var content = ReadForResponse(p, access.Channels, access.SalesOrders);
        var salesOrders = access.SalesOrders ? await SelectedOrders(p, content, token) : null;
        var stageReady = SalesProjectRules.StageReady(p.Stage, content);
        if (p.Stage == SalesProjectRules.ClosingStage && content.Stages.GetValueOrDefault(p.Stage)?.SalesOrderIds is { } ids)
            stageReady &= salesOrders?.Length == ids.Length;
        content.Events = [.. content.Events.Select(e => e.StageChange == null ? e : e with { StageChange = null })];
        return new { p.Id, p.Code, p.Name, p.CustomerId, p.OwnerId, p.Stage, p.Result,
            p.ContactsUnknown, contacts = ContactsFrom(p.ContactIds, p.ContactNames),
            channels = access.Channels ? ChannelsFrom(p.ChannelIds, p.ChannelNames) : null, salesOrders,
            p.OpportunityAmount, p.EstimatedGrossProfit, p.ProjectStatus, p.IsImportant, p.IsLowRisk, p.ProjectType, p.ExpectedSigningDate,
            p.CompletedDate, p.CreatedAt, p.UpdatedAt, p.Version, content,
            customerName = await db.Customers.Where(c => c.Id == p.CustomerId).Select(c => c.FullName).SingleAsync(token),
            ownerName = UserName(await db.Users.SingleAsync(u => u.Id == p.OwnerId, token)),
            stagePath = SalesProjectRules.StagePath(p.IsSimplified),
            allowedProjectTypes = SalesProjectRules.AllowedProjectTypes(p, content),
            stageReady, canComplete = p.Stage == SalesProjectRules.ClosingStage && stageReady };
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken token)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var p = await db.SalesProjects.AsNoTracking().SingleOrDefaultAsync(p => p.Id == id, token);
        return p == null ? NotFound() : Ok(await Details(p, token));
    }

    // Contact edits and channel link replacements take FOR UPDATE on this customer.
    private Task<bool> LockCustomer(Guid customerId, CancellationToken token) =>
        db.Customers.FromSql($"""SELECT * FROM "Customers" WHERE "Id" = {customerId} FOR KEY SHARE""").AnyAsync(token);

    private async Task<string?> ValidateAssignment(SalesProjectInput input, UserInfo actor, CancellationToken token)
    {
        if (actor.Role != Role.Admin && input.OwnerId != actor.Id) return "仅管理员可为其他销售分配项目";
        if (!await db.Users.FromSql($"SELECT * FROM \"AspNetUsers\" WHERE \"Id\" = {input.OwnerId} FOR SHARE")
            .AnyAsync(u => u.EmailConfirmed && !u.IsDisabled, token)) return "请选择有效负责销售";
        if (!await LockCustomer(input.CustomerId, token)) return "请选择有效客户";
        return null;
    }

    private async Task<IActionResult?> ApplyBasic(SalesProject p, ProjectContent content, SalesProjectInput input, UserInfo actor, CancellationToken token)
    {
        if (!SalesProjectRules.ValidOpportunityAmount(input.OpportunityAmount))
            return BadRequest(Error(SalesProjectRules.OpportunityAmountError));
        if (input.EstimatedGrossProfit == null) return BadRequest(Error("请在项目资料中填写预估毛利（元）"));
        if (!SalesProjectRules.ValidEstimatedGrossProfit(input.EstimatedGrossProfit, input.OpportunityAmount))
            return BadRequest(Error("项目资料中的预估毛利须至少为 0.01 元，不能超过商机金额，最多两位小数"));
        if (!SalesProjectRules.ValidProjectStatus(input.ProjectStatus)) return BadRequest(Error("请选择有效的项目状态"));
        if (input.IsLowRisk && input.ProjectStatus != "sprint") return BadRequest(Error("仅冲刺项目可标记为低风险"));
        if (!SalesProjectRules.AllowedProjectTypes(p, content).Contains(input.ProjectType))
            return BadRequest(Error("请选择有效的项目类型，项目推进后不能切换流程"));
        if (input.ExpectedSigningDate == DateOnly.MinValue || input.ExpectedSigningDate == DateOnly.MaxValue) return BadRequest(Error("请填写有效的预签时间"));
        if (await ValidateAssignment(input, actor, token) is { } error) return BadRequest(Error(error));
        if (input.ContactsUnknown != (input.ContactIds.Length == 0))
            return BadRequest(Error("请选择本客户的联系人或单独选择「未知」，不能同时选择"));
        var contacts = await db.SnapshotContactNames(input.CustomerId, input.ContactIds, token);
        if (contacts == null) return BadRequest(Error("请选择该客户的有效联系人，不能重复"));

        // Omitted or hidden channels survive edits, but never follow the project to another customer.
        string[]? channels = input.CustomerId == p.CustomerId ? null : [];
        if (input.ChannelIds is { } ids && await CanReadChannels(token))
        {
            channels = await db.SnapshotLinkedChannelNames(input.CustomerId, ids, token);
            if (channels is null) return BadRequest(Error("请选择该客户已关联的有效渠道，不能重复"));
        }
        else if (input.ChannelIds is { Length: > 0 }) return Forbid();
        input.Apply(p, contacts, channels);
        return null;
    }
    private static void Audit(ProjectContent content, UserInfo actor, string type, string description, SalesProject? stageChange = null) =>
        content.Record(new(DateTimeOffset.UtcNow, actor.Id, UserName(actor), type, description), stageChange);

    [HttpPost]
    public async Task<IActionResult> Create(SalesProjectInput input, CancellationToken token)
    {
        var actor = await Actor(token);
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var p = new SalesProject();
        var content = new ProjectContent();
        if (await ApplyBasic(p, content, input, actor, token) is { } error) return error;
        Audit(content, actor, "create", "销售新建项目", p);
        p.Write(content); db.SalesProjects.Add(p);
        await db.SaveChangesAsync(token); await tx.CommitAsync(token);
        return StatusCode(201, new { p.Id });
    }

    private Task<IActionResult> Change(Guid id, long version, CancellationToken token,
        Func<SalesProject, ProjectContent, UserInfo, Task<string?>> change, bool requireManager = true) =>
        ChangeCore(id, version, async (p, content, actor) =>
            await change(p, content, actor) is { } error ? BadRequest(Error(error)) : null, token, requireManager);

    // Both workflow and analysis writers lock the project first, but check separate versions.
    private Task<SalesProject?> LockProject(Guid id, CancellationToken token) =>
        db.SalesProjects.FromSql($"SELECT * FROM \"SalesProjects\" WHERE \"Id\" = {id} FOR UPDATE").SingleOrDefaultAsync(token);
    private static bool CanManageProject(Guid ownerId, UserInfo actor) => ownerId == actor.Id || actor.Role == Role.Admin;

    private async Task<IActionResult> ChangeCore(Guid id, long version,
        Func<SalesProject, ProjectContent, UserInfo, Task<IActionResult?>> change, CancellationToken token, bool requireManager = true)
    {
        var actor = await Actor(token);
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var p = await LockProject(id, token);
        if (p == null) return NotFound();
        if (requireManager && !CanManageProject(p.OwnerId, actor)) return Forbid();
        if (p.Version != version) return Conflict(Error("记录已更新，请刷新后重试；当前输入仍保留"));
        if (p.Stage == SalesProjectRules.ClosedStage) return Conflict(Error("项目已完结，仅支持查看"));
        var content = p.Read();
        var error = await change(p, content, actor);
        if (error != null) return error;
        p.Version++; p.UpdatedAt = DateTimeOffset.UtcNow; p.Write(content);
        try { await db.SaveChangesAsync(token); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, TableName: "SalesProjectOrders" })
        {
            return BadRequest(Error(SalesOrderTaken));
        }
        await tx.CommitAsync(token);
        return Ok(await Details(p, token));
    }

    [HttpPut("{id:guid}/basic")]
    public Task<IActionResult> Edit(Guid id, SalesProjectEdit request, CancellationToken token) => ChangeCore(id, request.Version, async (p, content, actor) => {
        if (content.Quotes.Any(q => q.SubmittedAt != null) && request.Input.CustomerId != p.CustomerId) return BadRequest(Error("已有提交报价，客户保持固定"));
        var previousType = p.ProjectType;
        if (await ApplyBasic(p, content, request.Input, actor, token) is { } error) return error;
        Audit(content, actor, "basic", "更新项目基本信息", previousType != p.ProjectType ? p : null);
        return null;
    }, token);

    [HttpGet("{id:guid}/analysis")]
    public async Task<IActionResult> GetAnalysis(Guid id, CancellationToken token)
    {
        var actor = await Actor(token);
        var row = await (from p in db.SalesProjects.AsNoTracking() where p.Id == id
            join a in db.SalesProjectAnalyses.AsNoTracking() on p.Id equals a.ProjectId into analyses
            from analysis in analyses.DefaultIfEmpty()
            select new { p.OwnerId, p.Stage, Analysis = analysis }).SingleOrDefaultAsync(token);
        if (row == null) return NotFound();
        var data = row.Analysis?.Read();
        var closed = row.Stage == SalesProjectRules.ClosedStage;
        return Ok(new SalesAnalysisModel(id, row.Analysis?.Version ?? 0, !closed && CanManageProject(row.OwnerId, actor),
            closed, data?.UpdatedAt, data?.UpdatedByName, data?.Items ?? []));
    }

    [HttpGet("{id:guid}/analysis/history")]
    public async Task<IActionResult> AnalysisHistory(Guid id, CancellationToken token)
    {
        if (!await db.SalesProjects.AnyAsync(p => p.Id == id, token)) return NotFound();
        var archives = await db.SalesProjectAnalysisArchives.Where(a => a.ProjectId == id)
            .OrderByDescending(a => a.Version).Select(a => new { a.Version, a.Time, a.Goals }).ToArrayAsync(token);
        return Ok(new { archives });
    }

    [HttpGet("{id:guid}/analysis/archives/{version:long}")]
    public async Task<IActionResult> AnalysisArchive(Guid id, long version, CancellationToken token)
    {
        var archive = await db.SalesProjectAnalysisArchives.AsNoTracking()
            .SingleOrDefaultAsync(a => a.ProjectId == id && a.Version == version, token);
        if (archive == null) return NotFound();
        return Ok(new { archive.ProjectId, archive.Version, archive.Time, archive.UserName, archive.Stage, archive.Name, archive.Read().Items });
    }

    [HttpPut("{id:guid}/analysis")]
    public async Task<IActionResult> SaveAnalysis(Guid id, SalesAnalysisInput input, CancellationToken token)
    {
        var actor = await Actor(token);
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var p = await LockProject(id, token);
        if (p == null) return NotFound();
        if (!CanManageProject(p.OwnerId, actor)) return Forbid();
        if (p.Stage == SalesProjectRules.ClosedStage) return Conflict(Error("项目已完结，仅支持查看"));

        // Read after obtaining the lock, including on the first write when no analysis row exists yet.
        var analysis = await db.SalesProjectAnalyses.SingleOrDefaultAsync(a => a.ProjectId == id, token);
        if ((analysis?.Version ?? 0) != input.Version) return Conflict(Error("项目分析已更新，请刷新后重试；当前输入仍保留"));
        var entry = new ProjectEvent(DateTimeOffset.UtcNow, actor.Id, UserName(actor), "analysis", input.Archive ? "存档项目分析" : "更新项目分析");
        ProjectAnalysisData data;
        try { data = SalesProjectRules.Analysis(input.Items, analysis?.Read(), entry.Time, entry.UserName); }
        catch (ArgumentException e) { return BadRequest(Error(e.Message)); }
        if (input.Archive && data.Items.Count == 0) return BadRequest(Error("请填写分析内容后再存档"));
        if (input.Archive && data.Items.Values.Any(item => item.Text.Contains('\0'))) return BadRequest(Error("分析内容包含无效字符"));

        if (analysis == null) {
            analysis = new SalesProjectAnalysis { ProjectId = id };
            db.SalesProjectAnalyses.Add(analysis);
        }
        if (analysis.Write(data, p, entry.Time, input.Archive) is { } archive)
            db.SalesProjectAnalysisArchives.Add(archive);
        p.AppendEvent(entry);
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return Ok(new SalesAnalysisModel(id, analysis.Version, true, false, data.UpdatedAt, data.UpdatedByName, data.Items, entry));
    }

    [HttpGet("{id:guid}/follow-up-options")]
    public async Task<IActionResult> FollowUpOptions(Guid id, CancellationToken token)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var project = await db.SalesProjects.Where(p => p.Id == id)
            .Select(p => new { p.OwnerId, p.Stage, p.Version, p.CustomerId, p.ContactIds, p.ChannelIds }).SingleOrDefaultAsync(token);
        if (project == null) return NotFound();
        if (!CanManageProject(project.OwnerId, await Actor(token))) return Forbid();
        if (project.Stage == SalesProjectRules.ClosedStage) return Conflict(Error("项目已完结，仅支持查看"));

        var contacts = await db.CustomerContacts
            .Where(c => c.CustomerId == project.CustomerId && project.ContactIds.Contains(c.Id))
            .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
            .Select(c => new { c.Id, c.Name, c.Position }).ToArrayAsync(token);
        var channels = !await CanReadChannels(token) ? null : await db.CustomerChannels.AsSingleQuery()
            .Where(link => link.CustomerId == project.CustomerId && project.ChannelIds.Contains(link.ChannelId))
            .OrderBy(link => link.Channel.FullName).ThenBy(link => link.ChannelId)
            .Select(link => new {
                id = link.ChannelId, link.Channel.FullName,
                contacts = db.ChannelContacts.Where(c => c.ChannelId == link.ChannelId)
                    .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
                    .Select(c => new { c.Id, c.Name, c.Position }).ToArray()
            }).ToArrayAsync(token);
        return Ok(new { project.Version, contacts, channels });
    }

    [HttpPost("{id:guid}/follow-ups")]
    public Task<IActionResult> AddFollowUp(Guid id, SalesFollowUpInput input, CancellationToken token) => ChangeCore(id, input.Version, async (p, content, actor) => {
        if (input.Date == default) return BadRequest(Error("请填写有效跟进日期"));
        var contactIds = input.ContactIds ?? [];
        var selections = input.Channels ?? [];
        if (selections.Length > 0 && !await CanReadChannels(token)) return Forbid();
        if (contactIds.Length == 0 && selections.Length == 0) return BadRequest(Error("请至少选择一位客户联系人或一家渠道"));
        if (contactIds.Except(p.ContactIds).Any()) return BadRequest(Error("请选择项目已关联的客户联系人"));
        if (selections.Any(s => s == null || s.ContactIds is not { Length: > 0 }))
            return BadRequest(Error("每家渠道至少选择一位渠道联系人"));

        if (!await LockCustomer(p.CustomerId, token)) return BadRequest(Error("项目客户已失效"));
        var names = await db.SnapshotContactNames(p.CustomerId, contactIds, token);
        if (names == null) return BadRequest(Error("客户联系人已失效或重复，请重新选择"));
        var channels = await SnapshotFollowUpChannels(p, selections, token);
        if (channels == null) return BadRequest(Error("请选择项目已关联的渠道及各自有效的联系人，不能重复"));

        // Insert before same-day entries even if the server clock has not advanced.
        var index = content.FollowUps.TakeWhile(f => f.Date > input.Date).Count();
        content.FollowUps.Insert(index, new(Guid.CreateVersion7(), input.Date, input.Content.Trim(), input.NextPlan?.Trim() ?? "",
            actor.Id, UserName(actor), DateTimeOffset.UtcNow, ContactsFrom(contactIds, names), channels));
        Audit(content, actor, "followUp", $"新增项目跟进（{input.Date:yyyy-MM-dd}）");
        return null;
    }, token);

    private async Task<ProjectChannelSnapshot[]?> SnapshotFollowUpChannels(SalesProject project,
        SalesFollowUpChannelInput[] selections, CancellationToken token)
    {
        if (selections.Length == 0) return [];
        var channelIds = selections.Select(s => s.ChannelId).ToArray();
        if (channelIds.Except(project.ChannelIds).Any()) return null;
        var names = await db.SnapshotLinkedChannelNames(project.CustomerId, channelIds, token);
        if (names == null) return null;

        // The channel locks above exclude contact edits/deletes. Read all selected contacts in one batch.
        var ids = selections.SelectMany(s => s.ContactIds).ToArray();
        if (ids.Contains(Guid.Empty)) return null;
        var people = await db.ChannelContacts.Where(c => channelIds.Contains(c.ChannelId) && ids.Contains(c.Id))
            .Select(c => new { c.Id, c.ChannelId, c.Name }).ToDictionaryAsync(c => c.Id, token);
        if (people.Count != ids.Length || selections.Any(s => s.ContactIds.Any(id => people[id].ChannelId != s.ChannelId))) return null;
        return [.. selections.Select((s, index) => new ProjectChannelSnapshot(s.ChannelId, names[index],
            [.. s.ContactIds.Select(id => new ProjectContactSnapshot(id, people[id].Name))]))];
    }

    [HttpPut("{id:guid}/stage")]
    public Task<IActionResult> SaveStage(Guid id, SalesStageInput input, CancellationToken token) => ChangeCore(id, input.Version, async (p, content, actor) => {
        if (input.Stage != p.Stage || input.Fields == null || input.CompletedTasks == null) return BadRequest(Error("仅支持编辑当前阶段"));
        var definition = SalesProjectRules.Stages[p.Stage - 1];
        if (input.Fields.Any(f => !definition.Fields.Contains(f.Key) || f.Value == null || f.Value.Length > 4000) || input.CompletedTasks.Any(t => !definition.Tasks.Contains(t)))
            return BadRequest(Error("阶段字段或事项不正确"));
        if (p.Stage != SalesProjectRules.ClosingStage && input.SalesOrderIds != null)
            return BadRequest(Error("仅在项目完结时可以选择销售订单"));
        if (p.Stage == 1) {
            if (input.Requirement == null || input.Budget == null) return BadRequest(Error("请一并提交客户需求和预算或资金情况"));
            content.Requirement = input.Requirement.Trim();
            content.Budget = input.Budget.Trim();
        } else if (input.Requirement != null || input.Budget != null) {
            return BadRequest(Error("需求识别历史保持只读"));
        }
        var data = new ProjectStageData { Fields = input.Fields, CompletedTasks = [.. input.CompletedTasks.Distinct()] };
        if (p.Stage == SalesProjectRules.ClosingStage) {
            data.Fields = input.Fields.ToDictionary(pair => pair.Key, pair => pair.Value.Trim());
            data.SalesOrderIds = input.SalesOrderIds;
            if (SalesProjectRules.ClosingError(data, content.EarlyClosingFrom.HasValue) is { } error)
                return BadRequest(Error(error));
            if (data.SalesOrderIds is { } ids && await ValidateSalesOrders(p, ids, token) is { } invalid) return invalid;
        }
        var activity = p.Stage == SalesProjectRules.ClosingStage ? "保存项目结果草稿"
            : $"保存{definition.Name}信息与事项（{data.CompletedTasks.Count}/{definition.Tasks.Length}）";
        content.Stages[p.Stage] = data;
        Audit(content, actor, "stage", activity);
        return null;
    }, token);

    [HttpPost("{id:guid}/advance")]
    public Task<IActionResult> Advance(Guid id, SalesVersionInput input, CancellationToken token) => Change(id, input.Version, token, (p, content, actor) => {
        var path = SalesProjectRules.StagePath(p.IsSimplified);
        var next = path.SkipWhile(number => number != p.Stage).Skip(1).FirstOrDefault();
        if (next == 0) return Task.FromResult<string?>("请在「项目完结」中保存项目结果并确认完结");
        if (SalesProjectRules.StageError(p.Stage, content) is { } error) return Task.FromResult<string?>(error);
        var from = SalesProjectRules.Stages[p.Stage - 1].Name;
        p.Stage = next;
        Audit(content, actor, "advance", $"{from} → {SalesProjectRules.Stages[next - 1].Name}", p);
        return Task.FromResult<string?>(null);
    });

    [HttpPost("{id:guid}/early-closing")]
    public Task<IActionResult> EarlyClosing(Guid id, SalesEarlyClosingInput input, CancellationToken token) => Change(id, input.Version, token, (p, content, actor) => {
        if (p.Stage is < 1 or >= SalesProjectRules.ClosingStage) return Task.FromResult<string?>("项目已进入完结阶段");

        // A pending review cannot be processed outside procurement. Never withdraw it implicitly.
        var pending = content.Quotes.FindAll(q => q.Status == "pending");
        if (pending.Count > 0 || input.WithdrawQuoteId != null) {
            if (p.Stage != SalesProjectRules.QuoteStage || pending is not [var quote] || quote.Id != input.WithdrawQuoteId)
                return Task.FromResult<string?>("请核对并确认撤回审批中的报价单后再提前完结");
            Withdraw(content, quote, actor);
        }

        var from = SalesProjectRules.Stages[p.Stage - 1].Name;
        content.EarlyClosingFrom = p.Stage;
        p.Stage = SalesProjectRules.ClosingStage;
        Audit(content, actor, "advance", $"提前完结：{from} → 项目完结（仅输单或无效）", p);
        return Task.FromResult<string?>(null);
    });

    [HttpPost("{id:guid}/rollback")]
    public Task<IActionResult> Rollback(Guid id, SalesRollbackInput input, CancellationToken token) => Change(id, input.Version, token, (p, content, actor) => {
        var path = SalesProjectRules.StagePath(p.IsSimplified);
        if ((content.EarlyClosingFrom is int origin && input.TargetStage > origin) ||
            !path.TakeWhile(number => number != p.Stage).Contains(input.TargetStage))
            return Task.FromResult<string?>("只能回退到当前流程中已经过的阶段");
        if (content.Quotes.Any(q => q.Status == "pending")) return Task.FromResult<string?>("报价审批中，暂不能回退项目阶段");

        var from = SalesProjectRules.Stages[p.Stage - 1].Name;
        var to = SalesProjectRules.Stages[input.TargetStage - 1].Name;
        p.Stage = input.TargetStage;
        content.EarlyClosingFrom = null;
        Audit(content, actor, "rollback", $"阶段回退：{from} → {to}", p);
        return Task.FromResult<string?>(null);
    });

    [HttpPost("{id:guid}/complete")]
    public Task<IActionResult> Complete(Guid id, SalesCompletionInput input, CancellationToken token) => ChangeCore(id, input.Version, async (p, content, actor) => {
        if (SalesProjectRules.CompletionError(p.Stage, content) is { } incomplete)
            return BadRequest(Error(incomplete));
        var closing = content.Stages[SalesProjectRules.ClosingStage];
        if (closing.SalesOrderIds is { } ids) {
            if (await ValidateSalesOrders(p, ids, token) is { } error) return error;
            var now = DateTimeOffset.UtcNow;
            db.Set<SalesProjectOrder>().AddRange(ids.Select(orderId => new SalesProjectOrder {
                OrderId = orderId, ProjectId = p.Id, LinkedAt = now, LinkedBy = actor.Id
            }));
            closing.SalesOrderIds = null;
        }
        p.Stage = SalesProjectRules.ClosedStage;
        p.Result = closing.Fields["项目结果"];
        p.CompletedDate = BusinessDate.Today;
        content.CompletedBy = actor.Id;
        Audit(content, actor, "complete", $"项目完结：{p.Result switch { "won" => "赢单", "lost" => "输单", _ => "无效" }}", p);
        return null;
    }, token);

    [HttpPost("{id:guid}/quotes")]
    public Task<IActionResult> CreateQuote(Guid id, SalesQuoteCreateInput input, CancellationToken token) =>
        AddQuote(id, null, input.Version, token, input.Kind);

    [HttpPost("{id:guid}/quotes/{quoteId:guid}/copy")]
    public Task<IActionResult> CopyQuote(Guid id, Guid quoteId, SalesQuoteCopyInput input, CancellationToken token) =>
        AddQuote(id, quoteId, input.Version, token);

    private Task<IActionResult> AddQuote(Guid id, Guid? sourceId, long version, CancellationToken token, string kind = "standard") =>
        Change(id, version, token, (p, content, actor) => {
            if (kind is not ("standard" or "simple")) return Task.FromResult<string?>("报价单类型无效");
            var source = sourceId == null ? null : content.Quotes.Find(q => q.Id == sourceId);
            if (sourceId != null && source == null) return Task.FromResult<string?>("未找到指定报价单");
            if (source != null && SalesProjectRules.SavedQuoteError(source) is { } sourceError) return Task.FromResult<string?>(sourceError);
            var draft = content.CreateQuote(source, kind);
            if (source == null && draft.Kind == "simple") {
                draft.Total = p.OpportunityAmount;
                draft.CostTotal = p.OpportunityAmount - p.EstimatedGrossProfit;
            }
            if (draft.Kind == "standard" && draft.Lines.Count > 0 && RecalculateQuote(draft) is { } error) return Task.FromResult<string?>(error);
            Audit(content, actor, "quote", $"新建报价单 {draft.Code}");
            return Task.FromResult<string?>(null);
        });

    [HttpDelete("{id:guid}/quotes/{quoteId:guid}")]
    public Task<IActionResult> DeleteQuote(Guid id, Guid quoteId, [FromBody] SalesVersionInput input, CancellationToken token) =>
        Change(id, input.Version, token, (_, content, actor) => {
            var quote = content.Quotes.Find(q => q.Id == quoteId);
            if (quote is not { Status: "draft", SubmittedAt: null }) return Task.FromResult<string?>("仅可删除未提交的报价单");
            content.Quotes.Remove(quote);
            Audit(content, actor, "quote", $"删除报价单 {quote.Code}");
            return Task.FromResult<string?>(null);
        });

    private static string? RecalculateQuote(ProjectQuote quote)
    {
        try { (quote.Total, quote.CostTotal) = SalesProjectRules.QuoteTotals(quote.Pricing, quote.Lines); }
        catch (ArgumentException e) { return e.Message; }
        return SalesProjectRules.ContractRowsError(quote);
    }

    // Save and submission take fresh snapshots from the whole catalog. Copy and approval use history only.
    private async Task<string?> PrepareDraft(ProjectQuote quote, CancellationToken token)
    {
        if (quote.Kind != "standard") return SalesProjectRules.SimpleQuoteError(quote);
        if (quote.Partners is { Count: > 0 and <= SalesProjectRules.MaxQuotePartners } partners)
        {
            var ids = partners.Select(p => p?.ChannelId ?? Guid.Empty).ToArray();
            if (ids.Contains(Guid.Empty)) return "请选择有效的下游渠道";
            var names = await db.Channels.FromSql($"""
                SELECT * FROM "Channels" WHERE "Id" = ANY({ids}) ORDER BY "Id" FOR SHARE
                """).Select(c => new { c.Id, c.FullName }).ToDictionaryAsync(c => c.Id, c => c.FullName, token);
            // ANY returns each existing ID once. Lock in ID order, but preserve the contract tiers.
            if (names.Count != ids.Length) return "下游渠道已失效或重复，请重新选择或移除";
            for (var i = 0; i < partners.Count; i++)
                partners[i] = partners[i] with { Name = names[ids[i]] };
        }
        return SalesProjectRules.ContractChainError(quote) ?? RecalculateQuote(quote);
    }

    [HttpPut("{id:guid}/quotes/{quoteId:guid}")]
    public Task<IActionResult> SaveQuote(Guid id, Guid quoteId, SalesQuoteInput input, CancellationToken token) => ChangeCore(id, input.Version, async (_, content, actor) => {
        var quote = content.Quotes.Find(q => q.Id == quoteId);
        if (quote is not { Status: "draft", SubmittedAt: null, Kind: "standard" })
            return BadRequest(Error("仅可编辑未提交的标准报价单"));
        if (input.Partners == null || input.Partners.Any(p => p == null)) return BadRequest(Error("请提供有效的下游渠道列表"));
        var previous = quote.Partners;
        if (input.Partners.Count > 0 || previous.Count > 0)
        {
            var canReadChannels = await CanReadChannels(token);
            if (!canReadChannels && (input.Partners.Count != previous.Count || input.Partners.Any(p => p.ChannelId != null)))
                return Forbid();
            quote.Partners = [.. input.Partners.Select((p, i) => new ProjectQuotePartner(
                canReadChannels ? p.ChannelId : previous[i].ChannelId, null, p.Amount, p.Roles))];
        }
        quote.Note = input.Note;
        quote.Pricing = input.Pricing;
        quote.CompanyRoles = input.CompanyRoles;
        quote.WinningTier = input.WinningTier;
        quote.Lines = input.Lines;
        quote.ContractRows = input.ContractRows;
        if (await PrepareDraft(quote, token) is { } error) return BadRequest(Error(error));
        Audit(content, actor, "quote", $"保存报价单 {quote.Code}，含税总额 {quote.Total:0.00} 元");
        return null;
    }, token);

    [HttpPut("{id:guid}/quotes/{quoteId:guid}/simple")]
    public Task<IActionResult> SaveSimpleQuote(Guid id, Guid quoteId, SalesSimpleQuoteInput input, CancellationToken token) =>
        Change(id, input.Version, token, (_, content, actor) => {
            var quote = content.Quotes.Find(q => q.Id == quoteId);
            if (quote is not { Status: "draft", SubmittedAt: null, Kind: "simple" })
                return Task.FromResult<string?>("仅可编辑未提交的简易报价单");
            quote.Total = input.Total;
            quote.CostTotal = input.CostTotal;
            if (SalesProjectRules.SimpleQuoteError(quote) is { } error) return Task.FromResult<string?>(error);
            Audit(content, actor, "quote", $"保存简易报价单 {quote.Code}，含税总额 {quote.Total:0.00} 元，成本总额 {quote.CostTotal:0.00} 元");
            return Task.FromResult<string?>(null);
        });

    private IQueryable<UserInfo> ActiveApprovalUsers(Guid[] ids) => db.Users
        .FromSql($"""SELECT * FROM "AspNetUsers" WHERE "Id" = ANY({ids}) FOR SHARE""")
        .AsNoTracking().Where(u => u.EmailConfirmed && !u.IsDisabled);

    private async Task<bool> HasApprovalAccess(UserInfo user, CancellationToken token)
    {
        if (user.Role == Role.Admin) return true;
        var permissions = await PermissionCatalog.GrantedCodes(db, user.Id).Distinct().ToArrayAsync(token);
        return permissions.Contains(PermissionCatalog.ProjectsAccess) && permissions.Contains(PermissionCatalog.ProjectsApprove);
    }

    [HttpPost("{id:guid}/quotes/{quoteId:guid}/submit")]
    public Task<IActionResult> SubmitQuote(Guid id, Guid quoteId, SalesQuoteSubmitInput input, CancellationToken token) => ChangeCore(id, input.Version, async (p, content, actor) => {
        if (p.Stage != SalesProjectRules.QuoteStage) return BadRequest(Error(p.Stage < SalesProjectRules.QuoteStage
            ? "请先推进到「引导采购」阶段再提交报价审批" : "请先回退到「引导采购」阶段再提交报价审批"));
        var quote = content.Quotes.Find(q => q.Id == quoteId);
        if (quote is not { Status: "draft", SubmittedAt: null }) return BadRequest(Error("仅可提交编制中的报价单"));
        if (content.Quotes.Any(SalesProjectRules.BlocksSubmission))
            return BadRequest(Error("项目已有审批中或已通过的报价单，请先处理或撤回原单"));
        // Keep the preview check and route snapshot on the same configuration until the project commits.
        var config = await db.SalesApprovalConfigurations.FromSqlRaw("""SELECT * FROM "SalesApprovalConfigurations" WHERE "Id" = 1 FOR SHARE""")
            .AsNoTracking().SingleAsync(token);
        if (input.ApprovalVersion != config.Version)
            return BadRequest(new { code = "approval_settings_changed", message = "审批设置已更新，请刷新并核对审批路线后重新提交" });

        if (await PrepareDraft(quote, token) is { } error) return BadRequest(Error($"报价单 {quote.Code}：{error}"));
        var route = config.Read().RouteFor(actor.Id);
        if (route?.Steps is not { Count: >= 1 and <= 10 } steps)
            return BadRequest(Error("请联系管理员在「审批设置」中为提交人配置有效的报价审批路线"));
        var users = await ActiveApprovalUsers([.. steps.Select(s => s.UserId)]).ToDictionaryAsync(u => u.Id, token);
        if (users.Count != steps.Count)
            return BadRequest(Error($"请联系管理员检查「审批设置」中的路线「{route.Name}」：审批人须启用、已确认且互不重复"));
        if (!route.AllowSelfApproval && users.ContainsKey(actor.Id))
            return BadRequest(Error($"路线「{route.Name}」不允许提交人审批自己的报价单，请联系管理员检查审批设置"));
        foreach (var user in users.Values) {
            if (!await HasApprovalAccess(user, token))
                return BadRequest(Error($"请联系管理员为路线「{route.Name}」的第 {steps.FindIndex(s => s.UserId == user.Id) + 1} 级审批人授予项目访问和报价审批权限"));
        }
        quote.ApprovalRouteId = route.Id;
        quote.ApprovalRouteName = route.Name;
        quote.AllowSelfApproval = route.AllowSelfApproval;
        quote.Steps = [.. steps.Select((s, i) => new ProjectApprovalStep {
            Label = s.Label, UserId = s.UserId, UserName = UserName(users[s.UserId]), Status = i == 0 ? "pending" : "waiting" })];
        quote.Status = "pending"; quote.SubmittedAt = DateTimeOffset.UtcNow; quote.SubmittedBy = actor.Id;
        quote.SubmittedByName = UserName(actor);
        quote.ProjectName = p.Name;
        quote.CustomerName = await db.Customers.Where(c => c.Id == p.CustomerId).Select(c => c.FullName).SingleAsync(token);
        Audit(content, actor, "submit", $"报价单 {quote.Code} 提交审批，从第一级开始"); return null;
    }, token);

    [HttpPost("{id:guid}/quotes/{quoteId:guid}/withdraw")]
    public Task<IActionResult> WithdrawQuote(Guid id, Guid quoteId, SalesVersionInput input, CancellationToken token) =>
        ChangeCore(id, input.Version, (p, content, actor) => {
            if (p.Stage != SalesProjectRules.QuoteStage)
                return Task.FromResult<IActionResult?>(BadRequest(Error("仅可在引导采购阶段撤回报价单")));
            var quote = content.Quotes.Find(q => q.Id == quoteId);
            if (quote is null || !SalesProjectRules.BlocksSubmission(quote))
                return Task.FromResult<IActionResult?>(BadRequest(Error("仅可撤回审批中或已通过的报价单")));
            if (!SalesProjectRules.CanWithdraw(quote, actor.Id, CanManageProject(p.OwnerId, actor)))
                return Task.FromResult<IActionResult?>(Forbid());

            Withdraw(content, quote, actor);
            return Task.FromResult<IActionResult?>(null);
        }, token, requireManager: false);

    private static void Withdraw(ProjectContent content, ProjectQuote quote, UserInfo actor)
    {
        quote.SkipOutstandingSteps();
        quote.Status = "withdrawn";
        quote.WithdrawnAt = DateTimeOffset.UtcNow;
        quote.WithdrawnBy = actor.Id;
        quote.WithdrawnByName = UserName(actor);
        Audit(content, actor, "withdraw", $"撤回报价单 {quote.Code}");
    }

    [HttpPost("{id:guid}/quotes/{quoteId:guid}/decision"), RequirePermission(PermissionCatalog.ProjectsApprove)]
    public Task<IActionResult> Decide(Guid id, Guid quoteId, SalesDecisionInput input, CancellationToken token) => ChangeCore(id, input.Version, async (p, content, actor) => {
        if (p.Stage != SalesProjectRules.QuoteStage) return BadRequest(Error("仅在引导采购阶段审批报价"));
        var q = content.Quotes.Find(quote => quote.Id == quoteId);
        var index = input.Step;
        if (q == null || !SalesProjectRules.CanDecide(q, actor.Id, index)) return BadRequest(Error("该报价单不可审批或当前级审批人不匹配"));
        if (SalesProjectRules.SavedQuoteError(q) is { } error) return BadRequest(Error(error));
        if (!input.Approve && string.IsNullOrWhiteSpace(input.Opinion)) return BadRequest(Error("驳回时请说明修改要求"));
        // Recheck after acquiring the project lock: access may have changed while the request waited.
        var reviewer = await ActiveApprovalUsers([actor.Id]).SingleOrDefaultAsync(token);
        if (reviewer == null || !await HasApprovalAccess(reviewer, token)) return Forbid();
        var step = q.Steps[index]; step.Status = input.Approve ? "approved" : "rejected"; step.Opinion = input.Opinion?.Trim() ?? ""; step.DecidedAt = DateTimeOffset.UtcNow;
        if (!input.Approve) {
            q.Status = "rejected";
            q.SkipOutstandingSteps();
        }
        else if (index == q.Steps.Count - 1) q.Status = "approved";
        else q.Steps[index + 1].Status = "pending";
        Audit(content, actor, "approval", $"报价单 {q.Code} 第{index + 1}级{(input.Approve ? "通过" : "驳回")}；{step.Opinion}");
        return null;
    }, token, requireManager: false);

    [HttpGet("approvals"), RequirePermission(PermissionCatalog.ProjectsApprove)]
    public async Task<IActionResult> Approvals(CancellationToken token, bool handled = false, [Range(1,100000)] int page = 1)
    {
        // Retain handled decisions even when the submitter later withdraws the quote.
        var uid = ActorId;
        var steps = new[] { new { userId = uid } };
        var match = handled ? System.Text.Json.JsonSerializer.Serialize(new { steps })
            : System.Text.Json.JsonSerializer.Serialize(new { status = "pending", steps });
        var candidates = db.SalesProjects.FromSql($"""
            SELECT * FROM "SalesProjects" WHERE "Content"::jsonb @> jsonb_build_object('quotes', jsonb_build_array({match}::jsonb))
            """).AsNoTracking();
        if (!handled) candidates = candidates.Where(p => p.Stage == SalesProjectRules.QuoteStage);
        var projects = await candidates.OrderByDescending(p => p.UpdatedAt).ToListAsync(token);
        var canReadChannels = await CanReadChannels(token);
        var items = projects.SelectMany(p => ReadForResponse(p, canReadChannels).Quotes.Where(q => handled
            ? q.Steps.Any(s => s.UserId == uid && s.DecidedAt != null)
            : q.Status == "pending" && q.Steps.Any(s => s.UserId == uid && s.Status == "pending"))
            .Select(q => new { p.Id, Name = q.ProjectName, p.Code, p.Version, quote = q })).ToList();
        return Ok(new { items = items.Skip((page - 1) * 20).Take(20), total = items.Count });
    }

    [HttpGet("approval-settings")]
    public async Task<IActionResult> Settings(CancellationToken token)
    {
        var actor = await Actor(token);
        var c = await db.SalesApprovalConfigurations.AsNoTracking().SingleAsync(c => c.Id == 1, token);
        var settings = c.Read();
        var assignments = actor.Role == Role.Admin && !HttpContext.FromATrust()
            ? settings.Assignments : settings.Assignments.FindAll(a => a.UserId == actor.Id);
        return Ok(new SalesConfigurationInput(c.Version, settings.Routes, settings.DefaultRouteId, assignments));
    }

    [HttpPut("approval-settings"), RequireAdmin]
    public async Task<IActionResult> SaveSettings(SalesConfigurationInput input, CancellationToken token)
    {
        ProjectApprovalSettings settings;
        try { settings = SalesProjectRules.ApprovalSettings(input.Routes, input.DefaultRouteId, input.Assignments); }
        catch (ArgumentException e) { return BadRequest(Error(e.Message)); }

        await using var tx = await db.Database.BeginTransactionAsync(token);
        var c = await db.SalesApprovalConfigurations.FromSqlRaw("""SELECT * FROM "SalesApprovalConfigurations" WHERE "Id" = 1 FOR UPDATE""")
            .SingleAsync(token);
        if (c.Version != input.Version) return Conflict(Error("审批设置已更新，请刷新后重试"));
        var users = settings.Routes.SelectMany(r => r.Steps).Select(s => s.UserId)
            .Union(settings.Assignments.Select(a => a.UserId)).ToArray();
        if (await ActiveApprovalUsers(users).CountAsync(token) != users.Length)
            return BadRequest(Error("请选择已确认且启用的审批人和指派用户"));
        c.Write(settings);
        c.Version++;
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return Ok(new SalesConfigurationInput(c.Version, settings.Routes, settings.DefaultRouteId, settings.Assignments));
    }
}
