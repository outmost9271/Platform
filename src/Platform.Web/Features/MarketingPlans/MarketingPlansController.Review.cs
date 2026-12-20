using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

public sealed partial class MarketingPlansController
{
    [HttpGet("{id:guid}/review")]
    public async Task<IActionResult> GetReview(Guid id, CancellationToken token)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        if (await MarketingAccess.ForActor(db, ActorId, token) == null) return Forbid();
        var plan = await db.MarketingPlans.AsNoTracking().SingleOrDefaultAsync(p => p.Id == id && p.UserId == ActorId, token);
        if (plan == null) return NotFound();

        var archive = plan.ReadReview();
        var evidence = await new PlanEvidenceService(db).Load(plan, token);
        var review = archive ?? await Preview(evidence, token);
        await snapshot.CommitAsync(token);
        return Ok(new
        {
            requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken,
            review,
            live = archive == null ? null : evidence
        });
    }

    [HttpPost("{id:guid}/review")]
    public async Task<IActionResult> Close(Guid id, PlanReviewInput input, CancellationToken token)
    {
        // Use the same server instant for the China calendar cut-off, the database and the archived response.
        var now = DateTimeOffset.FromUnixTimeMilliseconds(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        if (await MarketingAccess.ForActor(db, ActorId, token) == null) return Forbid();
        var plan = await db.MarketingPlans.SingleOrDefaultAsync(p => p.Id == id && p.UserId == ActorId, token);
        if (plan == null) return NotFound();
        if (plan.ClosedAt != null) return Closed();
        if (BusinessDate.FromInstant(now) <= new MarketingPeriod(plan.Kind, plan.Start).End)
            return BadRequest(new { message = "请在本周期结束后再完结计划（按北京时间计算）。" });
        if (plan.Version != input.Version) return Stale();

        var evidence = await new PlanEvidenceService(db).Load(plan, token);
        var preview = await Preview(evidence, token);
        if (preview.EvidenceKey != input.EvidenceKey)
            return Conflict(new { message = "复盘依据已变化，请刷新后重新核对。" });
        if (PlanReviewRules.Validate(evidence, input) is { } message) return BadRequest(new { message });

        var review = preview with { ClosedAt = now, Input = input };
        plan.Close(review);
        try
        {
            if (await SaveChanges(token) is { } conflict) return conflict;
            await snapshot.CommitAsync(token);
        }
        catch (Exception error) when (error.GetBaseException() is PostgresException
               { SqlState: PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.DeadlockDetected })
        {
            // A concurrent edit or closure can abort a repeatable-read update before EF sees the affected row count.
            return Stale();
        }
        return Ok(review);
    }

    private async Task<PlanReview> Preview(PlanEvidence evidence, CancellationToken token)
    {
        var actor = await db.Users.Where(u => u.Id == ActorId).Select(u => new { u.RealName, u.UserName }).SingleAsync(token);
        var name = string.IsNullOrWhiteSpace(actor.RealName) ? actor.UserName! : actor.RealName;
        // Preserve the evidence service's stable array order: decisions refer to the original target indices.
        var key = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(evidence, JsonSerializerOptions.Web)));
        return new(evidence, key, null, ActorId, name, null);
    }
}
