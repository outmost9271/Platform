using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Features.DirectorySync;

// Keep the ledger independent of the lifetime of the target rows. A manual deletion must
// still have a traceable source ID, and must not cause the next scan to recreate it.
internal sealed class SyncRun
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Mode { get; set; } = "apply";
    public string Trigger { get; set; } = "scheduled";
    public string Status { get; set; } = "running";
    public string Message { get; set; } = "等待读取";
    public string? Tenant { get; set; }
    public DateTimeOffset StartedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ClaimedAt { get; set; }
    public DateTimeOffset? FinishedAt { get; set; }
    public string Counts { get; set; } = "[]";
    internal const string Directory = "directory-v1";
    internal const string Organization = "organization-v1";
    // Archive-only previews do not authorize writes into native project management.
    internal const string Projects = "projects-v2";
    internal const string SalesOrders = "sales-orders-v1";
    public string? OwnerSet { get; set; }
    // Requested while queued, actual scan mode once the sales-order batch completes.
    public bool? FullOrderScan { get; set; }
    public string Rules { get; set; } = Directory;
}

internal sealed class SyncLink
{
    public required string Tenant { get; set; }
    public required string Kind { get; set; }
    public required string SourceId { get; set; }
    public string? SourceCode { get; set; }
    public required string Name { get; set; }
    public Guid TargetId { get; set; }
    public Guid AppliedRunId { get; set; }
    public string? MergedInto { get; set; }
    public required string Baseline { get; set; }
}

internal sealed class SyncEntry
{
    public Guid RunId { get; set; }
    public required string Kind { get; set; }
    public required string SourceId { get; set; }
    public string? SourceCode { get; set; }
    public required string Name { get; set; }
    public Guid? TargetId { get; set; }
    public DateTimeOffset? SourceModifiedAt { get; set; }
    public string Action { get; set; } = "unchanged";
    public string Reason { get; set; } = "";
    public bool Issue { get; set; }
    public string? Changes { get; set; }
    public string? SourceDigest { get; set; }
}

internal sealed record FieldChange(string Field, string? Before, string? After);
internal sealed record SyncCount(string Kind, int Read, int Created, int Updated, int Merged, int Skipped,
    int Unchanged, int Issues, int Missing, int Conflict);

internal sealed class SyncHistory(IDataProtectionProvider provider)
{
    private readonly IDataProtector _protector = provider.CreateProtector("Platform.DirectorySync.v1");
    public string Protect<T>(T value) => _protector.Protect(JsonSerializer.Serialize(value));
    public T Read<T>(string value) => JsonSerializer.Deserialize<T>(_protector.Unprotect(value))!;

    internal static void Configure(ModelBuilder model)
    {
        ImportedProject.Configure(model);
        var runs = model.Entity<SyncRun>().ToTable("DirectorySyncRuns");
        runs.Property(x => x.Status).IsConcurrencyToken();
        runs.HasIndex(x => x.Status).IsUnique().HasFilter("\"Status\" = 'running'");
        runs.HasIndex(x => x.StartedAt);
        var links = model.Entity<SyncLink>().ToTable("DirectorySyncLinks");
        links.HasKey(x => new { x.Tenant, x.Kind, x.SourceId });
        links.HasIndex(x => new { x.Kind, x.TargetId }).IsUnique().HasFilter("\"MergedInto\" IS NULL");
        links.HasOne<SyncRun>().WithMany().HasForeignKey(x => x.AppliedRunId).OnDelete(DeleteBehavior.Restrict);
        var entries = model.Entity<SyncEntry>().ToTable("DirectorySyncEntries");
        entries.HasKey(x => new { x.RunId, x.Kind, x.SourceId });
        entries.HasOne<SyncRun>().WithMany().HasForeignKey(x => x.RunId).OnDelete(DeleteBehavior.Restrict);
        entries.HasIndex(x => new { x.Kind, x.SourceId });
        entries.HasIndex(x => x.TargetId);
    }

    internal static SyncCount[] Summarize(IEnumerable<SyncEntry> entries) => entries.GroupBy(x => x.Kind)
        .Select(g => new SyncCount(g.Key, g.Count(x => x.Action != "missing"), g.Count(x => x.Action == "created"),
            g.Count(x => x.Action == "updated"), g.Count(x => x.Action == "merged"), g.Count(x => x.Action == "skipped"),
            g.Count(x => x.Action == "unchanged"), g.Count(x => x.Issue), g.Count(x => x.Action == "missing"),
            g.Count(x => x.Action == "conflict"))).ToArray();
}
