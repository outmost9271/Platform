using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ServiceTickets.Models;

namespace Platform.Web.Features.ServiceTickets;

internal sealed class ServiceTicketWrites(AppDbContext db, UserManager<UserInfo> users, ControllerBase controller)
{
    public static string Number(long value) => value.ToString(CultureInfo.InvariantCulture);
    public static string DisplayNumber(long value) => $"ST-{value.ToString("D6", CultureInfo.InvariantCulture)}";
    private static DateTimeOffset Now()
    {
        var utc = DateTimeOffset.UtcNow;
        // PostgreSQL stores timestamps at microsecond precision; return the same instant even before rereading.
        return utc.AddTicks(-(utc.Ticks % 10));
    }

    public static string Etag(ServiceTicket ticket) => $"\"ticket-{ticket.Id:D}-v{Number(ticket.Version)}\"";

    public static ObjectResult Error(HttpContext context, int status, string code, string message, string? field = null, object? details = null) =>
        new(new
        {
            code, message, requestId = context.TraceIdentifier, context = details,
            fieldErrors = field is null ? null : new Dictionary<string, string[]> { [field] = [message] }
        }) { StatusCode = status };

    private ObjectResult Error(int status, string code, string message, object? details = null) =>
        Error(controller.HttpContext, status, code, message, details: details);

    private static TicketOperationReceipt Receipt(ServiceTicketOperation o, bool replayed = false) => new(o.OperationId,
        o.OperationType, o.Outcome, o.OriginalStatus, o.TicketId, o.FollowUpId,
        o.ResultingVersion is { } version ? Number(version) : null,
        o.Outcome == "applied" ? o.RecordedAt.ToString("O") : null,
        o.Outcome == "not_applied" ? o.RecordedAt.ToString("O") : null, replayed);

    // The lock's hash is only a serialization bucket; the lookup always uses both complete UUIDs.
    private Task Lock(Guid actorId, Guid operationId, CancellationToken ct) => db.Database.ExecuteSqlAsync(
        $"SELECT pg_advisory_xact_lock(hashtextextended({$"service-ticket:{actorId:D}:{operationId:D}"}, 0))", ct);

    private Task<ServiceTicketOperation?> Find(Guid actorId, Guid operationId, CancellationToken ct) =>
        db.ServiceTicketOperations.SingleOrDefaultAsync(o => o.ActorId == actorId && o.OperationId == operationId, ct);

    public async Task<IActionResult> Read(Guid operationId, CancellationToken ct)
    {
        var user = await users.GetUserAsync(controller.User);
        if (user is null) return controller.Unauthorized();
        var operation = await Find(user.Id, operationId, ct);
        return operation is null ? Error(404, "operation_not_found", "暂无操作终态。") : controller.Ok(Receipt(operation));
    }

