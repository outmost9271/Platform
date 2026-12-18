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
