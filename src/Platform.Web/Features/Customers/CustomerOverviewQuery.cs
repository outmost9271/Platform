using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.ServiceTickets.Models;

namespace Platform.Web.Features.Customers;

internal sealed class CustomerOverviewQuery(AppDbContext db, Guid customerId, CustomerRecordRange? range, DateOnly today)
{
    public async Task<CustomerOverviewModel> Read(bool canReadProjects, bool canReadChannels, CancellationToken token) => new(today,
        await Contacts(token), canReadProjects ? await Projects(token) : null, await Tickets(token), await FollowUps(canReadChannels, token));

    private async Task<CustomerContactsOverview> Contacts(CancellationToken token)
    {
        var contacts = db.CustomerContacts.ForCustomer(customerId, range);
        var groups = await contacts.GroupBy(c => c.IsEmployed)
            .Select(g => new { Employed = g.Key, Count = g.Count() }).ToArrayAsync(token);
        if (groups.Length == 0) return new(0, 0, 0, 0, 0);
        var complete = await db.CustomerContacts.ForCustomer(customerId, range, complete: true).CountAsync(token);
        int Count(bool? value) => groups.FirstOrDefault(g => g.Employed == value)?.Count ?? 0;
        return new(groups.Sum(g => g.Count), Count(true), Count(false), Count(null), complete);
    }

    private async Task<CustomerProjectsOverview> Projects(CancellationToken token)
    {
        // Only the bounded stage/result groups leave the database, never the project content.
        var groups = await db.SalesProjects.Where(p => p.CustomerId == customerId).InRange(range)
            .GroupBy(p => new { p.Stage, p.Result })
            .Select(g => new
            {
                g.Key.Stage, g.Key.Result, Count = g.Count(), Amount = g.Sum(p => p.OpportunityAmount),
                Overdue = g.Count(p => p.Result == "open" && p.ExpectedDate < today)
            }).ToArrayAsync(token);

        string[] results = ["open", "won", "lost", "invalid"];
        var byResult = groups.ToLookup(g => g.Result);
        int StageCount(int stage) => groups.Where(g => g.Stage == stage).Sum(g => g.Count);
        return new(groups.Sum(g => g.Count), groups.Sum(g => g.Amount), groups.Sum(g => g.Overdue),
            results.Select(result => new CustomerProjectResult(result, byResult[result].Sum(g => g.Count),
                byResult[result].Sum(g => g.Amount))).ToArray(),
            [.. SalesProjectRules.Stages.Select(s => new CustomerProjectStage(s.Number, s.Name, StageCount(s.Number))),
                new(6, "已完结", StageCount(6))]);
    }

    private async Task<CustomerTicketsOverview> Tickets(CancellationToken token)
    {
        var query = db.ServiceTickets.Where(t => t.CustomerId == customerId);
        if (range is not null) query = query.Where(t => t.StartDate >= range.From && t.StartDate <= range.To);
        var recentStart = today.AddDays(-29);
        var groups = await query.GroupBy(t => t.FaultHandling.ProblemLevel)
            .Select(g => new
            {
                Level = g.Key, Active = g.Count(t => t.CompletedAt == null), Completed = g.Count(t => t.CompletedAt != null),
                FirstOpen = g.Min(t => t.CompletedAt == null ? (DateOnly?)t.StartDate : null),
                Recent = g.Count(t => t.StartDate >= recentStart && t.StartDate <= today)
            }).ToArrayAsync(token);

        var byLevel = groups.ToLookup(g => g.Level);
        var levels = FaultHandlingCatalog.Levels.GroupBy(level => level.Priority).Select(priority =>
        {
            var rows = priority.SelectMany(level => byLevel[level.Value]);
            return new CustomerTicketLevel(priority.Key, rows.Sum(g => g.Active), rows.Sum(g => g.Completed));
        }).ToArray();
        var active = groups.Sum(g => g.Active);
        var completed = groups.Sum(g => g.Completed);
        var firstOpen = groups.Min(g => g.FirstOpen);
        return new(active + completed, active, completed, today.DayNumber - firstOpen?.DayNumber,
            groups.Sum(g => g.Recent), levels);
    }

    private async Task<CustomerFollowUpsOverview> FollowUps(bool canReadChannels, CancellationToken token)
    {
        var query = db.CustomerFollowUps.AsNoTracking().Where(f => f.CustomerId == customerId).InRange(range);
        var firstDay = today.AddDays(1 - today.Day);
        var counts = await query.GroupBy(f => f.CustomerId).Select(g => new
        {
            Total = g.Count(), ThisMonth = g.Count(f => f.Date >= firstDay && f.Date <= today)
        }).SingleOrDefaultAsync(token);
        if (counts is null) return new(0, 0, []);
        var latest = await query.NewestFirst().Take(3)
            .Select(f => CustomerFollowUpModel.FromFollowUp(f, canReadChannels)).ToArrayAsync(token);
        return new(counts.Total, counts.ThisMonth, latest);
    }
}
