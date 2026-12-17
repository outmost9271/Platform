using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

internal sealed record MarketingFollowUpPage(MarketingFollowUpTarget[] Planned, MarketingFollowUpTarget[] Items, int Total);

internal sealed class MarketingFollowUpService(AppDbContext db, Guid actorId, MarketingPeriod week)
{
    public async Task<MarketingFollowUpPage?> List(string type, string? search, int page, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null || (type == "channel" && !access.CanUseChannels)) return null;

        var plan = await db.MarketingPlans.AsNoTracking().SingleOrDefaultAsync(p => p.UserId == actorId &&
            p.Kind == "week" && p.Start == week.Start && p.Version != 0, token);
        var targets = plan?.Read() ?? new MarketingTargets([], [], []);
        var pattern = MarketingPlanService.SearchPattern(search);
        if (type == "channel")
            return await Channels(targets.Channels.Select(c => c.Id).ToArray(), pattern, page, token);

        var projectIds = targets.Projects.Select(p => p.Id).ToArray();
        return type == "customer"
            ? await Customers(projectIds, pattern, page, token)
            : await Projects(projectIds, access.IsAdmin, pattern, page, token);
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

    private async Task<MarketingFollowUpPage> Projects(Guid[] ids, bool isAdmin, string? pattern, int page, CancellationToken token)
    {
        var matches = from p in db.SalesProjects.AsNoTracking()
            join c in db.Customers on p.CustomerId equals c.Id
            where p.Stage != 6 && (isAdmin || p.OwnerId == actorId)
            select new { Project = p, CustomerName = c.FullName };
        if (pattern != null) matches = matches.Where(r => EF.Functions.ILike(r.Project.Name, pattern, "\\") ||
            EF.Functions.ILike(r.Project.Code, pattern, "\\") || EF.Functions.ILike(r.CustomerName, pattern, "\\"));

        // Only stream histories for matching, writable projects in the actor's plan.
        var planned = new List<MarketingFollowUpTarget>();
        var selected = matches.Where(r => ids.Contains(r.Project.Id));
        await foreach (var row in selected.AsAsyncEnumerable().WithCancellation(token))
        {
            var p = row.Project;
            var latest = MarketingPlanService.LatestFollowUp(p, week.Start, week.End);
            planned.Add(new(p.Id, p.Name, p.Code, row.CustomerName, latest != null, latest));
        }
        var others = matches.Where(r => !ids.Contains(r.Project.Id))
            .OrderByDescending(r => r.Project.UpdatedAt).ThenBy(r => r.Project.Id)
            .Select(r => new MarketingFollowUpTarget(r.Project.Id, r.Project.Name, r.Project.Code, r.CustomerName, false, null));
        return await Page(planned, others, page, token);
    }

    private async Task<MarketingFollowUpPage> Channels(Guid[] ids, string? pattern, int page, CancellationToken token)
    {
        var matches = db.Channels.AsNoTracking();
        if (pattern != null) matches = matches.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\") ||
            c.MainVendors != null && EF.Functions.ILike(c.MainVendors, pattern, "\\"));

        var selected = matches.Where(c => ids.Contains(c.Id));
        var progress = await new MarketingPlanService(db).WithChannelProgress(selected, week.Start, week.End).ToArrayAsync(token);
        var planned = progress.Select(c => new MarketingFollowUpTarget(c.Id, c.Name, null, null, c.FollowUpDate != null, c.FollowUpDate));
        var others = matches.Where(c => !ids.Contains(c.Id)).OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id)
            .Select(c => new MarketingFollowUpTarget(c.Id, c.FullName, null, null, false, null));
        return await Page(planned, others, page, token);
    }

    private async Task<MarketingFollowUpPage> Customers(Guid[] projectIds, string? pattern, int page, CancellationToken token)
    {
        // Membership is by customer, even if several selected projects are closed or owned by someone else.
        var selectedIds = db.SalesProjects.Where(p => projectIds.Contains(p.Id)).Select(p => p.CustomerId);
        var matches = db.Customers.AsNoTracking();
        if (pattern != null) matches = matches.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\") ||
            c.Alias != null && EF.Functions.ILike(c.Alias.Name, pattern, "\\"));

        IQueryable<MarketingFollowUpTarget> WithDates(IQueryable<Customer> customers) =>
            customers.Select(c => new MarketingFollowUpTarget(c.Id, c.FullName, null, null, false,
                db.CustomerFollowUps.Where(f => f.CustomerId == c.Id).Max(f => (DateOnly?)f.Date)));

        var planned = await WithDates(matches.Where(c => selectedIds.Contains(c.Id))).ToArrayAsync(token);
        var others = matches.Where(c => !selectedIds.Contains(c.Id)).OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id);
        return await Page(planned, WithDates(others), page, token);
    }
}
