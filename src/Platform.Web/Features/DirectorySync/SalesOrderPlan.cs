using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.SalesOrders;

namespace Platform.Web.Features.DirectorySync;

// A read-only projection, not a local order workflow. Preview never mutates tracked entities.
internal sealed class SalesOrderPlan(AppDbContext db, SyncHistory history, SalesOrderSnapshot source, SyncRun run)
{
    private static readonly KeyValuePair<string, string>[] WebColumns =
        [.. SalesOrderWebFields.Labels.OrderBy(field => field.Key, StringComparer.Ordinal)];

    internal async Task<List<SyncEntry>> BuildAsync(CancellationToken ct)
    {
        var apply = run.Mode == "apply";
        if (source.WebDetails is { } details && details.Count != source.Rows.Count)
            throw new SyncGuardException("销售订单网页详情与订单数量不一致。");
        if (await db.Set<SalesOrder>().AnyAsync(x => x.Tenant != source.Tenant, ct))
            throw new SyncGuardException("已有其他企业的销售订单，拒绝跨企业同步。");
        var existing = await db.Set<SalesOrder>().ToDictionaryAsync(x => x.SourceId, ct);
        var customers = source.WebDetails != null ? [] : await (from l in db.Set<SyncLink>()
            join c in db.Customers on l.TargetId equals c.Id
            where l.Tenant == source.Tenant && l.Kind == "customer"
            select new { l.SourceId, c.FullName }).ToDictionaryAsync(x => x.SourceId, x => x.FullName, ct);
        var projects = source.WebDetails != null ? [] : await db.Set<ImportedProject>()
            .Where(p => p.Tenant == source.Tenant && p.Active).ToDictionaryAsync(p => p.SourceId, p => p.Name, ct);
        var entries = new List<SyncEntry>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var now = DateTimeOffset.UtcNow;
        if (source.Selection is { } selection)
        {
            // Keep unchanged orders in the per-run ledger and out of the missing-record pass.
            foreach (var (id, baseline) in selection.Reused)
            {
                var item = selection.Index[id];
                if (!seen.Add(id) || !existing.Remove(id, out var local) || !local.Active || local.Id != baseline.Id ||
                    local.RunId != baseline.RunId || local.OwnerId != item.OwnerId || local.SourceModifiedAt?.ToUnixTimeMilliseconds() != item.Modified)
                    throw new SyncGuardException("核对期间本地销售订单已变动，请重新试算。");
                entries.Add(new SyncEntry
                {
                    RunId = run.Id, Kind = "salesOrder", SourceId = id, SourceCode = local.Number, TargetId = local.Id,
                    Name = local.Name ?? local.Number ?? id, SourceModifiedAt = local.SourceModifiedAt, SourceDigest = item.Digest,
                    Action = "unchanged", Issue = baseline.Issue, Reason = baseline.Reason
                });
            }
        }
        foreach (var row in source.Rows)
        {
            ct.ThrowIfCancellationRequested();
            var id = Value(row, "_id") ?? throw new SyncGuardException("缺少销售订单标识。");
            if (!seen.Add(id)) throw new SyncGuardException("重复的销售订单标识。");
            existing.Remove(id, out var prior);
            var issues = new List<string>();
            var order = Project(source, row, id, customers, projects, issues, run.Id, now);
            if (prior != null) order.Id = prior.Id;
            var before = prior == null ? [] : Fields(prior);
            var changes = Fields(order).Where(p => p.Value != before.GetValueOrDefault(p.Key))
                .Select(p => new FieldChange(p.Key, before.GetValueOrDefault(p.Key), p.Value)).ToList();
            var web = source.WebDetails?[id];
            var webFields = web?.Fields;
            var webChanged = webFields != null && CompareWebFields(prior?.WebFields, webFields, changes);
            var files = web?.ContractFiles;
            var filesChanged = files != null && CompareContracts(prior?.ContractFiles, files, changes);
            var action = prior == null ? "created" : changes.Count > 0 || webChanged ? "updated" : "unchanged";
            if (apply && action != "unchanged")
            {
                if (files != null && files.Any(f => !f.IsValid))
                    throw new SyncGuardException("合同原件尚未完成校验。");
                order.ContractFiles = filesChanged ? (files!.Length == 0 ? null : history.Protect(files)) : prior?.ContractFiles;
                order.WebFields = webChanged ? history.Protect(webFields) : prior?.WebFields;
                if (prior == null) db.Add(order);
                else db.Entry(prior).CurrentValues.SetValues(order);
            }
            entries.Add(new SyncEntry
            {
                RunId = run.Id, Kind = "salesOrder", SourceId = id, SourceCode = order.Number,
                Name = order.Name ?? order.Number ?? id, TargetId = apply ? order.Id : prior?.Id,
                Action = action, Issue = issues.Count > 0, Reason = string.Join('；', issues),
                SourceModifiedAt = order.SourceModifiedAt, SourceDigest = source.Selection?.Index[id].Digest,
                Changes = changes.Count == 0 ? null : history.Protect(changes)
            });
        }
        if (source.Selection != null && !seen.SetEquals(source.Selection.Index.Keys))
            throw new SyncGuardException("订单详情与复用记录未覆盖完整清单，拒绝处理缺失订单。");
        foreach (var old in existing.Values.Where(x => x.Active))
        {
            entries.Add(new SyncEntry
            {
                RunId = run.Id, Kind = "salesOrder", SourceId = old.SourceId, SourceCode = old.Number,
                TargetId = old.Id, Name = old.Name ?? old.Number ?? old.SourceId, Action = "missing", Issue = true,
                Reason = "本次销售部范围未返回，正式执行后不再展示，请核对转交、删除或可见范围。",
                Changes = history.Protect(new[] { new FieldChange("当前范围", "是", "否") })
            });
            if (!apply) continue;
            old.Active = false;
            old.RunId = run.Id;
            old.SyncedAt = now;
        }
        return entries;
    }