    public async Task<IActionResult> Resolve(Guid operationId, CancellationToken ct)
    {
        var user = await users.GetUserAsync(controller.User);
        if (user is null) return controller.Unauthorized();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(user.Id, operationId, ct);
        var operation = await Find(user.Id, operationId, ct);
        if (operation is null)
        {
            operation = new() { ActorId = user.Id, OperationId = operationId, Outcome = "not_applied", RecordedAt = Now() };
            db.ServiceTicketOperations.Add(operation);
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
        return controller.Ok(Receipt(operation));
    }

    public sealed record Actor(Guid Id, string Name, DateTimeOffset Now);
    public sealed record Change(ServiceTicket Ticket, Guid? FollowUpId = null, IActionResult? Failure = null);

    public async Task<IActionResult> Apply(string operationType, Guid? ticketId, Guid? followUpId, object? payload,
        bool? requiresActive, Func<ServiceTicket?, Actor, Task<Change>> action, CancellationToken ct)
    {
        var headers = controller.Request.Headers;
        if (!Guid.TryParse(headers["Idempotency-Key"].ToString(), out var operationId) || operationId == Guid.Empty)
            return Error(400, "operation_key_required", "请提交有效的操作编号。");
        var etag = headers.IfMatch.ToString();
        if (ticketId is not null && etag.Length == 0) return Error(428, "ticket_version_required", "请先读取工单版本。");
        if (ticketId is { } id && !ValidEtag(id, etag)) return Error(400, "validation_failed", "工单版本格式无效。");
        var confirmation = headers["X-Ticket-Confirmation"].ToString().Trim().ToUpperInvariant();
        var hashData = JsonSerializer.SerializeToUtf8Bytes(new { controller.Request.Method, operationType, ticketId, followUpId, payload, etag, confirmation });
        var hash = Convert.ToHexString(SHA256.HashData(hashData));
        var user = await users.GetUserAsync(controller.User);
        if (user is null) return controller.Unauthorized();
        var actor = new Actor(user.Id, string.IsNullOrWhiteSpace(user.RealName) ? user.UserName ?? "用户" : user.RealName, Now());

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await Lock(actor.Id, operationId, ct);
        var previous = await Find(actor.Id, operationId, ct);
        if (previous is not null)
        {
            if (previous.Outcome == "not_applied") return Error(409, "operation_finalized", "此操作已终结且未应用。");
            return previous.RequestHash == hash ? controller.Ok(Receipt(previous, true)) :
                Error(409, "operation_key_reused", "此操作编号已用于其他请求。");
        }

        ServiceTicket? ticket = null;
        if (ticketId is { } key)
        {
            var rows = await db.ServiceTickets.FromSql($"""SELECT * FROM "ServiceTickets" WHERE "Id" = {key} FOR UPDATE""").ToListAsync(ct);
            ticket = rows.SingleOrDefault();
            if (ticket is null) return Error(404, "ticket_not_found", "工单不存在。");
            var state = ticket.CompletedAt is null ? "active" : "completed";
            var current = new { currentVersion = Number(ticket.Version), currentStatus = state, etag = Etag(ticket) };
            if (requiresActive is { } active && active != (ticket.CompletedAt is null))
                return Error(409, "ticket_state_changed", "工单状态已变化，请核对最新记录。", current);
            if (etag != Etag(ticket)) return Error(412, "ticket_version_mismatch", "工单已被更新，请核对最新记录。", current);
        }

        actor = actor with { Now = Now() };
        var change = await action(ticket, actor);
        if (change.Failure is not null) return change.Failure;
        var deleted = operationType == "ticket.delete";
        if (ticket is not null && !deleted)
        {
            ticket.Version++;
            ticket.ModifiedAt = actor.Now;
            ticket.ModifiedById = actor.Id;
            ticket.ModifiedByName = actor.Name;
        }
        var operation = new ServiceTicketOperation
        {
            ActorId = actor.Id, OperationId = operationId, Outcome = "applied", OperationType = operationType,
            TicketId = change.Ticket.Id, FollowUpId = change.FollowUpId, ResultingVersion = deleted ? null : change.Ticket.Version,
            RequestHash = hash, OriginalStatus = ticketId is null ? 201 : 200, RecordedAt = actor.Now
        };
        db.ServiceTicketOperations.Add(operation);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_ServiceTicketFollowUps_TicketId_FollowUpDate" })
        {
            await tx.RollbackAsync(ct);
            var date = ((CreateFollowUpInput)payload!).FollowUpDate;
            var occupied = await db.ServiceTicketFollowUps.AsNoTracking().Where(f => f.TicketId == ticketId && f.FollowUpDate == date)
                .Select(f => (Guid?)f.Id).SingleOrDefaultAsync(ct);
            return Error(controller.HttpContext, 409, "follow_up_date_occupied", "该日期已有跟进。", "followUpDate", new { date, followUpId = occupied });
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.ForeignKeyViolation })
        { return Error(409, "reference_changed", "关联数据已变化，请重新核对。"); }
        await tx.CommitAsync(ct);
        if (ticketId is null) controller.Response.Headers.Location = $"/api/service-tickets/{change.Ticket.Id:D}";
        return new ObjectResult(Receipt(operation)) { StatusCode = operation.OriginalStatus };
    }

    private static bool ValidEtag(Guid id, string etag)
    {
        var prefix = $"\"ticket-{id:D}-v";
        return etag.StartsWith(prefix, StringComparison.Ordinal) && etag.EndsWith('"') && etag.Length > prefix.Length + 1 &&
            long.TryParse(etag.AsSpan(prefix.Length, etag.Length - prefix.Length - 1), NumberStyles.None, CultureInfo.InvariantCulture, out var version) && version > 0;
    }
}
