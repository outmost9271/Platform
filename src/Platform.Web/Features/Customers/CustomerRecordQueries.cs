using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Customers;

internal sealed record CustomerRecordRange(DateOnly From, DateOnly To)
{
    // CreatedAt is an instant; the two inclusive business dates span a half-open UTC interval.
    public DateTimeOffset StartUtc => BusinessDate.StartUtc(From);
    public DateTimeOffset UntilUtc => BusinessDate.StartUtc(To.AddDays(1));

    public static bool TryParse(string? from, string? to, out CustomerRecordRange? range)
    {
        range = null;
        if (from is null && to is null) return true;
        if (!DateOnly.TryParseExact(from, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var start) ||
            !DateOnly.TryParseExact(to, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var end) ||
            start == DateOnly.MinValue || end == DateOnly.MaxValue || start > end) return false;
        range = new(start, end);
        return true;
    }
}

internal static class CustomerRecordQueries
{
    public static async Task<(bool Projects, bool Channels)> GetCustomerReadAccess(this AppDbContext context, Guid actorId,
        CancellationToken token)
    {
        // Read the current role in the same snapshot, not the user tracked by RequireUser.
        var role = await context.Users.Where(u => u.Id == actorId && !u.IsDisabled)
            .Select(u => (Role?)u.Role).SingleOrDefaultAsync(token);
        if (role == Role.Admin) return (true, true);
        if (role != Role.User) return (false, false);
        var grants = await PermissionCatalog.GrantedCodes(context, actorId).Distinct().ToArrayAsync(token);
        return (grants.Contains(PermissionCatalog.ProjectsAccess), grants.Contains(PermissionCatalog.ChannelsAccess));
    }

    // The caller holds the customer lock. Also lock the selected records until the snapshot commits:
    // channels can be renamed or deleted independently of the customer.
    public static Task<string[]?> SnapshotContactNames(this AppDbContext context, Guid customerId, Guid[] ids, CancellationToken token) =>
        SnapshotNames(ids, context.CustomerContacts.FromSql($"""
            SELECT * FROM "CustomerContacts" WHERE "CustomerId" = {customerId} AND "Id" = ANY({ids}) FOR SHARE
            """).Select(c => new Target(c.Id, c.Name)), token);

    public static Task<string[]?> SnapshotLinkedChannelNames(this AppDbContext context, Guid customerId, Guid[] ids, CancellationToken token) =>
        SnapshotNames(ids, context.Channels.FromSql($"""
            SELECT c.* FROM "Channels" c JOIN "CustomerChannels" link ON link."ChannelId" = c."Id"
            WHERE link."CustomerId" = {customerId} AND c."Id" = ANY({ids}) ORDER BY c."Id" FOR SHARE
            """).Select(c => new Target(c.Id, c.FullName)), token);

    private sealed record Target(Guid Id, string Name);

    private static async Task<string[]?> SnapshotNames(Guid[] ids, IQueryable<Target> targets, CancellationToken token)
    {
        if (ids.Length == 0) return [];
        if (ids.Contains(Guid.Empty)) return null;
        // ANY returns each eligible ID once. Count rejects duplicates and stale selections before reordering.
        var names = await targets.ToDictionaryAsync(c => c.Id, c => c.Name, token);
        if (names.Count != ids.Length || names.Values.Any(string.IsNullOrWhiteSpace)) return null;
        return [.. ids.Select(id => names[id])];
    }

    public static IQueryable<CustomerContact> ForCustomer(this DbSet<CustomerContact> contacts, Guid customerId,
        CustomerRecordRange? range, bool complete = false)
    {
        // The two arrays use different EF mappings. Keep both cardinality checks in PostgreSQL.
        var source = complete ? contacts.FromSqlRaw("""
            SELECT * FROM "CustomerContacts" WHERE cardinality("Phones") > 0 AND cardinality("Emails") > 0
            """) : contacts.AsQueryable();
        var query = source.AsNoTracking().Where(c => c.CustomerId == customerId);
        return range is null ? query : query.Where(c => c.CreatedAt >= range.StartUtc && c.CreatedAt < range.UntilUtc);
    }

    public static IQueryable<SalesProject> InRange(this IQueryable<SalesProject> query, CustomerRecordRange? range) =>
        range is null ? query : query.Where(p => p.CreatedAt >= range.StartUtc && p.CreatedAt < range.UntilUtc);

    public static IQueryable<CustomerFollowUp> InRange(this IQueryable<CustomerFollowUp> query, CustomerRecordRange? range) =>
        range is null ? query : query.Where(f => f.Date >= range.From && f.Date <= range.To);

    public static IOrderedQueryable<CustomerFollowUp> NewestFirst(this IQueryable<CustomerFollowUp> query) =>
        query.OrderByDescending(f => f.Date).ThenByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id);
}
