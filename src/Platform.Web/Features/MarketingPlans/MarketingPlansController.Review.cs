using System.Data;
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

        var evidence = await new PlanEvidenceService(db).Load(plan, token);
        await snapshot.CommitAsync(token);
        var review = PlanEvidenceService.Preview(evidence, plan.ReadReview());
        return Ok(new { requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken, review });
    }

    [HttpPost("{id:guid}/review")]
    public async Task<IActionResult> SaveReview(Guid id, PlanReviewInput input, CancellationToken token)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        if (await MarketingAccess.ForActor(db, ActorId, token) == null) return Forbid();
        var plan = await db.MarketingPlans.SingleOrDefaultAsync(p => p.Id == id && p.UserId == ActorId, token);
        if (plan == null) return NotFound();
        if (plan.Version != input.Version) return Stale();
        if (plan.Version == 0) return BadRequest(new { message = "请先制定计划再保存复盘。" });
        if (plan.Start > BusinessDate.Today) return BadRequest(new { message = "不能复盘未来周期的计划。" });

        var evidence = await new PlanEvidenceService(db).Load(plan, token);
        if (PlanEvidenceService.Key(evidence) != input.EvidenceKey)
            return Conflict(new { message = "复盘依据已变化，请刷新后重新核对。" });
        if (PlanReviewRules.Validate(evidence, input) is { } message) return BadRequest(new { message });

        var review = PlanEvidenceService.Saved(evidence, input, DateTimeOffset.UtcNow);
        plan.WriteReview(review);
        try
        {
            if (await SaveChanges(token) is { } conflict) return conflict;
            await snapshot.CommitAsync(token);
        }
        catch (Exception error) when (error.GetBaseException() is PostgresException
               { SqlState: PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.DeadlockDetected })
        {
            // A concurrent plan edit or review can abort the update before EF sees the affected row count.
            return Stale();
        }
        return Ok(review);
    }
}
