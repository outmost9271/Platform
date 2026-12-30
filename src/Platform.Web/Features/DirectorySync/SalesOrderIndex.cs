using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Infrastructure.Storage;

namespace Platform.Web.Features.DirectorySync;

internal sealed record OrderListItem(string Id, string OwnerId, long Modified, string Digest, int ContractCount);
internal sealed record ReusedOrder(Guid Id, Guid RunId, bool Issue, string Reason);

// An incremental reply contains only requested details, NOT the membership of the sales department.
// The verified index is always complete, including in the zero-detail case.
internal sealed record SalesOrderSelection(bool Full, Dictionary<string, OrderListItem> Index,
    Dictionary<string, ReusedOrder> Reused, string[] Requested)
{
    internal string Summary() => $"{FxReader.SalesDepartment}销售订单 · {(Full ? "全量校准" : "智能增量")}"
        + $"（{Index.Values.Select(x => x.OwnerId).Distinct().Count()} 名负责人，{Index.Values.Sum(x => x.ContractCount)} 个合同附件）："
        + $"核对清单 {Index.Count} 笔，读取详情 {Requested.Length} 笔，复用 {Reused.Count} 笔。";

    internal void CheckDetail(int position, string id, string owner, long modified, int files)
    {
        if (position >= Requested.Length || Requested[position] != id || !Index.TryGetValue(id, out var item) ||
            item.OwnerId != owner || item.Modified != modified || item.ContractCount != files)
            throw new SyncGuardException("订单详情与本次授权清单或附件数量不一致，未提交。");
    }
}

internal sealed class SalesOrderIndex(AppDbContext db, SyncHistory history, IBlobStorage storage)
{
    internal async Task<SalesOrderSelection> SelectAsync(SalesOrderScope scope, bool forceFull,
        OrderListItem[] items, CancellationToken ct)
    {
        var index = items.ToDictionary(x => x.Id, StringComparer.Ordinal);
        var requested = new List<string>();
        var reused = new Dictionary<string, ReusedOrder>(StringComparer.Ordinal);
        var committed = db.Set<SyncRun>().AsNoTracking().Where(r => r.Rules == SyncRun.SalesOrders &&
            r.Mode == "apply" && (r.Status == "succeeded" || r.Status == "warning") && r.FinishedAt != null);
        var last = forceFull ? null : await committed.OrderByDescending(r => r.FinishedAt).ThenByDescending(r => r.Id)
            .Select(r => new { r.Id, r.OwnerSet, r.Tenant, r.FullOrderScan }).FirstOrDefaultAsync(ct);
        // A trial, an interrupted transfer, a different binding or an old unindexed batch cannot be a baseline.
        var key = scope.Key;
        var cutoff = DateTimeOffset.UtcNow.AddHours(-24);
        if (last?.FullOrderScan == null || last.OwnerSet != key || last.Tenant != scope.Tenant ||
            !await committed.AnyAsync(r => r.OwnerSet == key && r.Tenant == scope.Tenant &&
                r.FullOrderScan == true && r.FinishedAt > cutoff, ct))
            return new(true, index, reused, items.Select(x => x.Id).ToArray());

        var audit = await db.Set<SyncEntry>().AsNoTracking().Where(e => e.RunId == last.Id && e.Kind == "salesOrder" &&
                (e.Action == "created" || e.Action == "updated" || e.Action == "unchanged"))
            .Select(e => new { e.SourceId, e.TargetId, e.SourceDigest, e.Issue, e.Reason })
            .ToDictionaryAsync(e => e.SourceId, ct);
        var saved = await db.Set<SalesOrder>().AsNoTracking().Where(o => o.Active && o.Tenant == scope.Tenant)
            .ToDictionaryAsync(o => o.SourceId, ct);
        foreach (var item in items)
        {
            ct.ThrowIfCancellationRequested();
            if (!audit.TryGetValue(item.Id, out var entry) || entry.SourceDigest != item.Digest ||
                !saved.TryGetValue(item.Id, out var order) || entry.TargetId != order.Id || order.OwnerId != item.OwnerId ||
                order.SourceModifiedAt?.ToUnixTimeMilliseconds() != item.Modified || !await CompleteAsync(order, item, ct))
            {
                requested.Add(item.Id);
                continue;
            }
            reused.Add(item.Id, new(order.Id, order.RunId, entry.Issue, entry.Reason));
        }
        return new(false, index, reused, requested.ToArray());
    }

    private async Task<bool> CompleteAsync(SalesOrder order, OrderListItem item, CancellationToken ct)
    {
        var fields = SalesOrder.ReadWebFields(history, order.WebFields);
        if (fields == null || fields.Count != SalesOrderWebFields.Labels.Count ||
            !fields.Keys.All(SalesOrderWebFields.Labels.ContainsKey)) return false;
        var files = order.ContractFiles == null ? [] : history.Read<SalesOrderContract[]>(order.ContractFiles);
        if (files.Length != item.ContractCount || files.Any(f => !f.IsValid) ||
            files.Select(f => f.Id).Distinct().Count() != files.Length) return false;
        // A missing or corrupt local original needs a fresh per-file ticket, even for an unchanged source.
        foreach (var file in files)
            if (!await SalesOrderFileTransfer.VerifiedAsync(storage, file, ct)) return false;
        return true;
    }

    internal static OrderListItem[] Validate(OrderListItem[]? items, int expected)
    {
        if (expected is <= 0 or >= 1000 || items == null || items.Length != expected)
            throw new SyncGuardException("销售订单网页清单为空、截断或数量不符。");
        string? previous = null;
        foreach (var item in items)
        {
            if (item == null || item.Id.Length != 24 || !item.Id.All(char.IsAsciiHexDigit) ||
                string.CompareOrdinal(previous, item.Id) >= 0 || string.IsNullOrEmpty(item.OwnerId) ||
                item.OwnerId[0] == '0' || !item.OwnerId.All(char.IsAsciiDigit) || !SalesOrderContract.IsHexId(item.Digest) ||
                ProjectValues.Timestamp(item.Modified.ToString(CultureInfo.InvariantCulture)) == null ||
                item.ContractCount is < 0 or > 65536)
                throw new SyncGuardException("销售订单网页清单编号、顺序、摘要或版本不正确。");
            previous = item.Id;
        }
        return items;
    }
}
