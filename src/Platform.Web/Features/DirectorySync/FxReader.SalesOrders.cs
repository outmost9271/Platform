using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Platform.Web.Features.DirectorySync;

// The authorized unit is the department, not a fixed list of project owners. A new enterprise,
// operator, application or department must never inherit another scope's approval or schedule.
internal sealed record SalesOrderScope(int DepartmentId, string Tenant, string Key)
{
    internal static SalesOrderScope? Load(JsonElement root)
    {
        if (!root.TryGetProperty("salesOrderDepartmentId", out var value) || value.ValueKind != JsonValueKind.Number ||
            !value.TryGetInt32(out var id) || id is <= 0 or 999999 ||
            !root.TryGetProperty("ea", out var ea) || ea.ValueKind != JsonValueKind.String ||
            !root.TryGetProperty("employeeId", out var user) || user.ValueKind != JsonValueKind.String ||
            !root.TryGetProperty("appId", out var app) || app.ValueKind != JsonValueKind.String) return null;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { id, ea, user, app });
        return new SalesOrderScope(id, ea.GetString()!, Convert.ToHexStringLower(SHA256.HashData(bytes)));
    }
}

internal sealed record SalesOrderSnapshot(string Tenant, Dictionary<string, string> Owners, List<JsonElement> Rows,
    Dictionary<string, string> Columns, Dictionary<string, Dictionary<string, string>> Options);

internal sealed partial class FxReader
{
    private const string SalesOrders = "SalesOrderObj";
    internal const string SalesDepartment = "云信安销售部";

    internal async Task<SalesOrderSnapshot> ReadSalesOrdersAsync(int departmentId, CancellationToken ct)
    {
        await _readLock.WaitAsync(ct);
        try
        {
            var session = await AuthorizeAsync(ct);
            return await ReadSalesOrdersAsync(session.Tenant, departmentId, PostAsync, ct);
        }
        finally { _readLock.Release(); }
    }

    internal static async Task<SalesOrderSnapshot> ReadSalesOrdersAsync(string tenant, int departmentId, CrmPost post,
        CancellationToken ct)
    {
        var owners = await SalesDepartmentMembers(departmentId, post, ct);
        using var describe = await post(SalesOrders, "/cgi/crm/v2/object/describe",
            new { data = new { apiName = SalesOrders }, includeDetail = false }, ct);
        var fields = Property(Property(Property(describe.RootElement, "data"), "describe"), "fields");
        var columns = OrderColumns(fields);
        var projection = new[] { "_id", "owner", "owner_department", "name", "life_status", "last_modified_time" }
            .Concat(columns.Values).Distinct(StringComparer.Ordinal).ToArray();
        var options = ReadOptions(SalesOrders, projection, fields);
        var orders = new List<JsonElement>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var batch in owners.Keys.Order(StringComparer.Ordinal).Chunk(PageSize))
        {
            var rows = await QueryAsync(post, SalesOrders, projection, ct, batch);
            foreach (var row in rows)
            {
                var department = Property(row, "owner_department");
                if (department.ValueKind == JsonValueKind.Array && department.GetArrayLength() == 1) department = department[0];
                if (Scalar(department) != departmentId.ToString(System.Globalization.CultureInfo.InvariantCulture))
                    throw new SyncGuardException("订单的负责人主属部门与授权范围不一致。");
                if (!seen.Add(Text(row, "_id")!)) throw new SyncGuardException("订单负责人批次间出现重复来源编号。");
                orders.Add(row);
            }
        }
        // A reassignment during a long scan must not publish an old department snapshot.
        var current = await SalesDepartmentMembers(departmentId, post, ct);
        if (current.Count != owners.Count || owners.Any(p => current.GetValueOrDefault(p.Key) != p.Value))
            throw new SyncGuardException("读取期间销售部成员发生变化，请重新核对。");
        return new SalesOrderSnapshot(tenant, owners, orders, columns, options);
    }

    private static async Task<Dictionary<string, string>> SalesDepartmentMembers(int id, CrmPost post, CancellationToken ct)
    {
        var query = UserListQuery(id);
        query["fetchChild"] = false;
        query["convertUserId"] = true;
        using var departments = await post("部门", DepartmentListPath, new JsonObject(), ct);
        var root = ParseDepartments(departments.RootElement, id)[0];
        if (root.Id != id || root.Name is not (SalesDepartment or "云信安-销售部"))
            throw new SyncGuardException("销售订单的来源部门编号与云信安销售部不符。");
        using var members = await post("员工", UserListPath, query, ct);
        // Orders are historical: do not drop stopped owners whose primary department is still the authorized one.
        // Never infer employee numbers from project owners, nicknames or the suffix of an open ID.
        return ParseEmployees(members.RootElement, [root]).ToDictionary(x => x.Id,
            x => x.Stopped ? $"{x.Name}(已停用)" : x.Name, StringComparer.Ordinal);
    }

    internal static string OrderOwner(JsonElement row)
    {
        var value = Property(row, "owner");
        if (value.ValueKind == JsonValueKind.Array && value.GetArrayLength() == 1) value = value[0];
        if (value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.GetString()))
            throw new SyncGuardException("销售订单负责人缺失、无效或不唯一。");
        return value.GetString()!;
    }

    // Only approved order fields may enter the projection. Tenant-specific fields need an unambiguous exact label.
    private static Dictionary<string, string> OrderColumns(JsonElement fields)
    {
        if (fields.ValueKind != JsonValueKind.Object) throw new SyncGuardException("销售订单对象描述无效。");
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        var enabled = fields.EnumerateObject().Where(f => f.Value.ValueKind == JsonValueKind.Object &&
            (Property(f.Value, "is_active").ValueKind == JsonValueKind.Undefined ||
             Scalar(Property(f.Value, "is_active")) is "true" or "1")).ToArray();
        Bind("number", ["name"], ["销售订单编号"]);
        // This enterprise labels its custom amount as 订单金额 and the package amount as 订单金额（勿删）.
        Bind("amount", ["field_s6ne4__c", "order_amount", "total_amount", "amount"], ["订单金额", "销售订单金额", "订单总金额"]);
        Bind("currency", ["currency_unit", "currency"], ["币种", "交易币种"]);
        Bind("date", ["order_time", "order_date"], ["订单日期", "下单时间", "下单日期"]);
        Bind("status", ["order_status", "sales_order_status"], ["订单状态", "销售订单状态"]);
        Bind("customer", ["account_id"], ["客户名称", "客户"]);
        Bind("projectName", ["project_name__c"], ["项目名称"]);
        Bind("project", ["new_opportunity_id"], ["关联商机", "关联项目"]);
        Bind("remark", ["remark"], ["订单备注", "备注"]);
        return result;

        void Bind(string key, string[] standard, string[] labels)
        {
            var exact = standard.FirstOrDefault(name => enabled.Any(p => p.Name == name));
            var matches = enabled.Where(p => labels.Contains(Text(p.Value, "label"))).ToArray();
            if (exact != null) result.Add(key, exact);
            else if (matches.Length == 1) result.Add(key, matches[0].Name);
            else if (matches.Length > 1) throw new SyncGuardException($"销售订单字段 {key} 有多个候选，需核实对象描述。");
        }
    }
}
