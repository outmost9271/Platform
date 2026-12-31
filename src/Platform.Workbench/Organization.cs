using Microsoft.AspNetCore.Identity;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Admin.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Security;

internal static partial class Workbench
{
    private static async Task<UserInfo[]> AddOrganization(AppDbContext db, UserManager<UserInfo> users,
        UserInfo admin, Random random)
    {
        Department DepartmentOf(string name, int order)
        {
            var created = At(YearStart, 8, order);
            var department = new Department
            {
                Name = name, SortOrder = order, ParentId = Department.HeadquartersId,
                CreatedAtUtc = created, UpdatedAtUtc = created
            };
            db.Departments.Add(department);
            return department;
        }

        var sales = DepartmentOf("行业客户组", 1);
        var partners = DepartmentOf("渠道交付组", 2);
        admin.PrimaryDepartmentId = sales.Id;
        admin.RegisterTimeUtc = At(YearStart, 8);
        if (string.IsNullOrWhiteSpace(admin.RealName)) admin.RealName = "沈嘉言";
        var people = new List<UserInfo> { admin };
        // Positions in this roster also define the owners, approvers and authors in the business records.
        (string Name, string Login, string Position, Department Team, string Bio)[] roster = [
            ("韩知远", "hanzy", "市场总监", sales, "负责区域经营、重点客户关系与商务审批。"),
            ("温静宜", "wenjy", "销售主管", sales, "负责行业客户组，协调售前资源和投标评审。"),
            ("陆柏舟", "lubz", "客户经理", sales, "跟进制造业客户的园区网络与终端安全需求。"),
            ("蒋晓岚", "jiangxl", "大客户经理", partners, "负责重点客户回访与数据中心建设项目。"),
            ("何屿川", "heyc", "系统工程师", partners, "跟进虚拟化平台、存储扩容和备份恢复需求。"),
            ("周曼青", "zhoumq", "渠道经理", partners, "维护集成商合作，协调厂商授权与联合走访。"),
            ("邵明哲", "shaomz", "技术主管", partners, "负责交付排期、变更评审和重大故障复盘。")
        ];
        foreach (var member in roster)
        {
            var user = new UserCreateModel
            {
                UserName = member.Login, RealName = member.Name, Position = member.Position,
                PrimaryDepartmentId = member.Team.Id, Email = $"{member.Login}@yunheng.invalid",
                Phone = $"0731-06295317 x{random.Next(1000, 10000)}"
            }.ToUserInfo();
            user.Bio = member.Bio;
            user.RegisterTimeUtc = At(YearStart, 8, random.Next(5, 45));
            // No shared or embedded password. An administrator can set one via the usual reset action.
            var result = await users.CreateAsync(user);
            if (!result.Succeeded) throw new InvalidOperationException(string.Join(", ", result.Errors.Select(e => e.Code)));
            people.Add(user);
        }
        sales.LeaderId = people[2].Id;
        partners.LeaderId = people[7].Id;

        var business = new RoleGroup { Id = MarketRolesId, Name = "市场业务", ParentId = RoleGroup.RootId };
        var review = new RoleGroup { Name = "商务审批", ParentId = RoleGroup.RootId };
        db.RoleGroups.AddRange(business, review);
        Guid AssignableRole(RoleGroup group, string name, string permission)
        {
            var role = new IdentityRole<Guid>(name) { Id = Guid.CreateVersion7(), NormalizedName = name.Normalize().ToUpperInvariant() };
            db.Roles.Add(role).Property<Guid?>("GroupId").CurrentValue = group.Id;
            db.RoleClaims.Add(new IdentityRoleClaim<Guid>
            {
                RoleId = role.Id, ClaimType = PermissionCatalog.ClaimType, ClaimValue = permission
            });
            return role.Id;
        }
        foreach (var roleId in new[] {
            AssignableRole(business, "项目销售", PermissionCatalog.ProjectsAccess),
            AssignableRole(business, "销售订单查看", PermissionCatalog.SalesOrdersAccess),
            AssignableRole(business, "绩效管理", PermissionCatalog.PerformanceAccess),
            AssignableRole(business, "渠道协作", PermissionCatalog.ChannelsAccess) })
            foreach (var team in new[] { sales, partners })
                db.DepartmentRoleGrants.Add(new DepartmentRoleGrant { DepartmentId = team.Id, RoleId = roleId });
        var supplierRole = AssignableRole(business, "供应商管理", PermissionCatalog.SuppliersAccess);
        db.DepartmentRoleGrants.Add(new DepartmentRoleGrant { DepartmentId = partners.Id, RoleId = supplierRole });
        var reviewer = AssignableRole(review, "报价审核", PermissionCatalog.ProjectsApprove);
        db.UserRoleGroupGrants.Add(new UserRoleGroupGrant { UserId = people[1].Id, GroupId = review.Id });
        db.UserRoles.Add(new IdentityUserRole<Guid> { UserId = people[2].Id, RoleId = reviewer });
        return people.ToArray();
    }
}
