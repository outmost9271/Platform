using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.DailyReports;

public sealed record DailyReportFollowUp(Guid Id, string Type, Guid CustomerId, string CustomerName,
    Guid? ProjectId, string? ProjectName, string[] Contacts, string[] Channels, string Content,
    string? NextPlan, bool? BreakthroughAchieved, DateTimeOffset CreatedAt);

public static class DailyReportSources
{
    private sealed record ProjectEntry(Guid CustomerId, string CustomerName, Guid ProjectId, string ProjectName, string FollowUp);

    // Keep the complete snapshot here. The caller applies the reader's channel permissions on output.
    public static async Task<DailyReportFollowUp[]> LoadAsync(AppDbContext db, Guid userId, DateOnly date, CancellationToken token)
    {
        var customers = await (from f in db.CustomerFollowUps.AsNoTracking()
            join c in db.Customers on f.CustomerId equals c.Id
            where f.AuthorId == userId && f.Date == date
            select new { FollowUp = f, c.FullName }).ToArrayAsync(token);

        // An administrator can follow up on another user's project. Match both keys on the same entry.
        var projects = await db.Database.SqlQuery<ProjectEntry>($"""
            SELECT p."CustomerId", c."FullName" AS "CustomerName", p."Id" AS "ProjectId", p."Name" AS "ProjectName",
                f.item::text AS "FollowUp"
            FROM "SalesProjects" p JOIN "Customers" c ON c."Id" = p."CustomerId"
            CROSS JOIN LATERAL jsonb_path_query(p."Content"::jsonb,
                '$.followUps[*] ? (@.userId == $author && @.date == $day)',
                jsonb_build_object('author', {userId}, 'day', {date})) AS f(item)
            """).ToArrayAsync(token);

        return [.. customers.Select(row => FromCustomer(row.FollowUp, row.FullName))
            .Concat(projects.Select(FromProject)).OrderByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id)];
    }

    private static DailyReportFollowUp FromCustomer(CustomerFollowUp f, string customerName)
    {
        var channels = CustomerFollowUpModel.FromFollowUp(f, canReadChannels: true).Channels!;
        return new(f.Id, f.FollowUpType, f.CustomerId, customerName, null, null, f.ContactNames,
            [.. channels.Select(c => Channel(c.FullName, c.Contacts.Select(person => person.Name)))],
            f.Content, f.NextPlan, f.BreakthroughAchieved, f.CreatedAt);
    }

    private static DailyReportFollowUp FromProject(ProjectEntry row)
    {
        var f = JsonSerializer.Deserialize<ProjectFollowUp>(row.FollowUp, ProjectJson.Options)!;
        return new(f.Id, "project", row.CustomerId, row.CustomerName, row.ProjectId, row.ProjectName,
            [.. f.Contacts.Select(c => c.Name)],
            [.. (f.Channels ?? []).Select(c => Channel(c.FullName, c.Contacts.Select(person => person.Name)))],
            f.Content, string.IsNullOrEmpty(f.NextPlan) ? null : f.NextPlan, null, f.CreatedAt);
    }

    private static string Channel(string fullName, IEnumerable<string> contacts) => $"{fullName}：{string.Join("、", contacts)}";
}
