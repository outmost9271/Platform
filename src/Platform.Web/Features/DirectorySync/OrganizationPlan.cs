using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Organization.Models;

namespace Platform.Web.Features.DirectorySync;

// A department change can grant inherited roles. Only create new disabled accounts in
// their source department; never automatically reparent a group or transfer a user.
internal sealed class OrganizationPlan(AppDbContext db, UserManager<UserInfo> users, SyncHistory history,
    FxOrganization source, SyncRun run, SyncPolicy policy)
{
    private const string Group = "department", Person = "employee";
    private readonly bool _apply = run.Mode == "apply";
    private readonly Dictionary<(string Kind, string Id), SyncEntry> _entries = [];
    private readonly Dictionary<int, Department> _groups = [];
    private readonly Dictionary<string, UserInfo> _staff = [];
    private Dictionary<(string Kind, string Id), SyncLink> _links = [];
    private sealed record Baseline(string Name, Guid Parent, string? Position);

    internal async Task<List<SyncEntry>> BuildAsync(CancellationToken ct)
    {
        if (source.Departments.Count == 0 || source.Departments[0].Id != policy.OrganizationRootId ||
            source.Departments.Count(d => d.ParentId == null) != 1 || source.Departments[0].ParentId != null)
            throw new SyncGuardException("源组织范围与配置不一致");
        _links = (await db.Set<SyncLink>().Where(l => l.Tenant == source.Tenant && (l.Kind == Group || l.Kind == Person))
            .ToListAsync(ct)).ToDictionary(x => (x.Kind, x.SourceId));
        if (_links.Count > 0 && !_links.ContainsKey((Group, Key(source.Departments[0].Id))))
            throw new SyncGuardException("不能自动切换已绑定的组织根部门");
        var groups = await db.Departments.ToDictionaryAsync(d => d.Id, ct);
        if (!groups.ContainsKey(Department.HeadquartersId)) throw new SyncGuardException("未找到本地总部");
        foreach (var dept in source.Departments) PlanGroup(dept, groups);
        var staff = await db.Users.ToDictionaryAsync(u => u.Id, ct);
        var ambiguous = source.Employees.Where(u => !u.Stopped).GroupBy(u => u.Name, StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var employee in source.Employees)
        {
            ct.ThrowIfCancellationRequested();
            await PlanEmployeeAsync(employee, staff, ambiguous.Contains(employee.Name));
        }
        // Set verified initial leaders only after users exist, avoiding a circular FK on insert.
        if (_apply) await db.SaveChangesAsync(ct);
        foreach (var (id, group) in _groups) PlanLeader(id, group);
        foreach (var (key, link) in _links)
        {
            if (_entries.ContainsKey(key)) continue;
            _entries[key] = new SyncEntry
            {
                RunId = run.Id, Kind = link.Kind, SourceId = link.SourceId, TargetId = link.TargetId,
                Name = link.Name, Action = "missing", Issue = true,
                Reason = "本批未返回原组织记录，请核对离职、调岗及可见范围；未删除、未改变登录状态。"
            };
        }
        return [.. _entries.Values];
    }

    private void PlanGroup(FxDepartment original, Dictionary<Guid, Department> groups)
    {
        var dept = original with { Name = policy.LocalName(original) };
        var (entry, link) = Track(Group, Key(dept.Id), dept.Name, original);
        if (dept.Name != original.Name) entry.Reason = $"源部门：{original.Name}；本地按配置去除前缀。";
        if (!ValidText(dept.Name, Limits.MaxDepartmentNameLength)) { Conflict(entry, "部门名称缺失或超长"); return; }
        var parent = dept.ParentId.HasValue ? _groups.GetValueOrDefault(dept.ParentId.Value) : groups[Department.HeadquartersId];
        if (parent == null) { Conflict(entry, "上级部门未成功映射"); return; }
        if (groups.Values.Any(d => d.Id != link?.TargetId && d.ParentId == parent.Id &&
                string.Equals(d.Name, dept.Name, StringComparison.OrdinalIgnoreCase)))
        {
            Conflict(entry, "上级部门下已有同名用户组，不按名称自动绑定");
            return;
        }
        Department group;
        if (link == null)
        {
            group = new Department { Name = dept.Name, ParentId = parent.Id, SortOrder = dept.Order };
            groups.Add(group.Id, group);
            if (_apply) db.Add(group);
            Record(entry, null, group.Id, new(dept.Name, parent.Id, null),
                [new("部门名称", null, dept.Name), new("上级部门", null, parent.Name)]);
        }
        else
        {
            if (!groups.TryGetValue(link.TargetId, out var existing) || existing.Id == Department.HeadquartersId)
            { Conflict(entry, "原部门已删除或目标受保护，不自动重建"); return; }
            group = existing;
            var prior = history.Read<Baseline>(link.Baseline);
            if (prior.Parent != parent.Id || group.ParentId != parent.Id)
            { Conflict(entry, "部门隶属变化，需核对继承权限后人工调整", [new("上级部门", group.ParentId?.ToString(), parent.Name)]); return; }
            if (!DirectoryPlan.CanWrite(prior.Name, group.Name, dept.Name))
            { Conflict(entry, "保留本地部门名称", [new("部门名称", group.Name, dept.Name)]); return; }
            if (group.Name != dept.Name)
            {
                Record(entry, link, group.Id, new(dept.Name, parent.Id, null), [new("部门名称", group.Name, dept.Name)]);
                if (_apply) { group.Name = dept.Name; group.UpdatedAtUtc = DateTimeOffset.UtcNow; }
            }
        }
        _groups.Add(dept.Id, group);
    }

    private async Task PlanEmployeeAsync(FxEmployee emp, Dictionary<Guid, UserInfo> staff, bool duplicate)
    {
        var (e, link) = Track(Person, emp.Id, emp.Stopped ? "停用成员" : emp.Name, emp);
        if (emp.Stopped)
        {
            e.Action = "skipped";
            e.Issue = link != null;
            e.Reason = link == null ? "源账号已停用，不建档" : "源账号已停用，请复核本地账号；不自动变更登录状态";
            return;
        }
        if (!_groups.TryGetValue(emp.DepartmentId, out var dept)) { Conflict(e, "主属部门不在本批可用范围"); return; }
        if (!ValidText(emp.Name, Limits.MaxUserDataLength) || emp.Position.Length > Limits.MaxPositionLength || emp.Position.Contains('\0'))
        { Conflict(e, "员工姓名或职位无效，未截断"); return; }
        var state = new Baseline(emp.Name, dept.Id, emp.Position);
        UserInfo user;
        if (link == null)
        {
            user = Draft(source.Tenant, emp, dept.Id);
            if (duplicate || staff.Values.Any(u => u.RealName.Equals(emp.Name, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(u.UserName, user.UserName, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(u.Email, user.Email, StringComparison.OrdinalIgnoreCase)))
            { Conflict(e, "同名员工或账号标识冲突，不接管已有账号"); return; }
            if (_apply)
            {
                var result = await users.CreateAsync(user); // no password, no invitation, no grants
                if (!result.Succeeded) throw new SyncGuardException("普通账号创建失败：" + string.Join(',', result.Errors.Select(x => x.Code)));
            }
            staff.Add(user.Id, user);
            Record(e, null, user.Id, state, [new("姓名", null, emp.Name), new("职位", null, emp.Position),
                new("主属部门", null, dept.Name), new("账号", null, user.UserName), new("登录状态", null, "停用，未设置密码")]);
        }
        else
        {
            if (!staff.TryGetValue(link.TargetId, out var existing) || existing.Role != Role.User || existing.IsBuiltInAdministrator)
            { Conflict(e, "原员工已删除或账号受保护，不自动重建、修改"); return; }
            user = existing;
            var prior = history.Read<Baseline>(link.Baseline);
            if (user.PrimaryDepartmentId != dept.Id || prior.Parent != dept.Id)
            { Conflict(e, "员工调岗需人工核对继承权限", [new("主属部门", user.PrimaryDepartmentId?.ToString(), dept.Name)]); return; }
            var changes = new List<FieldChange>();
            if (user.RealName != emp.Name) changes.Add(new("姓名", user.RealName, emp.Name));
            if (user.Position != emp.Position) changes.Add(new("职位", user.Position, emp.Position));
            if (!DirectoryPlan.CanWrite(prior.Name, user.RealName, emp.Name) ||
                !DirectoryPlan.CanWrite(prior.Position, user.Position, emp.Position) ||
                user.Position.Length > 0 && emp.Position.Length == 0)
            { Conflict(e, "姓名或职位已手工修改，或源职位清空，保留本地资料", changes); return; }
            if (changes.Count != 0)
            {
                Record(e, link, user.Id, state, changes);
                if (_apply)
                {
                    user.RealName = emp.Name;
                    user.Position = emp.Position;
                    user.ConcurrencyStamp = Guid.NewGuid().ToString();
                }
            }
        }
        _staff.Add(emp.Id, user);
    }

    private void PlanLeader(int id, Department dept)
    {
        if (!policy.InitialLeaders.TryGetValue(id, out var sourceId) || dept.LeaderId.HasValue) return;
        var e = _entries[(Group, Key(id))];
        if (sourceId == null || !_staff.TryGetValue(sourceId, out var leader) || leader.PrimaryDepartmentId != dept.Id)
        {
            e.Issue = true;
            e.Reason += "负责人不在该部门已核实的在职名单内，未跨范围创建或指派";
            return;
        }
        if (e.Action != "created") return; // Leader changes after initial creation belong to local admins.
        var changes = history.Read<List<FieldChange>>(e.Changes!);
        changes.Add(new("部门负责人", null, leader.RealName));
        e.Changes = history.Protect(changes);
        if (_apply) dept.LeaderId = leader.Id;
    }

    private (SyncEntry, SyncLink?) Track<T>(string kind, string id, string name, T row)
    {
        var key = (kind, id);
        var link = _links.GetValueOrDefault(key);
        var e = new SyncEntry
        {
            RunId = run.Id, Kind = kind, SourceId = id, Name = name, TargetId = link?.TargetId,
            SourceDigest = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(row)))
        };
        _entries.Add(key, e);
        return (e, link);
    }

    private void Record(SyncEntry e, SyncLink? link, Guid target, Baseline baseline, List<FieldChange> changes)
    {
        e.Action = link == null ? "created" : "updated";
        e.Changes = history.Protect(changes);
        if (!_apply) return;
        e.TargetId = target;
        if (link == null)
        {
            link = new SyncLink { Tenant = source.Tenant, Kind = e.Kind, Name = e.Name, SourceId = e.SourceId,
                TargetId = target, Baseline = "" };
            db.Add(link);
        }
        link.Baseline = history.Protect(baseline);
        link.AppliedRunId = run.Id;
        link.Name = e.Name;
    }

    private void Conflict(SyncEntry e, string reason, List<FieldChange>? changes = null)
    {
        e.Action = "conflict";
        e.Issue = true;
        e.Reason = reason;
        if (changes != null) e.Changes = history.Protect(changes);
    }

    private static bool ValidText(string value, int max) => !string.IsNullOrWhiteSpace(value) && value.Length <= max && !value.Contains('\0');
    private static string Key(int id) => id.ToString(CultureInfo.InvariantCulture);
    internal static UserInfo Draft(string tenant, FxEmployee employee, Guid departmentId)
    {
        if (employee.Stopped) throw new SyncGuardException("不能为停用成员建档");
        var stableId = SHA256.HashData(Encoding.UTF8.GetBytes($"{tenant}:{employee.Id}"));
        var login = "fx_" + Convert.ToHexStringLower(stableId)[..12];
        return new UserInfo
        {
            UserName = login, Email = login + "@staff.invalid", RealName = employee.Name, Position = employee.Position,
            Role = Role.User, PrimaryDepartmentId = departmentId, EmailConfirmed = false, IsDisabled = true,
            RegisterTimeUtc = DateTimeOffset.UtcNow
        };
    }
}
