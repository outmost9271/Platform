using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.ATrust;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.DailyReports;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.Performance;
using Platform.Web.Features.ProductLines.Models;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Features.ServiceTickets.Models;
using Platform.Web.Features.Suppliers.Models;
using Platform.Web.Infrastructure.Configuration;
using Platform.Web.Infrastructure.Database.Schemas;
using Platform.Web.Infrastructure.Logging;
using Platform.Web.Infrastructure.Storage;
using Platform.Web.Security.Tokens;

namespace Platform.Web.Infrastructure.Database;

public class AppDbContext(DbContextOptions<AppDbContext> options) :
    IdentityDbContext<UserInfo, IdentityRole<Guid>, Guid>(options), IDataProtectionKeyContext
{
    public DbSet<SalesProject> SalesProjects { get; set; } = null!;
    public DbSet<SalesProjectAnalysis> SalesProjectAnalyses { get; set; } = null!;
    public DbSet<SalesProjectAnalysisArchive> SalesProjectAnalysisArchives { get; set; } = null!;
    public DbSet<SalesApprovalConfiguration> SalesApprovalConfigurations { get; set; } = null!;
    public DbSet<MarketingPlan> MarketingPlans { get; set; } = null!;
    public DbSet<DailyReport> DailyReports { get; set; } = null!;
    public DbSet<PerformanceGroup> PerformanceGroups { get; set; } = null!;
    public DbSet<PerformanceCycle> PerformanceCycles { get; set; } = null!;
    public DbSet<Department> Departments { get; set; } = null!;
    public DbSet<DepartmentRoleGrant> DepartmentRoleGrants { get; set; } = null!;
    public DbSet<RoleGroup> RoleGroups { get; set; } = null!;
    public DbSet<UserRoleGroupGrant> UserRoleGroupGrants { get; set; } = null!;
    public DbSet<ProductLine> ProductLines { get; set; } = null!;
    public DbSet<ServiceTicket> ServiceTickets { get; set; } = null!;
    public DbSet<FaultHandlingTicket> FaultHandlingTickets { get; set; } = null!;
    public DbSet<ServiceTicketFollowUp> ServiceTicketFollowUps { get; set; } = null!;
    public DbSet<ServiceTicketLifecycleEvent> ServiceTicketLifecycleEvents { get; set; } = null!;
    public DbSet<ServiceTicketOperation> ServiceTicketOperations { get; set; } = null!;
    public DbSet<Channel> Channels { get; set; } = null!;
    public DbSet<ChannelContact> ChannelContacts { get; set; } = null!;
    public DbSet<Supplier> Suppliers { get; set; } = null!;
    public DbSet<SupplierContact> SupplierContacts { get; set; } = null!;
    public DbSet<Customer> Customers { get; set; } = null!;
    public DbSet<CustomerAlias> CustomerAliases { get; set; } = null!;
    public DbSet<CustomerChannel> CustomerChannels { get; set; } = null!;
    public DbSet<CustomerContact> CustomerContacts { get; set; } = null!;
    public DbSet<CustomerFollowUp> CustomerFollowUps { get; set; } = null!;
    public DbSet<Config> Configs { get; set; } = null!;
    public DbSet<LogModel> Logs { get; set; } = null!;
    public DbSet<LocalFile> Files { get; set; } = null!;
    public DbSet<DataProtectionKey> DataProtectionKeys { get; set; } = null!;
    public DbSet<ApiToken> ApiTokens { get; set; } = null!;
    internal DbSet<ATrustBinding> ATrustBindings => Set<ATrustBinding>();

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

        builder.Entity<SalesProject>(entity =>
        {
            entity.Property(p => p.Version).IsConcurrencyToken();
            entity.Property(p => p.ContactsUnknown).HasDefaultValue(false);
            entity.Property(p => p.IsImportant).HasDefaultValue(false);
            entity.Property(p => p.IsLowRisk).HasDefaultValue(false);
            entity.HasIndex(p => p.Code).IsUnique();
            entity.HasIndex(p => new { p.OwnerId, p.UpdatedAt });
            entity.HasIndex(p => new { p.OwnerId, p.CreatedAt });
            entity.HasIndex(p => new { p.OwnerId, p.CompletedDate }).HasFilter("\"Result\" = 'won'");
            entity.HasOne<Customer>().WithMany().HasForeignKey(p => p.CustomerId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(p => p.OwnerId).OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_SalesProjects_State", SalesProjectSchema.StateCheck);
                table.HasCheckConstraint("CK_SalesProjects_Contacts", SalesProjectSchema.ContactsCheck);
                table.HasCheckConstraint("CK_SalesProjects_Channels", SalesProjectSchema.ChannelsCheck);
                table.HasCheckConstraint("CK_SalesProjects_OpportunityAmount", SalesProjectSchema.OpportunityAmountCheck);
                table.HasCheckConstraint("CK_SalesProjects_EstimatedGrossProfit", SalesProjectSchema.EstimatedGrossProfitCheck);
                table.HasCheckConstraint("CK_SalesProjects_StagePath", SalesProjectSchema.StagePathCheck);
                table.HasCheckConstraint("CK_SalesProjects_ProjectStatus", SalesProjectSchema.ProjectStatusCheck);
                table.HasCheckConstraint("CK_SalesProjects_LowRisk", SalesProjectSchema.LowRiskCheck);
                table.HasCheckConstraint("CK_SalesProjects_ProjectType", SalesProjectSchema.ProjectTypeCheck);
                table.HasCheckConstraint("CK_SalesProjects_ExpectedSigningDate", SalesProjectSchema.ExpectedSigningDateCheck);
            });
        });
        builder.Entity<SalesProjectOrder>(entity =>
        {
            entity.ToTable("SalesProjectOrders");
            entity.HasKey(link => link.OrderId);
            entity.Property(link => link.OrderId).ValueGeneratedNever();
            entity.HasIndex(link => link.ProjectId);
            entity.HasOne<Features.SalesOrders.SalesOrder>().WithMany().HasForeignKey(link => link.OrderId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<SalesProject>().WithMany().HasForeignKey(link => link.ProjectId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(link => link.LinkedBy).OnDelete(DeleteBehavior.Restrict);
        });
        builder.Entity<SalesProjectAnalysis>(entity =>
        {
            entity.HasKey(a => a.ProjectId);
            entity.Property(a => a.Version).IsConcurrencyToken();
            entity.HasOne<SalesProject>().WithOne().HasForeignKey<SalesProjectAnalysis>(a => a.ProjectId).OnDelete(DeleteBehavior.Cascade);
            entity.ToTable(table => table.HasCheckConstraint("CK_SalesProjectAnalyses_Version", SalesProjectSchema.AnalysisVersionCheck));
        });
        builder.Entity<SalesProjectAnalysisArchive>(entity =>
        {
            // The primary B-tree also supports a backward version scan within one project.
            entity.HasKey(a => new { a.ProjectId, a.Version });
            entity.HasOne<SalesProject>().WithMany().HasForeignKey(a => a.ProjectId).OnDelete(DeleteBehavior.Cascade);
            foreach (var property in entity.Metadata.GetProperties())
                property.SetAfterSaveBehavior(PropertySaveBehavior.Throw);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_SalesProjectAnalysisArchives_Version", SalesProjectSchema.AnalysisVersionCheck);
                table.HasCheckConstraint("CK_SalesProjectAnalysisArchives_Stage", "\"Stage\" BETWEEN 1 AND 6");
                table.HasCheckConstraint("CK_SalesProjectAnalysisArchives_Content", SalesProjectSchema.ArchiveContentCheck);
            });
        });
        builder.Entity<SalesApprovalConfiguration>(entity =>
        {
            entity.Property(p => p.Version).IsConcurrencyToken();
            entity.HasData(new SalesApprovalConfiguration());
        });

        builder.Entity<MarketingPlan>(entity =>
        {
            entity.Property(p => p.Version).IsConcurrencyToken();
            entity.Property(p => p.ReviewedAt).IsConcurrencyToken();
            entity.Property(p => p.ReviewJson).HasColumnType("text");
            entity.HasIndex(p => new { p.UserId, p.Kind, p.Start }).IsUnique().HasDatabaseName(MarketingPlanSchema.UniquePeriod);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(p => p.UserId).OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_MarketingPlans_Period", MarketingPlanSchema.PeriodCheck);
                table.HasCheckConstraint("CK_MarketingPlans_Goals", MarketingPlanSchema.GoalsCheck);
                table.HasCheckConstraint("CK_MarketingPlans_Review", MarketingPlanSchema.ReviewCheck);
            });
        });

        builder.Entity<PerformanceGroup>(entity =>
        {
            entity.Property(g => g.Name).HasMaxLength(100);
            entity.HasIndex(g => g.Name).IsUnique();
            entity.Property(g => g.Version).IsConcurrencyToken();
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(g => g.LeaderId).OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table => table.HasCheckConstraint("CK_PerformanceGroups_Scope", PerformanceSchema.Group));
        });
        builder.Entity<PerformanceCycle>(entity =>
        {
            entity.HasKey(c => new { c.GroupId, c.Month });
            entity.Property(c => c.Version).IsConcurrencyToken();
            entity.HasOne<PerformanceGroup>().WithMany().HasForeignKey(c => c.GroupId).OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(c => c.MemberIds).HasMethod("gin");
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_PerformanceCycles_State", PerformanceSchema.Cycle);
                table.HasCheckConstraint("CK_PerformanceCycles_Workflow", PerformanceSchema.Workflow);
                table.HasCheckConstraint("CK_PerformanceCycles_Publication", PerformanceSchema.Publication);
            });
        });

        builder.Entity<DailyReport>(entity =>
        {
            entity.HasIndex(r => new { r.UserId, r.Date }).IsUnique().HasDatabaseName(DailyReportSchema.UniqueDay);
            entity.Property(r => r.Version).IsConcurrencyToken();
            entity.Property(r => r.UserId).IsConcurrencyToken();
            entity.Property(r => r.Date).IsConcurrencyToken();
            // Match the serialized marketing archive: the compiled model maps jsonb to JsonElement.
            entity.Property(r => r.FollowUps).HasColumnType("text");
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_DailyReports_Version", "\"Version\" > 0");
                table.HasCheckConstraint("CK_DailyReports_Date", DailyReportSchema.DateCheck);
                table.HasCheckConstraint("CK_DailyReports_Submission", DailyReportSchema.SubmissionCheck);
            });
        });

        builder.Entity<UserInfo>(entity =>
        {
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_AspNetUsers_AccountRole", $"\"Role\" IN ({(int)Role.User}, {(int)Role.Admin})");
                table.HasCheckConstraint("CK_AspNetUsers_ProjectStageLayout", "\"ProjectStageLayout\" IN ('horizontal', 'vertical')");
            });

            entity.Property(e => e.Role)
                .HasConversion<int>();

            entity.Property(e => e.UserName)
                .HasMaxLength(16);

            entity.HasOne(e => e.PrimaryDepartment)
                .WithMany()
                .HasForeignKey(e => e.PrimaryDepartmentId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<ATrustBinding>(entity =>
        {
            entity.ToTable("ATrustBindings", table => table.HasCheckConstraint("CK_ATrustBindings_Identity", """
                "DirectoryName" <> '' AND "DirectoryName" !~ '^ | $|[\u0001-\u001f\u007f-\u009f]' AND
                "LoginName" <> '' AND "LoginName" !~ '^ | $|[\u0001-\u001f\u007f-\u009f]'
                """));
            entity.Property(b => b.DirectoryName).HasMaxLength(ATrustBinding.MaxNameLength).UseCollation("C");
            entity.Property(b => b.LoginName).HasMaxLength(ATrustBinding.MaxNameLength).UseCollation("C");
            entity.Property(b => b.UserId).IsConcurrencyToken();
            entity.Property(b => b.Revision).IsConcurrencyToken();
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(b => b.UserId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(b => new { b.UserId, b.DirectoryName, b.LoginName }).IsUnique();
            entity.HasIndex(b => new { b.DirectoryName, b.LoginName });
        });

        builder.Entity<Department>(entity =>
        {
            entity.HasData(new Department { Id = Department.HeadquartersId, Name = Department.DefaultHeadquartersName });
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
            entity.HasData(new RoleGroup { Id = RoleGroup.RootId, Name = "角色总组" });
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

        builder.Entity<Channel>(entity =>
        {
            entity.HasIndex(channel => channel.FullName).IsUnique();
            entity.HasIndex(channel => new { channel.CreatedAt, channel.Id }).IsDescending(true, false);
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_Channels_FullName", ChannelSchema.FullNameCheck);
                table.HasCheckConstraint("CK_Channels_ChannelType", ChannelSchema.TypeCheck);
            });
        });

        builder.Entity<ChannelContact>(entity =>
        {
            entity.HasOne<Channel>().WithMany().HasForeignKey(contact => contact.ChannelId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(contact => new { contact.ChannelId, contact.CreatedAt, contact.Id });
            // Include the original channel in the UPDATE predicate as well as the lookup.
            entity.Property(contact => contact.ChannelId).IsConcurrencyToken();
            CustomerContactSchema.Configure(entity, nameof(ChannelContacts));
        });

        builder.Entity<Supplier>(entity =>
        {
            entity.HasIndex(s => s.FullName).IsUnique();
            entity.HasIndex(s => new { s.CreatedAt, s.Id }).IsDescending(true, false);
            entity.ToTable(table =>
            {
                foreach (var field in new[] { nameof(Supplier.FullName), nameof(Supplier.SupplyScope), nameof(Supplier.Address),
                    nameof(Supplier.Notes), nameof(Supplier.Phone), nameof(Supplier.Email), nameof(Supplier.Website) })
                    table.HasCheckConstraint($"CK_Suppliers_{field}", SupplierSchema.TrimmedText(field));
            });
        });

        builder.Entity<SupplierContact>(entity =>
        {
            entity.HasOne<Supplier>().WithMany().HasForeignKey(contact => contact.SupplierId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(contact => new { contact.SupplierId, contact.CreatedAt, contact.Id });
            entity.Property(contact => contact.SupplierId).IsConcurrencyToken();
            CustomerContactSchema.Configure(entity, nameof(SupplierContacts));
        });

        builder.Entity<Customer>(entity =>
        {
            entity.HasIndex(customer => customer.FullName).IsUnique();
            entity.HasIndex(customer => new { customer.CreatedAt, customer.Id });
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_Customers_FullName", "length(btrim(\"FullName\")) > 0");
                table.HasCheckConstraint("CK_Customers_RegistrationStatus",
                    "\"RegistrationStatus\" IN ('normal', 'cancelled', 'revoked', 'revoked_not_cancelled', 'abnormal', 'other_abnormal', 'unverified')");
            });
        });

        builder.Entity<CustomerAlias>(entity =>
        {
            entity.HasKey(alias => alias.CustomerId);
            entity.HasOne<Customer>().WithOne(customer => customer.Alias)
                .HasForeignKey<CustomerAlias>(alias => alias.CustomerId).OnDelete(DeleteBehavior.Cascade);
            entity.ToTable(table => table.HasCheckConstraint("CK_CustomerAliases_Name", "length(btrim(\"Name\")) > 0"));
        });

        builder.Entity<CustomerChannel>(entity =>
        {
            entity.HasKey(link => new { link.CustomerId, link.ChannelId });
            entity.HasIndex(link => link.ChannelId);
            entity.HasOne<Customer>().WithMany().HasForeignKey(link => link.CustomerId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(link => link.Channel).WithMany().HasForeignKey(link => link.ChannelId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<CustomerContact>(entity =>
        {
            entity.HasAlternateKey(contact => new { contact.Id, contact.CustomerId });
            entity.HasOne<Customer>().WithMany().HasForeignKey(contact => contact.CustomerId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(contact => new { contact.CustomerId, contact.CreatedAt, contact.Id });
            CustomerContactSchema.Configure(entity, nameof(CustomerContacts));
        });

        builder.Entity<CustomerFollowUp>(entity =>
        {
            entity.HasOne<Customer>().WithMany().HasForeignKey(f => f.CustomerId).OnDelete(DeleteBehavior.Cascade);
            entity.HasIndex(f => new { f.CustomerId, f.Date, f.CreatedAt, f.Id }).IsDescending(false, true, true, true);
            entity.Property(f => f.ContactIds).HasDefaultValueSql("ARRAY[]::uuid[]");
            entity.Property(f => f.ContactNames).HasDefaultValueSql("ARRAY[]::text[]");
            entity.Property(f => f.ChannelIds).HasDefaultValueSql("ARRAY[]::uuid[]");
            entity.Property(f => f.ChannelNames).HasDefaultValueSql("ARRAY[]::text[]");
            entity.Property(f => f.ChannelContactIds).HasDefaultValueSql("ARRAY[]::uuid[]");
            entity.Property(f => f.ChannelContactNames).HasDefaultValueSql("ARRAY[]::text[]");
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_CustomerFollowUps_Date", CustomerFollowUpSchema.DateCheck);
                table.HasCheckConstraint("CK_CustomerFollowUps_Targets", CustomerFollowUpSchema.TargetsCheck);
                table.HasCheckConstraint("CK_CustomerFollowUps_Content", CustomerFollowUpSchema.ContentCheck);
            });
        });

        builder.Entity<ProductLine>(entity =>
        {
            entity.HasIndex(line => line.Name).IsUnique();
            entity.ToTable(table => table.HasCheckConstraint("CK_ProductLines_Name", "length(btrim(\"Name\")) > 0"));
        });
        builder.HasSequence<long>("ServiceTicketNumbers");
        builder.Entity<ServiceTicket>(entity =>
        {
            entity.Property(ticket => ticket.Number).HasDefaultValueSql("nextval('\"ServiceTicketNumbers\"')");
            entity.HasIndex(ticket => ticket.Number).IsUnique();
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(ticket => ticket.CreatorId).OnDelete(DeleteBehavior.SetNull);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(ticket => ticket.ModifiedById).OnDelete(DeleteBehavior.SetNull);
            entity.HasOne(ticket => ticket.Customer).WithMany().HasForeignKey(ticket => ticket.CustomerId).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne(ticket => ticket.Contact).WithMany().HasForeignKey(ticket => new { ticket.ContactId, ticket.CustomerId })
                .HasPrincipalKey(contact => new { contact.Id, contact.CustomerId }).OnDelete(DeleteBehavior.Restrict);
            entity.HasIndex(ticket => new { ticket.CreatedAt, ticket.Id });
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_ServiceTickets_Completion", "(\"CompletedAt\" IS NULL AND \"CompletionDetails\" IS NULL) OR (\"CompletedAt\" IS NOT NULL AND \"CompletionDetails\" IS NOT NULL AND length(btrim(\"CompletionDetails\")) > 0)");
                table.HasCheckConstraint("CK_ServiceTickets_Identity", ServiceTicketSchema.IdentityCheck);
                table.HasCheckConstraint("CK_ServiceTickets_Type", "\"Type\" = 'fault'");
                table.HasCheckConstraint("CK_ServiceTickets_StartDate", "\"StartDate\" >= DATE '0001-01-02'");
            });
        });
        builder.Entity<FaultHandlingTicket>(entity =>
        {
            entity.HasKey(fault => fault.TicketId);
            entity.HasOne<ServiceTicket>().WithOne(ticket => ticket.FaultHandling).HasForeignKey<FaultHandlingTicket>(fault => fault.TicketId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne(fault => fault.ProductLine).WithMany().HasForeignKey(fault => fault.ProductLineId).OnDelete(DeleteBehavior.Restrict);
            entity.ToTable(table => table.HasCheckConstraint("CK_FaultHandlingTickets_Level", "\"ProblemLevel\" IN ('p1_data_loss', 'p1_security', 'p1_complaint', 'p1_key_function', 'p2_function_hardware', 'p2_network_business', 'p2_virus', 'p3_analysis', 'p4_consultation')"));
        });
        builder.Entity<ServiceTicketFollowUp>(entity =>
        {
            entity.HasOne<ServiceTicket>().WithMany().HasForeignKey(followUp => followUp.TicketId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(followUp => followUp.AuthorId).OnDelete(DeleteBehavior.SetNull);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(followUp => followUp.ModifiedById).OnDelete(DeleteBehavior.SetNull);
            entity.HasIndex(followUp => new { followUp.TicketId, followUp.CreatedAt, followUp.Id });
            entity.HasIndex(followUp => new { followUp.TicketId, followUp.FollowUpDate }).IsUnique();
            entity.ToTable(table =>
            {
                table.HasCheckConstraint("CK_ServiceTicketFollowUps_Content", "length(btrim(\"Content\")) > 0");
                table.HasCheckConstraint("CK_ServiceTicketFollowUps_Schedule", "\"FollowUpDate\" >= DATE '0001-01-02' AND cardinality(\"TimeSlots\") BETWEEN 1 AND 3 AND \"TimeSlots\" <@ ARRAY['morning', 'afternoon', 'evening']::text[] AND array_position(\"TimeSlots\", NULL) IS NULL AND ((\"HandlingMethod\" = 'remote' AND \"TravelHours\" IS NULL) OR (\"HandlingMethod\" = 'on_site' AND \"TravelHours\" IS NOT NULL AND \"TravelHours\" BETWEEN 1 AND 24))");
            });
        });

        builder.Entity<ServiceTicketLifecycleEvent>(entity =>
        {
            entity.HasOne<ServiceTicket>().WithMany().HasForeignKey(e => e.TicketId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<UserInfo>().WithMany().HasForeignKey(e => e.ActorId).OnDelete(DeleteBehavior.SetNull);
            entity.HasIndex(e => new { e.TicketId, e.TicketVersion }).IsUnique();
            entity.HasIndex(e => new { e.TicketId, e.OccurredAt, e.Id });
            entity.ToTable(table => table.HasCheckConstraint("CK_ServiceTicketLifecycleEvents_Event", ServiceTicketSchema.EventCheck));
        });
        builder.Entity<ServiceTicketOperation>(entity =>
        {
            entity.HasKey(o => new { o.ActorId, o.OperationId });
            entity.ToTable(table => table.HasCheckConstraint("CK_ServiceTicketOperations_Outcome", ServiceTicketSchema.OperationCheck));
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

        Features.DirectorySync.SyncHistory.Configure(builder);
        Features.SalesOrders.SalesOrder.Configure(builder);
        ConfigureDateTimeOffsetComparers(builder);
    }
}
