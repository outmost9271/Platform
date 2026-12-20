using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.MarketingPlans;

internal sealed class PlanEvidenceService(AppDbContext db)
{
    private readonly MarketingPlanService plans = new(db);

    // The caller selects the actor's plan and holds the same snapshot through review or closure.
    public async Task<PlanEvidence> Load(MarketingPlan plan, CancellationToken token)
    {
        var period = new MarketingPeriod(plan.Kind, plan.Start);
        var details = await plans.Details(plan, period.End, token);
        var parent = await plans.ParentAmount(plan.UserId, period, token);
        var deals = await Deals(details.Opportunities, token);
        var wins = await Wins(new(plan.Id, plan.UserId, period.Start, period.End), token);
        var projects = await Projects(details, plan.UserId, token);
        var contacts = await Contacts(details, plan.UserId, token);
        var children = period.Kind == "week" ? [] : Children(period, await plans.Entries(plan.UserId, token));
        return new(details, parent, deals, wins, projects, contacts, children, PlanRevisionHistory.ForReview(plan, details));
    }

    private async Task<ReviewDeal[]> Deals(MarketingOpportunity[] opportunities, CancellationToken token)
    {
        if (opportunities.Length == 0) return [];
        // Enrich exactly the owner's Beijing-date selection, keeping Details' creation time and ID order.
        var ids = opportunities.Select(o => o.Id).ToArray();
        var customers = await (from p in db.SalesProjects.AsNoTracking()
            join c in db.Customers on p.CustomerId equals c.Id
            where ids.Contains(p.Id)
            select new { p.Id, p.CustomerId, c.FullName }).ToDictionaryAsync(p => p.Id, token);
        return opportunities.Select(o =>
        {
            var customer = customers[o.Id];
            return new ReviewDeal(o.Id, o.Name, customer.CustomerId, customer.FullName, o.Amount, o.Date);
        }).ToArray();
    }

    private async Task<ReviewWin[]> Wins(PerformanceRange range, CancellationToken token)
    {
        var wins = plans.Wins([range]).OrderByDescending(p => p.CompletedDate).ThenBy(p => p.Id);
        var result = new List<ReviewWin>();
        await foreach (var win in wins.AsAsyncEnumerable().WithCancellation(token))
            if (win.ApprovedAmount() is decimal amount)
                result.Add(new(win.Id, win.Name, amount, win.CompletedDate));
        return result.ToArray();
    }

    private async Task<ReviewProject[]> Projects(MarketingPlanModel plan, Guid userId, CancellationToken token)
    {
        if (plan.Projects.Length == 0) return [];
        // A selected team project need not belong to the plan owner. Retain evidence, not entire histories.
        var targets = plan.Projects.ToDictionary(p => p.Id);
        var ids = targets.Keys.ToArray();
        var evidence = await db.SalesProjects.AsNoTracking().Where(p => ids.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => Project(p, targets[p.Id], userId, plan.Start, plan.End), token);
        return plan.Projects.Select(p => evidence.GetValueOrDefault(p.Id) ??
            new ReviewProject(null, false, false, null, 0, 0, null)).ToArray();
    }

    private static ReviewProject Project(SalesProject project, MarketingProject target, Guid userId, DateOnly start, DateOnly end)
    {
        var history = ProjectStageHistory.At(project, start, end);
        var changed = history.Path is { Length: > 0 } path && target.StagePath is { Length: > 0 } &&
            !path.SequenceEqual(target.StagePath);
        var total = 0;
        var mine = 0;
        // Details already determined whether there is any follow-up in this exact period.
        if (target.FollowUpDate != null)
        {
            foreach (var followUp in project.Read().FollowUps)
            {
                if (followUp.Date < start || followUp.Date > end) continue;
                total++;
                if (followUp.UserId == userId) mine++;
            }
        }
        return new(history.Stage, changed, history.RolledBack, history.Result, total, mine, target.FollowUpDate);
    }

    private sealed record ContactStats(Guid CustomerId, Guid ContactId, int FollowUps, int Mine, DateOnly LastDate);

    private async Task<ReviewContact[][]> Contacts(MarketingPlanModel plan, Guid userId, CancellationToken token)
    {
        if (plan.Breakthroughs.Length == 0) return [];
        var customers = plan.Breakthroughs.Select(b => b.CustomerId).Distinct().ToArray();
        var stats = await db.Database.SqlQuery<ContactStats>($"""
            SELECT f."CustomerId", contact.id AS "ContactId", COUNT(*)::int AS "FollowUps",
                (COUNT(*) FILTER (WHERE f."AuthorId" = {userId}))::int AS "Mine", MAX(f."Date") AS "LastDate"
            FROM "CustomerFollowUps" f CROSS JOIN LATERAL unnest(f."ContactIds") AS contact(id)
            WHERE f."CustomerId" = ANY({customers}) AND f."FollowUpType" = {CustomerFollowUp.KeyContactBreakthrough}
                AND f."Date" BETWEEN {plan.Start} AND {plan.End}
            GROUP BY f."CustomerId", contact.id
            """).ToDictionaryAsync(row => (row.CustomerId, row.ContactId), token);

        // Keep every saved slot and name, including partial coverage and contacts shared across targets.
        return plan.Breakthroughs.Select(b => b.Contacts.Select(c =>
        {
            var row = stats.GetValueOrDefault((b.CustomerId, c.Id));
            return new ReviewContact(c.Id, c.Name, row?.FollowUps ?? 0, row?.Mine ?? 0, row?.LastDate);
        }).ToArray()).ToArray();
    }

    internal static ReviewChild[] Children(MarketingPeriod period, MarketingPlanEntry[] entries) => entries
        .Where(e => new MarketingPeriod(e.Kind, e.Start).Parent == period)
        .OrderBy(e => e.Start)
        .Select(e => new ReviewChild(e.Kind, e.Start, e.End, e.Version != 0, e.ClosedAt,
            e.CompletedAmount, e.CompletedPerformance)).ToArray();
}