    private bool CompareContracts(string? saved, SalesOrderContract[] files, List<FieldChange> changes)
    {
        var previous = saved == null ? [] : history.Read<SalesOrderContract[]>(saved);
        if (previous.Length == files.Length && previous.Zip(files).All(pair =>
            pair.First.Id == pair.Second.Id && pair.First.Name == pair.Second.Name &&
            (pair.Second.Sha256.Length == 0 ? pair.Second.AcceptsLength(pair.First.Size) : pair.First == pair.Second))) return false;
        changes.Add(new FieldChange("合同原件", $"{previous.Length} 个", $"{files.Length} 个"));
        return true;
    }

    private bool CompareWebFields(string? snapshot, Dictionary<string, string?> fields, List<FieldChange> changes)
    {
        if (fields.Count != WebColumns.Length) throw new SyncGuardException("销售订单网页详情字段数量不符。");
        var before = SalesOrder.ReadWebFields(history, snapshot);
        // The first complete snapshot is meaningful even if all its values are null.
        var changed = before == null;
        foreach (var (key, label) in WebColumns)
        {
            if (!fields.TryGetValue(key, out var value)) throw new SyncGuardException("销售订单网页详情字段不完整。");
            var old = before?.GetValueOrDefault(key);
            if (old == value) continue;
            changes.Add(new FieldChange(label, old, value));
            changed = true;
        }
        return changed;
    }

