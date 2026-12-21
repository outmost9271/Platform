using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

internal sealed class PlanEvidenceService(AppDbContext db)
{
    // Details selects the owner's projects using Beijing period boundaries and computes live completion.
    // Enrich those exact rows in the same transaction, preserving their stable creation time and ID order.
    public async Task<PlanEvidence> Load(MarketingPlan plan, CancellationToken token)
    {
        var period = new MarketingPeriod(plan.Kind, plan.Start);
        var details = await new MarketingPlanService(db).Details(plan, period.End, token);
        if (details.Opportunities.Length == 0) return new(details, []);
        var ids = details.Opportunities.Select(o => o.Id).ToArray();
        var customers = await (from p in db.SalesProjects.AsNoTracking()
            join c in db.Customers on p.CustomerId equals c.Id
            where ids.Contains(p.Id)
            select new { p.Id, p.CustomerId, c.FullName }).ToDictionaryAsync(p => p.Id, token);
        var deals = details.Opportunities.Select(o =>
        {
            var customer = customers[o.Id];
            return new ReviewDeal(o.Id, o.Name, customer.CustomerId, customer.FullName, o.Amount, o.Date);
        }).ToArray();
        return new(details, deals);
    }

    internal static string Key(PlanEvidence evidence) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(evidence, JsonSerializerOptions.Web)));

    internal static PlanReview Preview(PlanEvidence evidence, PlanReview? saved)
    {
        var key = Key(evidence);
        var decisions = PlanReviewRules.Reuse(evidence, saved);
        return new(evidence, key, decisions == null ? null : new(evidence.Plan.Version, key, decisions));
    }

    internal static PlanReview Saved(PlanEvidence evidence, PlanReviewInput input, DateTimeOffset now)
    {
        // The API represents instants in milliseconds. Even two saves in one millisecond need distinct keys.
        var timestamp = now.ToUnixTimeMilliseconds();
        if (evidence.Plan.ReviewedAt is { } previous) timestamp = Math.Max(timestamp, previous.ToUnixTimeMilliseconds() + 1);
        var plan = evidence.Plan with { ReviewedAt = DateTimeOffset.FromUnixTimeMilliseconds(timestamp) };
        var updated = evidence with { Plan = plan };
        var key = Key(updated);
        return new(updated, key, input with { EvidenceKey = key });
    }
}
