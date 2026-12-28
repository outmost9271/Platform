using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Platform.Web.Features.DirectorySync;

internal sealed record SyncPolicy(int IntervalHours, Dictionary<string, string> MergeCustomers)
{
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
        return new(hours, merges);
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
    internal int IntervalHours => Configured ? _policy!.IntervalHours : 0;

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
        if (!Configured) return;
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
                    // Never begin importing on a fresh instance. An administrator first runs apply.
                    var last = await runs.Where(r => r.Mode == "apply").OrderByDescending(r => r.StartedAt)
                        .Select(r => new { r.FinishedAt, r.Status }).FirstOrDefaultAsync(stoppingToken);
                    if (last?.FinishedAt <= now.AddHours(-IntervalHours) &&
                        await runs.AnyAsync(r => r.Mode == "apply" && (r.Status == "succeeded" || r.Status == "warning"), stoppingToken))
                        await EnqueueAsync(db, new SyncRun(), stoppingToken);
                }
                else if (pending is { ClaimedAt: null } && await runs.Where(r => r.Id == pending.Id && r.ClaimedAt == null && r.Status == "running")
                             .ExecuteUpdateAsync(s => s.SetProperty(r => r.ClaimedAt, now)
                                 .SetProperty(r => r.Message, "正在逐页核对纷享数据"), stoppingToken) == 1)
                    await ProcessAsync(db, pending.Id, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception ex)
            {
                logger.LogError("往来同步调度失败：{ErrorType}", ex.GetType().Name);
            }
            await _wake.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
        }
    }

    private async Task ProcessAsync(AppDbContext db, Guid id, CancellationToken stop)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stop);
        timeout.CancelAfter(TimeSpan.FromMinutes(15));
        var ct = timeout.Token;
        var stage = "读取纷享";
        try
        {
            var source = await reader.ReadAsync(ct);
            stage = "对账";
            var run = await db.Set<SyncRun>().SingleAsync(r => r.Id == id && r.Status == "running", ct);
            run.Tenant = source.Tenant;
            run.Message = "已读取源数据，正在比对本地档案";
            await db.SaveChangesAsync(ct);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
            if (await db.Set<SyncLink>().AnyAsync(x => x.Tenant != source.Tenant, ct))
                throw new SyncGuardException("本库已有其他企业映射，拒绝跨企业同步。");
            var plan = new DirectoryPlan(db, history, source, run, _policy!);
            var entries = await plan.BuildAsync(ct);
            var counts = SyncHistory.Summarize(entries);
            run.Counts = JsonSerializer.Serialize(counts);
            var problems = counts.Sum(x => x.Issues);
            run.Message = (run.Mode == "preview" ? "试算完成，未写入业务数据" : "已按来源编号完成对账") +
                $"。读取 {counts.Sum(x => x.Read)} 条，冲突 {counts.Sum(x => x.Conflict)} 条。" +
                (problems == 0 ? "" : $"待核对 {problems} 条，含已导入但字段不完整的记录。");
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