    internal static SalesOrder Project(SalesOrderSnapshot data, JsonElement row, string id,
        Dictionary<string, string> customers, Dictionary<string, string> projects, List<string> issues, Guid runId, DateTimeOffset now)
    {
        var web = data.WebDetails == null ? null : data.WebDetails.GetValueOrDefault(id)
            ?? throw new SyncGuardException("缺少销售订单对应的网页详情。");
        if (web?.UnresolvedProjectId is { } reference)
            issues.Add($"网页未返回关联项目名称，请核对来源项目编号 {reference}");
        var owner = FxReader.OrderOwner(row);
        if (!data.Owners.TryGetValue(owner, out var ownerName)) throw new SyncGuardException("订单负责人不属于销售部。");
        string? Get(string field) => data.Columns.TryGetValue(field, out var key) ? Value(row, key) : null;
        string? Label(string field) => Get(field) is { } code ? data.Options.GetValueOrDefault(data.Columns[field])?.GetValueOrDefault(code) ?? code : null;
        string? Resolve(string field, Dictionary<string, string> names, string kind)
        {
            if (Get(field) is not { } reference) return null;
            if (names.TryGetValue(reference, out var name)) return name;
            issues.Add($"{kind}来源编号未匹配");
            return null;
        }
        decimal? amount = null;
        if (Get("amount") is { } text)
        {
            if (decimal.TryParse(text, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                    CultureInfo.InvariantCulture, out var number)) amount = number;
            else issues.Add("订单金额格式异常，未填零");
        }
        DateOnly? date = null;
        if (Get("date") is { } raw)
        {
            if (ProjectValues.SigningDate(raw) is { } day) date = DateOnly.ParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture);
            else issues.Add("订单日期格式异常");
        }
        var life = Value(row, "life_status");
        var status = Label("status");
        if (life != null && (life != "normal" || status == null))
            status = data.Options.GetValueOrDefault("life_status")?.GetValueOrDefault(life) ?? (life == "normal" ? "正常" : life);
        var name = Value(row, "name");
        var code = Get("number");
        if (data.Columns.GetValueOrDefault("number") == "name") name = null;
        if (code == null && name == null) issues.Add("缺少单号及名称");
        return new SalesOrder
        {
            Id = Guid.NewGuid(), Tenant = data.Tenant, SourceId = id, OwnerId = owner, OwnerName = ownerName,
            Name = name, Number = code, CustomerName = web != null ? web.CustomerName : Resolve("customer", customers, "客户"),
            ProjectName = web != null ? web.ProjectName : Get("projectName") ?? Resolve("project", projects, "项目"),
            Amount = amount, Currency = Label("currency"),
            Status = status, OrderDate = date, Remark = Get("remark"), Active = true, RunId = runId,
            SyncedAt = now, SourceModifiedAt = ProjectValues.Timestamp(Value(row, "last_modified_time"))
        };
    }

    private static string? Value(JsonElement row, string field)
    {
        if (!row.TryGetProperty(field, out var value) || value.ValueKind == JsonValueKind.Null) return null;
        if (value.ValueKind == JsonValueKind.Array && value.GetArrayLength() == 0) return null;
        if (value.ValueKind == JsonValueKind.Array && value.GetArrayLength() == 1) value = value[0];
        if (value.ValueKind == JsonValueKind.Object) return Value(value, "_id");
        if (value.ValueKind is not (JsonValueKind.String or JsonValueKind.Number))
            throw new SyncGuardException("销售订单字段格式异常，请核实对象定义。");
        var text = value.ToString().Trim();
        if (text.Contains('\0')) throw new SyncGuardException("销售订单字段含无效字符。");
        return text.Length == 0 ? null : text;
    }

    private static Dictionary<string, string?> Fields(SalesOrder order) => new()
    {
        ["当前范围"] = order.Active ? "是" : "否", ["订单编号"] = order.Number, ["订单名称"] = order.Name,
        ["客户"] = order.CustomerName, ["项目"] = order.ProjectName, ["负责人标识"] = order.OwnerId,
        ["负责人"] = order.OwnerName, ["金额"] = order.Amount?.ToString("G29", CultureInfo.InvariantCulture),
        ["币种"] = order.Currency, ["订单日期"] = order.OrderDate?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        ["状态"] = order.Status, ["备注"] = order.Remark, ["来源修改时间"] = order.SourceModifiedAt?.ToString("O")
    };
}
