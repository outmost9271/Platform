using System.Text.Json;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Platform.Web.Models;

public class AppDbContext(DbContextOptions<AppDbContext> options) :
    IdentityDbContext<UserInfo, IdentityRole<Guid>, Guid>(options), IDataProtectionKeyContext
{
    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = false,
        TypeInfoResolver = new AppJsonSerializerContext()
    };

    public DbSet<Department> Departments { get; set; } = null!;
    public DbSet<DepartmentRoleGrant> DepartmentRoleGrants { get; set; } = null!;
    public DbSet<RoleGroup> RoleGroups { get; set; } = null!;
    public DbSet<UserRoleGroupGrant> UserRoleGroupGrants { get; set; } = null!;
    public DbSet<Post> Posts { get; set; } = null!;
    public DbSet<DailyReport> DailyReports { get; set; } = null!;
    public DbSet<WeeklyReport> WeeklyReports { get; set; } = null!;
    public DbSet<Config> Configs { get; set; } = null!;
    public DbSet<LogModel> Logs { get; set; } = null!;
    public DbSet<LocalFile> Files { get; set; } = null!;
    public DbSet<DataProtectionKey> DataProtectionKeys { get; set; } = null!;
    public DbSet<ApiToken> ApiTokens { get; set; } = null!;

    private static ValueConverter<T?, string> GetJsonConverter<T>() where T : class, new() =>
        new(
            v => JsonSerializer.Serialize(v ?? new(), JsonOptions),
            v => JsonSerializer.Deserialize<T>(v, JsonOptions)
        );

    private static ValueComparer<TList> GetEnumerableComparer<TList, T>()
        where T : notnull
        where TList : IEnumerable<T>, new() =>
        new(
            (c1, c2) => (c1 == null && c2 == null) || (c2 != null && c1 != null && c1.SequenceEqual(c2)),
            c => c.Aggregate(0, (a, v) => HashCode.Combine(a, v.GetHashCode())));

    // Npgsql's timestamptz mapping reports a DateTime comparer; pin ours so EF 11's
    // compiled model does not wrap the wrong one.
    private static readonly ValueComparer<DateTimeOffset> DateTimeOffsetComparer = new(
        (left, right) => left.Equals(right),
        value => value.GetHashCode(),
        value => value);

    private static readonly ValueComparer<DateTimeOffset?> NullableDateTimeOffsetComparer = new(
        (left, right) => left == right,
        value => value.GetHashCode(),
        value => value);

    private static void ConfigureDateTimeOffsetComparers(ModelBuilder builder)
    {
        foreach (var property in builder.Model.GetEntityTypes().SelectMany(e => e.GetDeclaredProperties()))
            if (property.ClrType == typeof(DateTimeOffset))
                property.SetValueComparer(DateTimeOffsetComparer);
            else if (property.ClrType == typeof(DateTimeOffset?))
                property.SetValueComparer(NullableDateTimeOffsetComparer);
    }

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<IdentityUserPasskey<Guid>>(entity =>
        {
            entity.ToTable("AspNetUserPasskeys");
            entity.HasKey(p => p.CredentialId);
            entity.Property(p => p.CredentialId).HasMaxLength(1024);
            entity.OwnsOne(p => p.Data).ToJson();
            entity.HasOne<UserInfo>()
                .WithMany()
                .HasForeignKey(p => p.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        var listConverter = GetJsonConverter<List<string>>();
        var listComparer = GetEnumerableComparer<List<string>, string>();

        builder.Entity<UserInfo>(entity =>
        {
            entity.ToTable(table => table.HasCheckConstraint("CK_AspNetUsers_AccountRole",
                $"\"Role\" IN ({(int)Role.User}, {(int)Role.Admin})"));

            entity.Property(e => e.Role)
                .HasConversion<int>();

            entity.Property(e => e.UserName)
                .HasMaxLength(16);

            entity.HasOne(e => e.PrimaryDepartment)
                .WithMany()
                .HasForeignKey(e => e.PrimaryDepartmentId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<Department>(entity =>
        {
            entity.HasOne(e => e.Parent)
                .WithMany()
                .HasForeignKey(e => e.ParentId)
                .OnDelete(DeleteBehavior.Restrict);

            entity.HasOne(e => e.Leader)
                .WithMany()
                .HasForeignKey(e => e.LeaderId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.HasIndex(e => new { e.ParentId, e.Name })
                .IsUnique();
        });

        builder.Entity<DepartmentRoleGrant>(entity =>
        {
            entity.HasKey(grant => new { grant.DepartmentId, grant.RoleId });
            entity.HasOne<Department>().WithMany().HasForeignKey(grant => grant.DepartmentId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<IdentityRole<Guid>>().WithMany().HasForeignKey(grant => grant.RoleId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<RoleGroup>(entity =>
        {
            entity.ToTable(table => table.HasCheckConstraint("CK_RoleGroups_Root",
                $"(\"Id\" = '{RoleGroup.RootId}') = (\"ParentId\" IS NULL)"));
            entity.HasOne<RoleGroup>().WithMany().HasForeignKey(group => group.ParentId).OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(group => new { group.ParentId, group.Name }).IsUnique();
        });

        builder.Entity<IdentityRole<Guid>>().HasOne<RoleGroup>().WithMany()
            .HasForeignKey("GroupId").OnDelete(DeleteBehavior.Restrict);

        builder.Entity<UserRoleGroupGrant>(entity =>
        {
            entity.HasKey(grant => new { grant.UserId, grant.GroupId });
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(grant => grant.UserId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<RoleGroup>().WithMany().HasForeignKey(grant => grant.GroupId).OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<DailyReport>(entity =>
        {
            entity.ToTable(table => table.HasCheckConstraint("CK_DailyReports_Source", "\"SourceDate\" IS NULL OR \"SourceDate\" < \"Date\""));
            entity.HasKey(report => new { report.UserId, report.Date });
            entity.HasIndex(report => report.Date);
            entity.HasOne(report => report.Author).WithMany().HasForeignKey(report => report.UserId);
            entity.Property(report => report.TodayGoal).HasMaxLength(DailyReport.MaxGoalLength);
            entity.Property(report => report.TomorrowGoal).HasMaxLength(DailyReport.MaxGoalLength);
        });

        builder.Entity<WeeklyReport>(entity =>
        {
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_WeeklyReports_Monday", WeeklyReport.MondayConstraint);
                table.HasCheckConstraint("CK_WeeklyReports_Source", "\"SourceDate\" IS NULL OR (\"SourceDate\" < \"WeekStart\" AND EXTRACT(ISODOW FROM \"SourceDate\") = 1)");
            });
            entity.HasKey(report => new { report.UserId, report.WeekStart });
            entity.HasIndex(report => report.WeekStart);
            entity.HasOne(report => report.Author).WithMany().HasForeignKey(report => report.UserId);
            entity.Property(report => report.ThisWeekGoal).HasMaxLength(WeeklyReport.MaxGoalLength);
            entity.Property(report => report.NextWeekGoal).HasMaxLength(WeeklyReport.MaxGoalLength);
        });

        builder.Entity<Post>(entity =>
        {
            entity.HasOne(e => e.Author)
                .WithMany()
                .HasForeignKey(e => e.AuthorId)
                .OnDelete(DeleteBehavior.SetNull);

            entity.Property(e => e.Tags)
                .HasConversion(listConverter)
                .Metadata
                .SetValueComparer(listComparer);

            entity.Navigation(e => e.Author).AutoInclude();
        });

        builder.Entity<ApiToken>(entity =>
        {
            entity.HasOne(e => e.Creator)
                .WithMany()
                .HasForeignKey(e => e.CreatorId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<LogModel>(entity =>
        {
            entity.Property(e => e.Status)
                .HasConversion<string>()
                .HasMaxLength(Limits.MaxLogStatusLength);
        });

        ConfigureDateTimeOffsetComparers(builder);
    }
}
