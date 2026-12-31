using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.DirectorySync;

namespace Platform.Web.Features.SalesOrders;

internal sealed class SalesOrder
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Tenant { get; set; } = null!;
    public string SourceId { get; set; } = null!;
    public string? Number { get; set; }
    public string? Name { get; set; }
    public string OwnerId { get; set; } = null!;
    public string OwnerName { get; set; } = null!;
    public string? CustomerName { get; set; }
    public decimal? Amount { get; set; }
    public string? Currency { get; set; }
    public DateOnly? OrderDate { get; set; }
    public string? Status { get; set; }
    public string? ProjectName { get; set; }
    public string? Remark { get; set; }
    // SyncHistory-protected display fields. Null means no web snapshot has been received.
    public string? WebFields { get; set; }
    // SyncHistory-protected SalesOrderContract[]; never infer originals from display fields.
    public string? ContractFiles { get; set; }
    public DateTimeOffset? SourceModifiedAt { get; set; }
    public DateTimeOffset SyncedAt { get; set; }
    public bool Active { get; set; }
    public Guid RunId { get; set; }

    internal static Dictionary<string, string?>? ReadWebFields(SyncHistory history, string? snapshot) =>
        snapshot == null ? null : history.Read<Dictionary<string, string?>>(snapshot);

    // A damaged supplement is unavailable for display; sync still reads snapshots strictly.
    internal static T? ReadForDisplay<T>(SyncHistory history, string? snapshot) where T : class
    {
        if (snapshot == null) return null;
        try { return history.Read<T>(snapshot); }
        catch (Exception ex) when (ex is CryptographicException or JsonException or FormatException) { return null; }
    }

    internal static (decimal Profit, decimal Margin) ReadProfitMetrics(SyncHistory history, string? snapshot)
    {
        static decimal Number(string? value) => decimal.TryParse(value, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
            CultureInfo.InvariantCulture, out var number) ? number : 0m;

        var fields = ReadForDisplay<Dictionary<string, string?>>(history, snapshot);
        var margin = fields?.GetValueOrDefault("grossMargin");
        // The source stores the tax-exclusive margin in percentage points, e.g. "18.23%".
        return (Number(fields?.GetValueOrDefault("grossProfit")), margin?.EndsWith('%') == true ? Number(margin[..^1]) : 0m);
    }

    internal static void Configure(ModelBuilder model)
    {
        var orders = model.Entity<SalesOrder>();
        orders.ToTable("SalesOrders", table => table.HasCheckConstraint("CK_SalesOrders_OwnerId", "\"OwnerId\" ~ '^(FSUID_[!-~]+|[1-9][0-9]*)$'"));
        orders.Property(o => o.Amount).HasColumnType("numeric");
        orders.HasIndex(o => new { o.Tenant, o.SourceId }).IsUnique();
        orders.HasIndex(o => new { o.OwnerId, o.SyncedAt }).HasFilter("\"Active\"");
        orders.HasOne<SyncRun>().WithMany().HasForeignKey(o => o.RunId).OnDelete(DeleteBehavior.Restrict);
    }
}
