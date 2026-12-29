using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Features.DirectorySync;

// Internal source baseline for three-way reconciliation, not a second project list.
// Once linked, Id is the SalesProject primary key and never changes.
internal sealed class ImportedProject
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public required string Tenant { get; set; }
    public required string SourceId { get; set; }
    public required string SourceOwnerId { get; set; }
    public Guid OwnerId { get; set; }
    public Guid? CustomerId { get; set; }
    public Guid? ChannelId { get; set; }
    public string Name { get; set; } = "";
    public string? CustomerName { get; set; }
    public string? ChannelName { get; set; }
    public string? Stage { get; set; }
    public decimal? OpportunityAmount { get; set; }
    public string Issue { get; set; } = "";
    public bool Active { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public DateTimeOffset? SourceModifiedAt { get; set; }
    public string Detail { get; set; } = "";
    public string? NativeBaseline { get; set; }
    public Guid RunId { get; set; }

    internal static void Configure(ModelBuilder model)
    {
        var projects = model.Entity<ImportedProject>();
        projects.ToTable("ImportedProjects", table => table.HasCheckConstraint("CK_ImportedProjects_Amount",
            "\"OpportunityAmount\" BETWEEN 0.01 AND 9999999999.99 AND \"OpportunityAmount\" = round(\"OpportunityAmount\", 2)"));
        projects.HasIndex(p => new { p.Tenant, p.SourceId }).IsUnique();
        projects.HasIndex(p => new { p.OwnerId, p.UpdatedAt });
        projects.HasOne<SyncRun>().WithMany().HasForeignKey(p => p.RunId).OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed record ProjectDetail(string OwnerName, string? SourceType, string ProjectType, string? ProjectStatus,
    string? ExpectedSigningDate, string[] Contacts, Dictionary<string, string> Fields);

internal sealed record ProjectOwner(Guid Id, string Name);

// A scope is bound to this instance, not supplied by the HTTP caller. A change to
// either end of a binding requires a new preview and manual approval of that roster.
internal sealed class ProjectRoster
{
    private readonly Dictionary<string, Guid> _map;
    internal int Count => _map.Count;
    internal FxReader.ProjectScope Scope { get; }
    internal string Fingerprint { get; }

    private ProjectRoster(Dictionary<string, Guid> map, int expected)
    {
        _map = map;
        Scope = new FxReader.ProjectScope(map.Keys.ToArray(), expected);
        Fingerprint = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join(";",
            map.OrderBy(pair => pair.Key, StringComparer.Ordinal).Select(pair => $"{pair.Key}:{pair.Value:N}")))));
    }

    internal static ProjectRoster? Load(JsonElement root)
    {
        if (!root.TryGetProperty("projectOwners", out var owners) || owners.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty("projectOwnerCount", out var count) || count.ValueKind != JsonValueKind.Number ||
            !count.TryGetInt32(out var expected)) return null;
        var map = new Dictionary<string, Guid>(StringComparer.Ordinal);
        foreach (var binding in owners.EnumerateObject())
        {
            if (binding.Value.ValueKind != JsonValueKind.String || !binding.Value.TryGetGuid(out var local) ||
                local == Guid.Empty || map.ContainsValue(local) || !map.TryAdd(binding.Name, local) ||
                binding.Name.Length > 18 || binding.Name.StartsWith('0')) return null;
        }
        try { return new ProjectRoster(map, expected); }
        catch (SyncGuardException) { return null; }
    }

    internal async Task<Dictionary<string, ProjectOwner>> ResolveAsync(AppDbContext db, CancellationToken ct)
    {
        var ids = _map.Values.ToArray();
        var names = await db.Users.AsNoTracking().Where(u => ids.Contains(u.Id) && u.Role == Role.User)
            .Select(u => new ProjectOwner(u.Id, u.RealName)).ToDictionaryAsync(u => u.Id, ct);
        if (names.Count != _map.Count || names.Values.Any(u => string.IsNullOrWhiteSpace(u.Name))) return [];
        return _map.ToDictionary(x => x.Key, x => names[x.Value], StringComparer.Ordinal);
    }
}
