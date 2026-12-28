using System.Text.Json;
using System.Text.Json.Nodes;

namespace Platform.Web.Features.DirectorySync;

internal sealed record FxOrganization(string Tenant, List<FxDepartment> Departments, List<FxEmployee> Employees)
{
    public override string ToString() => nameof(FxOrganization);
}

internal sealed record FxDepartment(int Id, string Name, int? ParentId, int Order)
{
    public override string ToString() => nameof(FxDepartment);
}

internal sealed record FxEmployee(string Id, string Name, int DepartmentId, string Position, bool Stopped)
{
    public override string ToString() => nameof(FxEmployee);
}

internal sealed partial class FxReader
{
    private const int CompanyId = 999999;
    private const string DepartmentListPath = "/cgi/department/list";
    private const string UserListPath = "/cgi/user/list";

    internal async Task<FxOrganization> ReadOrganizationAsync(int rootId, CancellationToken cancellationToken)
    {
        var query = UserListQuery(rootId);
        await _readLock.WaitAsync(cancellationToken);
        try
        {
            var session = await AuthorizeAsync(cancellationToken);
            List<FxDepartment> departments;
            using (var response = await PostAsync("部门", DepartmentListPath, new JsonObject(), cancellationToken))
                departments = ParseDepartments(response.RootElement, rootId);

            using var users = await PostAsync("员工", UserListPath, query, cancellationToken);
            var employees = ParseEmployees(users.RootElement, departments);
            cancellationToken.ThrowIfCancellationRequested();
            return new FxOrganization(session.Tenant, departments, employees);
        }
        finally
        {
            _readLock.Release();
        }
    }

    internal static JsonObject UserListQuery(int rootId)
    {
        if (rootId is <= 0 or CompanyId)
            throw new ArgumentOutOfRangeException(nameof(rootId));
        return new JsonObject
        {
            ["departmentId"] = rootId,
            ["fetchChild"] = true,
            ["showDepartmentIdsDetail"] = true
        };
    }

    internal static List<FxDepartment> ParseDepartments(JsonElement response, int rootId)
    {
        var rows = Property(response, "departments");
        if (rows.ValueKind != JsonValueKind.Array)
            throw new InvalidOperationException("纷享销客部门列表无效。");

        // Index only numeric links. A stopped department cuts off all its descendants.
        var parents = new Dictionary<int, int?>();
        foreach (var row in rows.EnumerateArray())
        {
            var id = Integer(row, "id");
            var parentId = Integer(row, "parentId");
            if (id is not > 0 || parentId == null || Integer(row, "order") == null)
                throw new InvalidOperationException("纷享销客部门格式无效。");
            if (!parents.TryAdd(id.Value, Stopped(row) || id == CompanyId ? null : parentId))
                throw new InvalidOperationException("纷享销客部门编号重复。");
        }
        if (!parents.TryGetValue(rootId, out var parent) || parent == null)
            throw new InvalidOperationException("纷享销客指定部门不存在或已停用。");

        var children = parents.ToLookup(pair => pair.Value, pair => pair.Key);
        var depth = new Dictionary<int, int> { [rootId] = 0 };
        var pending = new Queue<int>();
        pending.Enqueue(rootId);
        while (pending.TryDequeue(out var current))
        {
            foreach (var child in children[current])
            {
                if (!depth.TryAdd(child, depth[current] + 1))
                    throw new InvalidOperationException("纷享销客部门层级存在循环。");
                pending.Enqueue(child);
            }
        }

        var departments = new List<FxDepartment>(depth.Count);
        foreach (var row in rows.EnumerateArray())
        {
            var id = row.GetProperty("id").GetInt32();
            if (!depth.ContainsKey(id))
                continue;
            var name = Text(row, "name")?.Trim() ?? throw new InvalidOperationException("纷享销客部门名称无效。");
            departments.Add(new FxDepartment(id, name, id == rootId ? null : parents[id],
                row.GetProperty("order").GetInt32()));
        }
        return departments.OrderBy(d => depth[d.Id]).ThenBy(d => d.Order).ThenBy(d => d.Id).ToList();
    }

    internal static List<FxEmployee> ParseEmployees(JsonElement response, List<FxDepartment> departments)
    {
        var rows = Property(response, "userList");
        if (rows.ValueKind != JsonValueKind.Array)
            throw new InvalidOperationException("纷享销客员工列表无效。");

        var scope = departments.Select(d => d.Id).ToHashSet();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var employees = new List<FxEmployee>();
        foreach (var row in rows.EnumerateArray())
        {
            var departmentId = Integer(row, "mainDepartmentId");
            var id = RequireOpenId(Text(row, "openUserId"), "FSUID_");
            if (departmentId is not > 0 || !ids.Add(id))
                throw new InvalidOperationException("纷享销客员工主属部门无效或员工编号重复。");
            var stopped = Stopped(row);
            if (!scope.Contains(departmentId.Value))
                continue;

            var name = EmployeeText(row, "nickName") ?? EmployeeText(row, "name")
                ?? throw new InvalidOperationException("纷享销客员工姓名无效。");
            var position = EmployeeText(row, "position") ?? "";
            employees.Add(new FxEmployee(id, name, departmentId.Value, position, stopped));
        }
        if (employees.Count == 0)
            throw new InvalidOperationException("纷享销客指定部门范围内没有员工。");
        return employees;
    }

    private static string RequireOpenId(string? id, string prefix) =>
        id != null && id.StartsWith(prefix, StringComparison.Ordinal) && id.Length > prefix.Length && ValidHeader(id)
            ? id : throw new InvalidOperationException("纷享销客通讯录身份标识无效。");

    private static bool Stopped(JsonElement row) => Property(row, "isStop").ValueKind switch
    {
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        _ => throw new InvalidOperationException("纷享销客通讯录停用状态无效。")
    };

    private static string? EmployeeText(JsonElement row, string field) => Property(row, field).ValueKind switch
    {
        JsonValueKind.Null or JsonValueKind.Undefined => null,
        JsonValueKind.String => Text(row, field)?.Trim(),
        _ => throw new InvalidOperationException("纷享销客员工文本格式无效。")
    };
}
