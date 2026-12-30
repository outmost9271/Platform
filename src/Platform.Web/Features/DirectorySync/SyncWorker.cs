using System.Data;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Storage;

namespace Platform.Web.Features.DirectorySync;

internal sealed record SyncPolicy(int IntervalHours, Dictionary<string, string> MergeCustomers)
{
    internal ProjectRoster? Projects { get; init; }
    internal SalesOrderScope? SalesOrders { get; init; }
    internal int? OrganizationRootId { get; init; }
    internal Dictionary<int, string?> InitialLeaders { get; init; } = [];
    internal Dictionary<int, string> DepartmentPrefixes { get; init; } = [];

    internal string LocalName(FxDepartment department)
    {
        if (department.ParentId is null || department.ParentId != OrganizationRootId ||
            !DepartmentPrefixes.TryGetValue(department.Id, out var prefix) || string.IsNullOrWhiteSpace(prefix) ||
            !department.Name.StartsWith(prefix, StringComparison.Ordinal)) return department.Name;
        var name = department.Name[prefix.Length..].Trim();
        return name.Length == 0 ? department.Name : name;
    }

    public static SyncPolicy Load()
    {
        const string path = "/run/secrets/fxiaoke.json";
        if (!File.Exists(path)) return new(0, []);
        using var document = JsonDocument.Parse(File.ReadAllBytes(path));
        var root = document.RootElement;
        var hours = root.TryGetProperty("intervalHours", out var interval) ? interval.GetInt32() : 0;
        var merges = root.TryGetProperty("mergeCustomers", out var aliases)
            ? aliases.Deserialize<Dictionary<string, string>>() ?? [] : [];
        if (hours is < 0 or > 720 || merges.Any(p => string.IsNullOrWhiteSpace(p.Key) ||
                string.IsNullOrWhiteSpace(p.Value) || merges.ContainsKey(p.Value)))
            throw new InvalidDataException("往来同步间隔或合并配置无效。");
        var policy = new SyncPolicy(hours, merges) { Projects = ProjectRoster.Load(root), SalesOrders = SalesOrderScope.Load(root) };
        if (!root.TryGetProperty("organizationRootId", out var org) || org.ValueKind != JsonValueKind.Number ||
            !org.TryGetInt32(out var id) || id <= 0 || id == 999999) return policy;
        try
        {
            return policy with
            {
                OrganizationRootId = id,
                DepartmentPrefixes = root.TryGetProperty("departmentPrefixes", out var prefixes)
                    ? prefixes.Deserialize<Dictionary<int, string>>() ?? [] : [],
                InitialLeaders = root.TryGetProperty("initialLeaders", out var leaders)
                    ? leaders.Deserialize<Dictionary<int, string?>>() ?? [] : []
            };
        }
        catch (JsonException) { return policy; } // An invalid optional scope must not disable directory sync.
    }
}

