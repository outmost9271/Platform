using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.Suppliers.Models;

namespace Platform.Web.Features.DirectorySync;

// A preview uses the same planner and relationship resolution, but never attaches new
// business entities, touches tracked values or advances source -> target mappings.
internal sealed class DirectoryPlan(AppDbContext db, SyncHistory history, FxSnapshot snapshot, SyncRun run, SyncPolicy policy)
{
    private readonly bool _apply = run.Mode == "apply";
    private readonly List<SyncEntry> _entries = [];
    private readonly Dictionary<(string Kind, string Id), Guid> _resolved = [];
    private readonly Dictionary<(string Kind, string Id), SyncEntry> _seen = [];
    private Dictionary<(string Kind, string Id), SyncLink> _links = [];
    private Dictionary<string, string> _vendors = [];
    private HashSet<(Guid Customer, Guid Channel)> _relations = [];

    public async Task<List<SyncEntry>> BuildAsync(CancellationToken ct)
    {
        _links = (await db.Set<SyncLink>().Where(x => x.Tenant == snapshot.Tenant &&
                (x.Kind == "customer" || x.Kind == "channel" || x.Kind == "supplier" ||
                 x.Kind == "customerContact" || x.Kind == "channelContact")).ToListAsync(ct))
            .ToDictionary(x => (x.Kind, x.SourceId));
        _relations = (await db.CustomerChannels.AsNoTracking().Select(r => new { r.CustomerId, r.ChannelId })
            .ToListAsync(ct)).Select(x => (x.CustomerId, x.ChannelId)).ToHashSet();
        _vendors = (snapshot.Rows.GetValueOrDefault("main_partner__c") ?? [])
            .Where(x => x.TryGetProperty("name", out var n) && !string.IsNullOrWhiteSpace(n.GetString()))
            .ToDictionary(x => x.GetProperty("_id").GetString()!, x => x.GetProperty("name").GetString()!.Trim());
        await PlanAsync<Channel>("channel_management__c", "channel", x => x.Id, x => x.FullName, ct);
        await PlanAsync<Customer>("AccountObj", "customer", x => x.Id, x => x.FullName, ct);
        await PlanAsync<Supplier>("SupplierObj", "supplier", x => x.Id, x => x.FullName, ct);
        await PlanAsync<CustomerContact>("ContactObj", "customerContact", x => x.Id, null, ct);
        await PlanAsync<ChannelContact>("channel_contact__c", "channelContact", x => x.Id, null, ct);
        foreach (var (key, link) in _links)
        {
            if (_seen.ContainsKey(key)) continue;
            _entries.Add(new SyncEntry
            {
                RunId = run.Id, Kind = link.Kind, SourceId = link.SourceId, TargetId = link.TargetId,
                SourceCode = link.SourceCode, Name = link.Name, Action = "missing", Issue = true,
                Reason = "完整扫描未返回已映射编号；请检查源端删除、权限和范围。本地记录与映射保留。"
            });
        }
        return _entries;
    }

