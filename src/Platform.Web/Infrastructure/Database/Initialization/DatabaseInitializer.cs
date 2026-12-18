using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database.Schemas;

namespace Platform.Web.Infrastructure.Database.Initialization;

internal static class DatabaseInitializer
{
    internal static async Task EnsureAsync(AppDbContext context)
    {
        if (context.Database.GetMigrations().Any())
            await context.Database.MigrateAsync();

        await context.Database.EnsureCreatedAsync();
        // EnsureCreated does not add tables to an already initialized installation.
        await DepartmentRoleGrantSchema.EnsureAsync(context);
        await ReportSchema.EnsureAsync(context);
        await CustomerSchema.EnsureAsync(context);
        await CustomerContactSchema.EnsureAsync(context);
        await CustomerFollowUpSchema.EnsureAsync(context);
        await ChannelSchema.EnsureAsync(context);
        await CustomerChannelSchema.EnsureAsync(context);
        await ServiceTicketSchema.EnsureAsync(context);
        await SalesProjectSchema.EnsureAsync(context);
        await SalesProjectSchema.EnsureAnalysisAsync(context);
        await MarketingPlanSchema.EnsureAsync(context);
        await RoleGroupSchema.EnsureAsync(context);
        await EnsureHeadquartersAsync(context);
    }

    private static async Task EnsureHeadquartersAsync(AppDbContext context)
    {
        var rootId = Department.HeadquartersId;
        // The fixed key makes concurrent startup inserts safe and preserves a custom name.
        if (!await context.Departments.AnyAsync(d => d.Id == rootId))
        {
            var now = DateTimeOffset.UtcNow;
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "Departments" ("Id", "Name", "SortOrder", "CreatedAtUtc", "UpdatedAtUtc")
                VALUES ({rootId}, {Department.DefaultHeadquartersName}, 0, {now}, {now})
                ON CONFLICT ("Id") DO NOTHING
                """);
        }

        // Preserve existing department IDs and memberships when upgrading an initialized database.
        var updatedAt = DateTimeOffset.UtcNow;
        await context.Departments.Where(d => d.Id != rootId && d.ParentId == null)
            .ExecuteUpdateAsync(d => d.SetProperty(item => item.ParentId, rootId)
                .SetProperty(item => item.UpdatedAtUtc, updatedAt));
    }
}