// The run is also the durable queue item. One active run across all application replicas;
// network calls finish before opening the business transaction.
internal sealed class SyncWorker(IServiceScopeFactory scopes, FxReader reader, SyncHistory history,
    ILogger<SyncWorker> logger) : BackgroundService
{
    private readonly SemaphoreSlim _wake = new(0, 1);
    private readonly SyncPolicy? _policy = ReadPolicy();
    internal bool Configured => _policy != null && reader.Configured;
    internal int IntervalHours => Configured || SalesOrders != null ? _policy!.IntervalHours : 0;
    internal bool OrganizationEnabled => Configured && _policy!.OrganizationRootId.HasValue;
    internal ProjectRoster? Projects => Configured ? _policy!.Projects : null;
    internal SalesOrderScope? SalesOrders => _policy?.SalesOrders;

    private static SyncPolicy? ReadPolicy()
    {
        try { return SyncPolicy.Load(); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or
            InvalidDataException or InvalidOperationException or FormatException or ArgumentException) { return null; }
    }

    internal async Task<bool> EnqueueAsync(AppDbContext db, SyncRun run, CancellationToken ct)
    {
        db.Add(run);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.Entry(run).State = EntityState.Detached;
            return false;
        }
        if (_wake.CurrentCount == 0)
            try { _wake.Release(); } catch (SemaphoreFullException) { /* Already signalled. */ }
        return true;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!Configured && SalesOrders == null) return;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var runs = db.Set<SyncRun>();
                var now = DateTimeOffset.UtcNow;
                var expired = now.AddMinutes(-20);
                await runs.Where(r => r.Status == "running" && r.ClaimedAt < expired).ExecuteUpdateAsync(s => s
                    .SetProperty(r => r.Status, "failed").SetProperty(r => r.FinishedAt, now)
                    .SetProperty(r => r.Message, "任务中断或超时，未提交业务变更。"), stoppingToken);
                var pending = await runs.AsNoTracking().SingleOrDefaultAsync(r => r.Status == "running", stoppingToken);
                if (pending is null && IntervalHours > 0)
                {
                    // Each scope starts only after its own first successful manual commit.
                    var due = now.AddHours(-IntervalHours);
                    var ownerSet = Projects?.Fingerprint;
                    var salesScope = SalesOrderWebSource.Connected ? SalesOrders?.Key : null;
                    var directoryEnabled = Configured;
                    var eligible = await runs.Where(r => r.Mode == "apply" &&
                            ((directoryEnabled && r.Rules == SyncRun.Directory) || (OrganizationEnabled && r.Rules == SyncRun.Organization) ||
                             (salesScope != null && r.Rules == SyncRun.SalesOrders && r.OwnerSet == salesScope) ||
                             (ownerSet != null && r.Rules == SyncRun.Projects && r.OwnerSet == ownerSet)))
                        .GroupBy(r => r.Rules).Where(g => g.Any(r => r.Status == "succeeded" || r.Status == "warning") &&
                             g.Max(r => r.FinishedAt) <= due).OrderBy(g => g.Max(r => r.FinishedAt))
                        .Select(g => g.Key).FirstOrDefaultAsync(stoppingToken);
                    if (eligible != null) await EnqueueAsync(db, new SyncRun
                    {
                        Rules = eligible, OwnerSet = eligible switch
                        {
                            SyncRun.Projects => ownerSet, SyncRun.SalesOrders => salesScope, _ => null
                        }
                    }, stoppingToken);
                }
                else if (pending is { ClaimedAt: null } && await runs.Where(r => r.Id == pending.Id && r.ClaimedAt == null && r.Status == "running")
                             .ExecuteUpdateAsync(s => s.SetProperty(r => r.ClaimedAt, now)
                                 .SetProperty(r => r.Message, "正在逐页核对纷享数据"), stoppingToken) == 1)
                    await ProcessAsync(db, scope.ServiceProvider, pending.Id, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception ex)
            {
                logger.LogError("往来同步调度失败：{ErrorType}", ex.GetType().Name);
            }
            await _wake.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
        }
    }

    private async Task ProcessAsync(AppDbContext db, IServiceProvider services, Guid id, CancellationToken stop)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stop);
        timeout.CancelAfter(TimeSpan.FromMinutes(15));
        var ct = timeout.Token;
        var stage = "读取纷享";
        try
        {
            var run = await db.Set<SyncRun>().SingleAsync(r => r.Id == id && r.Status == "running", ct);
            FxOrganization? org = null;
            FxSnapshot? directory = null;
            SalesOrderSnapshot? orders = null;
            if (run.Rules == SyncRun.SalesOrders && SalesOrders is { } scope && scope.Key == run.OwnerSet)
            {
                if (await db.Set<SyncLink>().AnyAsync(x => x.Tenant != scope.Tenant, ct) ||
                    await db.Set<SyncRun>().AnyAsync(x => x.Rules == SyncRun.SalesOrders && x.Tenant != null && x.Tenant != scope.Tenant, ct))
                    throw new SyncGuardException("销售订单企业与本地来源不符。");
                var storage = services.GetRequiredService<IBlobStorage>();
                var index = new SalesOrderIndex(db, history, storage);
                var transfer = run.Mode == "apply" ? new SalesOrderFileTransfer(db, history, storage) : null;
                orders = await SalesOrderWebSource.ReadAsync(scope, run.FullOrderScan == true, index, transfer, ct);
                run.FullOrderScan = orders.Selection!.Full;
            }
            else if (run.Rules == SyncRun.Projects && Projects is { } roster && roster.Fingerprint == run.OwnerSet)
            {
                if ((await roster.ResolveAsync(db, ct)).Count != roster.Count) throw new SyncGuardException("项目负责人映射失效");
                directory = await reader.ReadProjectsAsync(roster.Scope, ct);
            }
            else if (run.Rules == SyncRun.Organization && _policy!.OrganizationRootId is int root)
                org = await reader.ReadOrganizationAsync(root, ct);
            else if (run.Rules == SyncRun.Directory && Configured) directory = await reader.ReadAsync(ct);
            else throw new SyncGuardException("同步范围不存在或已停用");
            stage = "对账";
            run.Tenant = orders?.Tenant ?? org?.Tenant ?? directory!.Tenant;
            run.Message = "已读取源数据，正在比对本地档案";
            await db.SaveChangesAsync(ct);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
            if (await db.Set<SyncLink>().AnyAsync(x => x.Tenant != run.Tenant, ct))
                throw new SyncGuardException("本库已有其他企业映射，拒绝跨企业同步。");
            var entries = run.Rules switch
            {
                SyncRun.Organization => await new OrganizationPlan(db, services.GetRequiredService<UserManager<UserInfo>>(),
                    history, org!, run, _policy!).BuildAsync(ct),
                SyncRun.Projects => await new ProjectPlan(db, history, directory!, run, Projects!).BuildAsync(ct),
                SyncRun.SalesOrders => await new SalesOrderPlan(db, history, orders!, run).BuildAsync(ct),
                _ => await new DirectoryPlan(db, history, directory!, run, _policy!).BuildAsync(ct)
            };
            var counts = SyncHistory.Summarize(entries);
            run.Counts = JsonSerializer.Serialize(counts);
            var problems = counts.Sum(x => x.Issues);
            run.Message = (run.Rules switch
            {
                SyncRun.Projects => "纷享项目：", SyncRun.Organization => "组织架构：",
                SyncRun.SalesOrders => orders!.Selection!.Summary(), _ => ""
            }) +
                (run.Mode == "preview" ? "试算完成，未写入业务数据" : "已按来源编号完成对账") +
                $"。读取 {counts.Sum(x => x.Read)} 条，冲突 {counts.Sum(x => x.Conflict)} 条。" +
                (problems == 0 ? "" : $"待核对 {problems} 条，请查看明细原因。");
            run.Status = problems == 0 ? "succeeded" : "warning";
            run.FinishedAt = DateTimeOffset.UtcNow;
            stage = "提交";
            db.AddRange(entries);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (Exception ex)
        {
            db.ChangeTracker.Clear();
            var detail = ex switch
            {
                SyncGuardException => ex.Message,
                InvalidOperationException when stage == "读取纷享" && ex.Message.EndsWith("errorCode=30002。", StringComparison.Ordinal)
                    => "纷享当日接口额度已用尽（30002），请在额度恢复后重新试算",
                InvalidOperationException when stage == "读取纷享" => ex.Message,
                OperationCanceledException => "任务取消或超时",
                _ when ex.GetBaseException() is PostgresException pg => $"数据库 {pg.SqlState} {pg.TableName} {pg.ConstraintName}",
                _ => ex.GetType().Name
            };
            logger.LogWarning("往来同步批次 {RunId} 在 {Stage} 阶段失败：{ErrorType}", id, stage, ex.GetType().Name);
            var message = $"{stage}失败：{detail}。本批未提交，请核实后重试。";
            using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            await db.Set<SyncRun>().Where(x => x.Id == id && x.Status == "running").ExecuteUpdateAsync(s => s
                .SetProperty(x => x.Status, "failed").SetProperty(x => x.Message, message)
                .SetProperty(x => x.FinishedAt, DateTimeOffset.UtcNow), cleanup.Token);
        }
    }
}

internal sealed class SyncGuardException(string message) : Exception(message);