    private async Task PlanAsync<T>(string api, string kind, Func<T, Guid> id, Func<T, string>? name, CancellationToken ct)
        where T : class, new()
    {
        var local = await db.Set<T>().ToDictionaryAsync(id, ct);
        var names = name == null ? null : local.Values.ToDictionary(name, id, StringComparer.Ordinal);
        var aliases = kind == "customer" ? policy.MergeCustomers : [];
        var source = snapshot.Rows[api].Select(x => new SourceRecord(snapshot, api, kind, x)).ToDictionary(x => x.Id);
        var duplicates = source.Values.Where(x => x.Exclusion == null && !aliases.ContainsKey(x.Id))
            .GroupBy(x => x.Name).Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet();
        foreach (var item in source.Values.OrderBy(x => aliases.ContainsKey(x.Id)))
        {
            ct.ThrowIfCancellationRequested();
            var key = (kind, item.Id);
            var link = _links.GetValueOrDefault(key);
            var entry = new SyncEntry
            {
                RunId = run.Id, Kind = kind, SourceId = item.Id, Name = item.Name, SourceCode = item.Code,
                SourceModifiedAt = item.Modified, TargetId = link?.TargetId, SourceDigest = item.Digest()
            };
            _entries.Add(entry);
            _seen.Add(key, entry);
            if (item.Exclusion is { } reason)
            {
                entry.Action = "skipped";
                entry.Issue = link != null || reason == "源档状态未知";
                entry.Reason = reason + (link != null ? "；此前已同步，保留本地档案，未删除" : "；不导入");
                continue;
            }
            if (aliases.TryGetValue(item.Id, out var primary))
            {
                Merge(item, primary, source.GetValueOrDefault(primary), entry, link);
                continue;
            }
            if (link?.MergedInto != null)
            {
                Conflict(entry, "已有合并映射，合并规则发生变化，禁止覆盖主档");
                continue;
            }
            if (link != null && !local.ContainsKey(link.TargetId))
            {
                Conflict(entry, "本地档案已删除，不自动重建；请核对原目标编号");
                continue;
            }
            if (names != null && (names.TryGetValue(item.Name, out var taken) && taken != link?.TargetId ||
                                  link == null && duplicates.Contains(item.Name)))
            {
                Conflict(entry, "同名档案没有确认过的映射，不按名称自动合并");
                continue;
            }
            item.Map(_vendors);
            if (item.Problem != null) { Conflict(entry, item.Problem); continue; }
            var target = link == null ? new T() : local[link.TargetId];
            var targetId = id(target);
            var prior = link == null ? [] : history.Read<Dictionary<string, string?>>(link.Baseline);
            if (!Relationships(item, target, targetId, link, prior, entry, out var newRelation)) continue;
            var fields = db.Entry(target);
            var changes = new List<FieldChange>();
            var conflicts = new List<string>();
            var next = new Dictionary<string, string?>(prior);
            foreach (var (field, value) in item.Values)
            {
                var before = link == null ? null : Display(fields.Property(field).CurrentValue);
                var after = Display(value);
                next[field] = after;
                if (before == after) continue;
                if (link != null && !CanWrite(prior.GetValueOrDefault(field), before, after)) conflicts.Add(field);
                changes.Add(new(field, before, after));
            }
            if (newRelation != null)
            {
                next["LinkedChannel"] = newRelation.ChannelId.ToString();
                changes.Add(new("关联渠道", null, next["LinkedChannel"]));
            }
            if (link == null && target is Customer) changes.Add(new("登记状态", null, "未核实（源端无工商登记状态）"));
            if (conflicts.Count > 0)
            {
                Conflict(entry, "本地已改动或源值清空，整条保留；显示本地与源端拟写值。冲突字段：" + string.Join('、', conflicts), changes);
                continue;
            }
            entry.TargetId = link == null && !_apply ? null : targetId;
            entry.Action = link == null ? "created" : changes.Count > 0 ? "updated" : "unchanged";
            entry.Issue = item.Warnings.Count != 0;
            entry.Reason = string.Join('；', item.Warnings);
            if (changes.Count != 0 || item.Exceptions.Count != 0)
                entry.Changes = history.Protect(changes.Concat(item.Exceptions).ToArray());
            _resolved[key] = targetId;
            if (names != null) names[item.Name] = targetId;
            if (!_apply) continue;
            if (link == null)
            {
                fields.Property("CreatedAt").CurrentValue = item.Created;
                if (target is Customer customer) customer.RegistrationStatus = "unverified";
                db.Add(target);
                link = NewLink(entry, targetId, null);
            }
            if (changes.Count != 0)
            {
                foreach (var (field, value) in item.Values) fields.Property(field).CurrentValue = value;
                if (newRelation != null) db.Add(newRelation);
            }
            if (entry.Action != "unchanged" || link.SourceCode != entry.SourceCode)
            {
                link.SourceCode = entry.SourceCode;
                link.Name = entry.Name;
                link.AppliedRunId = run.Id;
                link.Baseline = history.Protect(next);
            }
        }
    }

