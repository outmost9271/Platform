using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.SalesProjects;

namespace Platform.Web.Features.MarketingPlans;

internal sealed record MarketingFollowUpPage(MarketingFollowUpTarget[] Planned, MarketingFollowUpTarget[] Items, int Total);

internal sealed class MarketingFollowUpService(AppDbContext db, Guid actorId, MarketingPeriod period)
{
    public async Task<MarketingFollowUpPage?> List(string type, string? search, int page, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null) return null;

        var plan = await db.MarketingPlans.AsNoTracking().SingleOrDefaultAsync(p => p.UserId == actorId &&
            p.Kind == period.Kind && p.Start == period.Start && p.Version != 0, token);
        var targets = plan?.Read() ?? new MarketingTargets([], [], []);
        var pattern = MarketingPlanService.SearchPattern(search);
        return type switch
        {
            "project" => await Projects(targets.Projects, access.IsAdmin, pattern, page, token),
            "customer" => await Customers(targets, pattern, page, token),
            _ => throw new ArgumentOutOfRangeException(nameof(type))
        };
    }

    private static async Task<MarketingFollowUpPage> Page(IEnumerable<MarketingFollowUpTarget> planned,
        IQueryable<MarketingFollowUpTarget> others, int page, CancellationToken token)
    {
        const int pageSize = 30;
        var total = await others.CountAsync(token);
        var items = await others.Skip((page - 1) * pageSize).Take(pageSize).ToArrayAsync(token);
        return new(planned.OrderBy(t => t.Completed).ThenBy(t => t.Name, StringComparer.Ordinal).ThenBy(t => t.Id).ToArray(),
            items, total);
    }

    private async Task<MarketingFollowUpPage> Projects(ProjectTarget[] targets, bool isAdmin, string? pattern, int page, CancellationToken token)
    {
        var byId = targets.ToDictionary(t => t.Id);
        var ids = byId.Keys.ToArray();
        var matches = from p in db.SalesProjects.AsNoTracking()
            join c in db.Customers on p.CustomerId equals c.Id
            where p.Stage < SalesProjectRules.ClosedStage && (isAdmin || p.OwnerId == actorId)
            select new { Project = p, CustomerName = c.FullName };
        if (pattern != null) matches = matches.Where(r => EF.Functions.ILike(r.Project.Name, pattern, "\\") ||
            EF.Functions.ILike(r.Project.Code, pattern, "\\") || EF.Functions.ILike(r.CustomerName, pattern, "\\"));

        // Only stream histories for matching, writable projects in the actor's plan.
        var planned = new List<MarketingFollowUpTarget>();
        var selected = matches.Where(r => ids.Contains(r.Project.Id));
        await foreach (var row in selected.AsAsyncEnumerable().WithCancellation(token))
        {
            var p = row.Project;
            var progress = ProjectProgress.From(p, period.Start, period.End);
            planned.Add(new(p.Id, p.Name, p.Code, row.CustomerName, progress.Completed(byId[p.Id]), progress.FollowUpDate));
        }
        var others = matches.Where(r => !ids.Contains(r.Project.Id))
            .OrderByDescending(r => r.Project.UpdatedAt).ThenBy(r => r.Project.Id)
            .Select(r => new MarketingFollowUpTarget(r.Project.Id, r.Project.Name, r.Project.Code, r.CustomerName, false, null));
        return await Page(planned, others, page, token);
    }

    private async Task<MarketingFollowUpPage> Customers(MarketingTargets targets, string? pattern, int page, CancellationToken token)
    {
        // Membership is by customer, even if several selected projects are closed or owned by someone else.
        var projectIds = targets.Projects.Select(p => p.Id).ToArray();
        var projectCustomers = db.SalesProjects.Where(p => projectIds.Contains(p.Id)).Select(p => p.CustomerId);
        var directIds = targets.OpportunityItems.Select(o => o.CustomerId).Union(targets.Breakthroughs.Select(b => b.CustomerId)).ToArray();
        var matches = db.Customers.AsNoTracking();
        if (pattern != null) matches = matches.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\") ||
            c.Alias != null && EF.Functions.ILike(c.Alias.Name, pattern, "\\"));

        IQueryable<MarketingFollowUpTarget> WithDates(IQueryable<Customer> customers) =>
            customers.Select(c => new MarketingFollowUpTarget(c.Id, c.FullName, null, null, false,
                db.CustomerFollowUps.Where(f => f.CustomerId == c.Id).Max(f => (DateOnly?)f.Date)));

        var planned = await WithDates(matches.Where(c => directIds.Contains(c.Id) || projectCustomers.Contains(c.Id))).ToArrayAsync(token);
        var others = matches.Where(c => !directIds.Contains(c.Id) && !projectCustomers.Contains(c.Id))
            .OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id);
        return await Page(planned, WithDates(others), page, token);
    }
}
