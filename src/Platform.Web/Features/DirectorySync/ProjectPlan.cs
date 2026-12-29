using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.DirectorySync;

// Recheck scope after reading the remote pages. Native records, source baselines,
// relationship additions and the ledger all commit in the same transaction.
internal sealed class ProjectPlan(AppDbContext db, SyncHistory history, FxSnapshot source, SyncRun run, ProjectRoster roster)
{
    private const string Projects = "NewOpportunityObj";
    private const string Contacts = "NewOpportunityContactsObj";
    private readonly bool _apply = run.Mode == "apply";
    private readonly List<SyncEntry> _entries = [];
    private readonly HashSet<(Guid Customer, Guid Channel)> _checked = [];
    private HashSet<(Guid Customer, Guid Channel)> _linked = [];
    private HashSet<(Guid Customer, Guid Channel)> _previous = [];
    private Dictionary<(string Kind, string Id), Guid> _targets = [];
    private Dictionary<Guid, string> _customers = [], _channels = [];
    private Dictionary<Guid, CustomerContact> _contacts = [];
    private Dictionary<Guid, SalesProject> _projects = [];

    internal async Task<List<SyncEntry>> BuildAsync(CancellationToken ct)
    {
        var owners = await roster.ResolveAsync(db, ct);
        if (owners.Count != roster.Count || run.OwnerSet != roster.Fingerprint) throw new SyncGuardException("负责人名单未核实或已发生变化");
        var prior = await db.Set<ImportedProject>().Where(p => p.Tenant == source.Tenant).ToDictionaryAsync(x => x.SourceId, ct);
        _projects = await db.SalesProjects.Where(p => p.SourceId != null).ToDictionaryAsync(p => p.Id, ct);
        var inScope = await db.Set<SyncRun>().Where(r => r.OwnerSet == run.OwnerSet && r.Mode == "apply" && r.Rules == SyncRun.Projects)
            .Select(r => r.Id).ToHashSetAsync(ct);
        _previous = prior.Values.Where(x => x.CustomerId != null && x.ChannelId != null)
            .Select(x => (x.CustomerId!.Value, x.ChannelId!.Value)).ToHashSet();
        await LoadDirectory(ct);
        var contacts = source.Rows[Contacts].Where(r => ProjectValues.Read(r, "life_status") == "normal")
            .ToLookup(r => ProjectValues.Read(r, "new_opportunity_id"));
        var seen = new HashSet<string>();
        foreach (var row in source.Rows[Projects])
        {
            ct.ThrowIfCancellationRequested();
            var sourceOwner = FxReader.ProjectOwner(row);
            if (!owners.TryGetValue(sourceOwner, out var owner)) throw new SyncGuardException("收到名单外的项目，已拦截");
            var values = new ProjectValues(row, source.Options[Projects]);
            var sourceId = values.Text("_id")!;
            if (!seen.Add(sourceId)) throw new SyncGuardException("重复来源编号，已停止同步");
            var old = prior.GetValueOrDefault(sourceId);
            var name = values.Text("name") ?? "";
            var state = values.Text("life_status");
            if (state != "normal")
            {
                MarkInactive(old != null && inScope.Contains(old.RunId) ? old : null, sourceId, name, "skipped",
                    $"源项目非正常状态（{state ?? "未提供"}）");
                continue;
            }
            var item = new ImportedProject
            {
                Id = old?.Id ?? Guid.NewGuid(), Tenant = source.Tenant, SourceId = sourceId, Name = name,
                SourceOwnerId = sourceOwner, OwnerId = owner.Id, Active = true, UpdatedAt = DateTimeOffset.UtcNow, RunId = run.Id
            };
            var ids = contacts[sourceId].Select(c => ProjectValues.Read(c, "contact_id")).OfType<string>()
                .Distinct().Order(StringComparer.Ordinal).ToArray();
            var names = ResolveDirectory(values, item, ids, out var contactIds);
            var detail = values.Describe(item, owner, names, ids);
            item.Issue = string.Join('；', values.Issues.Distinct());
            var existing = _projects.GetValueOrDefault(item.Id);
            var before = old?.NativeBaseline == null ? [] : AuditFields(old, history.Read<ProjectDetail>(old.Detail));
            var after = AuditFields(item, detail);
            var changes = after.Keys.Union(before.Keys).Where(k => before.GetValueOrDefault(k) != after.GetValueOrDefault(k))
                .Select(k => new FieldChange(k, before.GetValueOrDefault(k), after.GetValueOrDefault(k))).ToArray();
            var action = existing == null ? "created" : changes.Length != 0 ? "updated" : "unchanged";
            var entry = new SyncEntry
            {
                Kind = "project", SourceId = sourceId, Name = name, RunId = run.Id, TargetId = existing?.Id,
                SourceModifiedAt = item.SourceModifiedAt, Reason = item.Issue, Issue = item.Issue.Length != 0, Action = action,
                SourceDigest = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new { row, ids }))),
                Changes = changes.Length == 0 ? null : history.Protect(changes)
            };
            _entries.Add(entry);
            var baseline = NativeProject.Map(item, detail, contactIds);
            var created = ProjectValues.Timestamp(values.Text("create_time"));
            if (baseline == null || created == null ||
                existing == null && old?.NativeBaseline != null ||
                existing != null && (old?.NativeBaseline == null || existing.SourceId != sourceId))
            {
                entry.Action = "conflict";
                entry.Issue = true;
                entry.Reason = baseline == null || created == null
                    ? "未建档：需核实项目名称、客户、建档或预签时间。" + item.Issue
                    : "本地项目或同步基准已丢失、编号不一致，不覆盖或重建。";
                continue;
            }
            if (action == "unchanged" && existing!.SourceIssue == item.Issue)
            {
                if (_apply && !inScope.Contains(old!.RunId)) old.RunId = run.Id;
                continue;
            }
            if (existing == null)
            {
                var project = NativeProject.Create(item, detail, baseline, created.Value, run.Id);
                if (_apply) { db.Add(project); entry.TargetId = project.Id; }
            }
            else
            {
                var draft = (SalesProject)db.Entry(existing).CurrentValues.ToObject();
                var conflict = NativeProject.Merge(draft, history.Read<NativeBaseline>(old!.NativeBaseline!), baseline, item, detail, run.Id);
                if (conflict != null)
                {
                    entry.Action = "conflict";
                    entry.Issue = true;
                    entry.Reason = conflict;
                    continue;
                }
                entry.Action = "updated";
                if (_apply) db.Entry(existing).CurrentValues.SetValues(draft);
            }
            if (!_apply) continue;
            item.NativeBaseline = history.Protect(baseline);
            item.Detail = history.Protect(detail);
            if (old == null) db.Add(item);
            else db.Entry(old).CurrentValues.SetValues(item);
        }
        foreach (var old in prior.Values.Where(x => !seen.Contains(x.SourceId) && inScope.Contains(x.RunId)))
            MarkInactive(old, old.SourceId, old.Name, "missing", "本次负责人名单内未返回，可能已转交、删除或权限变化");
        return _entries;
    }

    private async Task LoadDirectory(CancellationToken ct)
    {
        var latest = await db.Set<SyncRun>().Where(r => r.Rules == SyncRun.Directory && r.Tenant == source.Tenant &&
                r.Mode == "apply" && (r.Status == "succeeded" || r.Status == "warning"))
            .OrderByDescending(r => r.FinishedAt).Select(r => (Guid?)r.Id).FirstOrDefaultAsync(ct);
        if (!latest.HasValue) throw new SyncGuardException("请先同步客户、渠道及联系人");
        // Do not join a stopped, missing, deleted or conflicting directory row just because an old link exists.
        _targets = (await db.Set<SyncEntry>().Where(e => e.RunId == latest && e.TargetId != null &&
                (e.Kind == "customer" || e.Kind == "channel" || e.Kind == "customerContact") &&
                (e.Action == "created" || e.Action == "updated" || e.Action == "unchanged" || e.Action == "merged"))
            .Select(e => new { e.Kind, e.SourceId, e.TargetId }).ToListAsync(ct))
            .ToDictionary(e => (e.Kind, e.SourceId), e => e.TargetId!.Value);
        _linked = (await db.CustomerChannels.AsNoTracking().Select(x => new { x.CustomerId, x.ChannelId }).ToListAsync(ct))
            .Select(x => (x.CustomerId, x.ChannelId)).ToHashSet();
        _customers = await db.Customers.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.FullName, ct);
        _channels = await db.Channels.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.FullName, ct);
        var related = source.Rows[Contacts].Select(r => _targets.GetValueOrDefault(("customerContact", ProjectValues.Read(r, "contact_id") ?? "")))
            .Where(id => id != Guid.Empty).Distinct().ToArray();
        _contacts = await db.CustomerContacts.AsNoTracking().Where(c => related.Contains(c.Id)).ToDictionaryAsync(c => c.Id, ct);
    }

    private string[] ResolveDirectory(ProjectValues values, ImportedProject item, string[] ids, out Guid[] contactIds)
    {
        var customerRef = values.Text("account_id");
        var channelRef = values.Text("cooperation_channel__c");
        if (customerRef != null && _targets.TryGetValue(("customer", customerRef), out var customer) &&
            _customers.TryGetValue(customer, out var name)) { item.CustomerId = customer; item.CustomerName = name; }
        else values.Issues.Add("客户未匹配，未猜测建档");
        if (channelRef != null)
        {
            if (_targets.TryGetValue(("channel", channelRef), out var channel) && _channels.TryGetValue(channel, out var title))
            {
                item.ChannelId = channel;
                item.ChannelName = title;
                if (item.CustomerId.HasValue) EnsureRelation(item, item.CustomerId.Value, channel, values);
            }
            else values.Issues.Add("合作渠道未匹配");
        }
        var resolved = new Dictionary<Guid, string>();
        foreach (var id in ids)
        {
            if (_targets.TryGetValue(("customerContact", id), out var target) && _contacts.TryGetValue(target, out var c)
                && c.CustomerId == item.CustomerId) resolved.TryAdd(target, c.Name);
            else values.Issues.Add("项目联系人未映射或不属于该客户");
        }
        if (ids.Length == 0) values.Issues.Add("未找到有效项目联系人，未代选");
        contactIds = resolved.Keys.ToArray();
        return resolved.Values.ToArray();
    }

    private void EnsureRelation(ImportedProject project, Guid customer, Guid channel, ProjectValues values)
    {
        var pair = (customer, channel);
        if (_linked.Contains(pair)) return;
        var removed = _previous.Contains(pair);
        if (removed) values.Issues.Add("上次已有的客户渠道关系已解除，保留本地选择");
        if (!_checked.Add(pair)) return;
        _entries.Add(new SyncEntry
        {
            RunId = run.Id, Kind = "projectChannel", SourceId = project.SourceId, TargetId = customer,
            Name = project.CustomerName + " → " + project.ChannelName, Action = removed ? "conflict" : "created", Issue = removed,
            Reason = removed ? "关联已解除，不自动恢复" : "按此项目的客户和渠道来源编号补关联，同一组合仅处理一次",
            Changes = history.Protect(new[] { new FieldChange("关联渠道", null, channel.ToString()) })
        });
        if (_apply && !removed) db.CustomerChannels.Add(new CustomerChannel { CustomerId = customer, ChannelId = channel });
    }

    private void MarkInactive(ImportedProject? old, string id, string name, string action, string reason)
    {
        var entry = new SyncEntry { Kind = "project", SourceId = id, Name = name, TargetId = old?.Id,
            RunId = run.Id, Action = action, Reason = reason, Issue = old != null };
        _entries.Add(entry);
        if (old == null || !old.Active) return;
        entry.Changes = history.Protect(new[] { new FieldChange("来源可见状态", "活跃", "非活跃，保留历史") });
        if (!_apply) return;
        old.Active = false;
        if (_projects.TryGetValue(old.Id, out var local))
        {
            local.SourceIssue = reason;
            local.Version++;
            local.UpdatedAt = DateTimeOffset.UtcNow;
        }
        old.Issue = reason;
        old.RunId = run.Id;
        old.UpdatedAt = DateTimeOffset.UtcNow;
    }

    private static Dictionary<string, string?> AuditFields(ImportedProject p, ProjectDetail d)
    {
        var result = new Dictionary<string, string?>
        {
            ["名称"] = p.Name, ["负责人"] = d.OwnerName, ["来源负责人编号"] = p.SourceOwnerId, ["本地负责人"] = p.OwnerId.ToString(),
            ["客户"] = p.CustomerName, ["本地客户"] = p.CustomerId?.ToString(), ["渠道"] = p.ChannelName, ["本地渠道"] = p.ChannelId?.ToString(),
            ["联系人"] = string.Join("、", d.Contacts), ["原类型"] = d.SourceType, ["项目类型"] = d.ProjectType,
            ["原阶段"] = p.Stage, ["项目状态"] = d.ProjectStatus, ["预签时间"] = d.ExpectedSigningDate,
            ["商机金额"] = p.OpportunityAmount?.ToString("0.00", CultureInfo.InvariantCulture), ["待核对原因"] = p.Issue,
            ["来源可见状态"] = p.Active ? "活跃" : "非活跃", ["来源修改时间"] = p.SourceModifiedAt?.ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture)
        };
        foreach (var (label, value) in d.Fields) result.Add(label, value);
        return result;
    }
}