    private bool Relationships<T>(SourceRecord item, T target, Guid targetId, SyncLink? link,
        Dictionary<string, string?> prior, SyncEntry entry, out CustomerChannel? addition)
    {
        addition = null;
        if (target is ContactRecord contact)
        {
            var owner = contact is CustomerContact ? "customer" : "channel";
            if (item.Parent == null) return Conflict(entry, "联系人缺少归属单位，待补充后重试");
            if (!_resolved.TryGetValue((owner, item.Parent), out var parent))
            {
                var cause = _seen.TryGetValue((owner, item.Parent), out var org)
                    ? org.Reason.Split('；')[0] : "本批未返回，请核实源端是否存在及查询权限";
                return Conflict(entry, $"归属单位{cause}，暂不挂接。来源标识：{item.Parent}");
            }
            var old = contact is CustomerContact cc ? cc.CustomerId : ((ChannelContact)contact).ChannelId;
            if (link != null && parent != old) return Conflict(entry, "联系人归属发生变化，不自动跨单位移动", [new("归属单位", old.ToString(), parent.ToString())]);
            item.Values[contact is CustomerContact ? "CustomerId" : "ChannelId"] = parent;
        }
        else if (target is Customer)
        {
            var previous = prior.GetValueOrDefault("LinkedChannel");
            var channel = item.ChannelSourceId != null && _resolved.TryGetValue(("channel", item.ChannelSourceId), out var id) ? id : (Guid?)null;
            if (previous != null && (previous != channel?.ToString() || !_relations.Contains((targetId, channel!.Value))))
                return Conflict(entry, "关联渠道变更或本地已解除，保留现状以免影响项目及跟进", [new("关联渠道", previous, channel?.ToString())]);
            if (item.ChannelSourceId != null && !channel.HasValue) item.Warnings.Add($"渠道未同步，未建立关联：{item.ChannelSourceId}");
            if (channel.HasValue && previous == null)
            {
                if (!_relations.Contains((targetId, channel.Value)))
                    addition = new CustomerChannel { CustomerId = targetId, ChannelId = channel.Value };
                else if (link != null) item.Warnings.Add("同一渠道已由本地关联，未接管该关联");
            }
        }
        return true;
    }

    private void Merge(SourceRecord item, string primary, SourceRecord? master, SyncEntry entry, SyncLink? link)
    {
        if (master == null || master.Name != item.Name || !_resolved.TryGetValue((item.Kind, primary), out var target) ||
            link != null && (link.TargetId != target || link.MergedInto != primary))
        {
            Conflict(entry, $"合并主档 {primary} 未就绪、名称或映射变化；不自动重定向");
            return;
        }
        _resolved[(item.Kind, item.Id)] = target;
        entry.TargetId = _apply || link != null ? target : null;
        entry.Action = link == null ? "merged" : "unchanged";
        entry.Reason = $"按已确认的双编号映射并入 {master.Code}（{primary}）；资料取主档，联系人归并至主档";
        if (item.ChannelSourceId != null && item.ChannelSourceId != master.ChannelSourceId)
        {
            entry.Issue = true;
            entry.Reason += $"；副档另有关联渠道 {item.ChannelSourceId}，待核对";
        }
        if (_apply && link == null) NewLink(entry, target, primary);
    }

    private SyncLink NewLink(SyncEntry entry, Guid target, string? primary)
    {
        var link = new SyncLink
        {
            Tenant = snapshot.Tenant, Kind = entry.Kind, SourceId = entry.SourceId, TargetId = target,
            AppliedRunId = run.Id, SourceCode = entry.SourceCode, Name = entry.Name, MergedInto = primary, Baseline = ""
        };
        db.Add(link);
        return link;
    }

    private bool Conflict(SyncEntry entry, string reason, List<FieldChange>? proposed = null)
    {
        entry.Action = "conflict";
        entry.Issue = true;
        entry.Reason = reason;
        if (proposed != null) entry.Changes = history.Protect(proposed);
        return false;
    }

    // An empty projection can be a permissions change. Never clear a populated value blindly.
    internal static bool CanWrite(string? baseline, string? current, string? source) =>
        current == source || current == baseline && source != null;
    private static string? Display(object? value) => value switch
    {
        string[] values => values.Length == 0 ? null : string.Join("；", values),
        bool b => b ? "是" : "否",
        _ => value?.ToString()
    };
}
