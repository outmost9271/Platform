using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.MarketingPlans.Models;

namespace Platform.Web.Features.MarketingPlans;

internal sealed class BreakthroughProgress(Dictionary<(Guid CustomerId, Guid ContactId), DateOnly> dates)
{
    private sealed record ContactDate(Guid CustomerId, Guid ContactId, DateOnly Date);

    public static async Task<BreakthroughProgress> Load(AppDbContext db, IEnumerable<BreakthroughTarget> targets,
        DateOnly start, DateOnly end, CancellationToken token)
    {
        var customers = targets.Select(t => t.CustomerId).Distinct().ToArray();
        if (customers.Length == 0) return new([]);
        var latest = await db.Database.SqlQuery<ContactDate>($"""
            SELECT f."CustomerId", contact.id AS "ContactId", MAX(f."Date") AS "Date"
            FROM "CustomerFollowUps" f CROSS JOIN LATERAL unnest(f."ContactIds") AS contact(id)
            WHERE f."CustomerId" = ANY({customers}) AND f."FollowUpType" = {CustomerFollowUp.KeyContactBreakthrough}
                AND f."BreakthroughAchieved" IS TRUE AND f."Date" BETWEEN {start} AND {end}
            GROUP BY f."CustomerId", contact.id
            """).ToDictionaryAsync(row => (row.CustomerId, row.ContactId), row => row.Date, token);
        return new(latest);
    }

    public bool HasCoverage(BreakthroughTarget target) =>
        target.Contacts.Any(contact => dates.ContainsKey((target.CustomerId, contact.Id)));

    // Different successful visits can cover different contacts. A partial match has no completion date.
    public DateOnly? Latest(BreakthroughTarget target)
    {
        DateOnly? latest = null;
        foreach (var contact in target.Contacts)
        {
            if (!dates.TryGetValue((target.CustomerId, contact.Id), out var date)) return null;
            if (latest == null || date > latest) latest = date;
        }
        return latest;
    }
}
