# 账号类型与业务权限

[模块地图](../architecture.md) · [组织工作台布局](../design/patterns.md)

系统账号类型只有 `Admin` 和 `User`。`Admin` 是全局管理员；启用的 `User` 可以使用登录和个人资料等基础功能，业务权限只来自分配给他的角色。停用是独立的账号状态，两类账号停用后都不得通过账号鉴权。

- `PermissionCatalog` 由代码声明权限码。新增或调整权限点需要发布代码，管理接口只读目录，角色只能引用目录中的值。
- 业务角色、角色权限、用户角色关系分别使用 `AspNetRoles`、`AspNetRoleClaims` 和 `AspNetUserRoles`。总部和各用户组可通过 `DepartmentRoleGrants` 分配业务角色。普通用户的生效角色取个人直接授权、用户组授权和角色组授权的并集。用户组授权来自主属用户组及其各级上级用户组；未分配用户组时，个人和角色组授权仍生效。调岗、组织架构调整和授权撤销均在下一次服务端鉴权时生效。
- 角色架构有一个固定顶层和多级角色组；角色可属于一个组，也可为「未分配」。普通用户可直接关联多个角色组，取得每个组及其所有下级组中的角色，不反向取得上级组的角色。移动角色或角色组后，下一次服务端鉴权按新架构计算。顶层授权覆盖所有已分组角色，不包含未分配角色，也不会使用户成为 `Admin`。未分配角色仍可直接授予用户或用户组。
- 已接入权限码的业务入口使用 `RequirePermission`，每次请求依据当前数据库授权判定；未授权时不允许，撤销角色分配不需要重新登录。系统管理接口使用 `RequireAdmin`。客户基础资料、产品线、工单和[日报](daily-reports.md)接口使用 `RequireUser`。所有登录用户可查看已提交日报，私人草稿与写入仅限本人。客户档案中的项目、渠道另校验对应的业务权限。仅要求登录不等于已实现角色细粒度授权。
- [渠道管理](channels.md)使用 `channels.access`，统一控制「往来单位」中的渠道标签、列表读取、新增、编辑、删除、[渠道联系人维护](channels.md#渠道联系人)，以及[客户关联渠道](customers.md#关联渠道)和[客户跟进](customers.md#独立客户跟进)中商机来源渠道及其联系人的候选、回显和保存。无此权限时，仍可用本客户联系人登记商机来源。渠道权限与项目权限相互独立。
- [供应商管理](suppliers.md)使用 `suppliers.access`，统一控制「往来单位」中的供应商标签、供应商档案和联系人读写。渠道与供应商分别授权，拥有其中一个权限不会授予另一个。
- 项目模块使用 `projects.access`（项目页面与接口访问、本人项目维护、[个人计划管理](marketing-plans.md)及[计划看板](marketing-plans.md#计划看板与查看范围)）和 `projects.approve`（当前指定报价审批人处理）；记录范围和审批设置限制见[项目管理](projects.md)。项目和计划中渠道的选择和查看，以及[项目跟进](projects.md#跟进记录)中渠道联系人的选择和查看，另需 `channels.access`。无此权限仍可[不选渠道建档](projects.md#建档联系人和阶段数据)，也可只选项目已关联的客户联系人跟进。
- 已下线的权限码不再展示或参与授权。新增可委派的模块时，需要明确为对应业务操作接入权限检查。

## 会话与权限就绪

- 登录后优先返回指定目标，没有目标时进入汇报；主动退出后进入登录页。会话和业务响应只在内存中缓存。邮箱验证、找回密码和修改邮箱链接的 `token`、`email` 使用标准查询参数编码，客户端直接解析查询字符串。
- 登录接口成功后再复核本次身份；复核失败只重试资料读取，不能拿旧缓存宣布成功。退出、改密退出、确认失效、换号都必须隔离上次会话的资料与迟到响应。工单无正文操作引用仍按[工单恢复规则](service-tickets.md#并发恢复和草稿)区分主动退出和会话过期。
- 单个业务接口拒绝不等于整站退出。身份未知或暂时失败不能开放需授权的写入；后台受限查询及日志连接只在管理员身份确认后启动。权限已撤销不得沿用先前操作入口。用户总数未知不显示零，切组或换页不允许按新范围操作旧用户。
- 用户资料和组织表单的临时提交锁、即时授权和永久权限禁用是不同状态。保存或即时授权进行中不重复提交、不关闭当前会话；新打开的编辑会话不承接旧请求的关闭操作。密码关闭时立即清除，不保留退场快照。

## 管理接口

只有 `Admin` 可调用以下接口：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/admin/roles/permissions` | 查看内置权限目录 |
| `GET` | `/api/admin/roles` | 查看已有业务角色 |
| `POST` | `/api/admin/roles` | 创建角色，提交 `name`、`permissions` 和可选 `groupId`，无组时为未分配 |
| `PUT` | `/api/admin/roles/{roleId}` | 替换角色名称、权限集合和所属组，省略 `groupId` 或传 `null` 均为未分配 |
| `DELETE` | `/api/admin/roles/{roleId}` | 删除角色及其分配 |
| `GET` | `/api/admin/roles/users/{userId}` | 查看用户分配的角色编号 |
| `PUT` | `/api/admin/roles/users/{userId}/{roleId}` | 给普通账号分配角色 |
| `DELETE` | `/api/admin/roles/users/{userId}/{roleId}` | 撤销直接分配 |
| `GET` | `/api/admin/roles/users/{userId}/assignment` | 查看用户的直接及继承角色 |
| `GET` | `/api/admin/roles/departments/{departmentId}/assignment` | 查看用户组的直接及继承角色 |
| `PUT` | `/api/admin/roles/departments/{departmentId}/{roleId}` | 给总部或用户组直接分配角色 |
| `DELETE` | `/api/admin/roles/departments/{departmentId}/{roleId}` | 撤销用户组的直接分配 |
| `GET / POST` | `/api/admin/role-groups` | 查看角色组树或新建角色组 |
| `PUT / DELETE` | `/api/admin/role-groups/{groupId}` | 编辑、移动或删除角色组 |
| `PUT / DELETE` | `/api/admin/role-groups/users/{userId}/{groupId}` | 为用户分配或撤销角色组 |

管理员可以在「管理 → 用户与组织 → 权限目录」（`/admin/permissions`）查看全部内置权限，按名称、权限码或模块搜索。该页面仅供查看。在「管理 → 用户与组织 → 角色管理」（`/admin/roles`）可以创建、编辑和删除业务角色，并从内置目录选择权限。「全部角色」与「未分配」是列表筛选，不是角色组；新建、编辑角色时可用「未分配」清空所属组。在「用户管理」中打开普通用户、总部或用户组的编辑对话框，即可在「业务角色」区分配或撤销多个角色。界面标注继承角色，开关只控制直接分配并独立保存，不受同一表单的保存或取消影响；同一角色仍有其他来源时，撤销某一处不会移除其生效权限。

`GET /api/Account/Profile` 会返回当前普通账号已生效的权限，用于决定界面显示哪些操作。前端的显示状态不取代服务端鉴权。公司总部和角色总组随数据库创建，重启不改写名称、隶属关系或授权。

## 零信任身份绑定（联调）

开启 [绑定管理](../branch-environments.md#零信任隔离联调) 后，管理员在「用户管理 → 普通用户详情 → 零信任账号」按**用户目录全称和登录名**管理关联。两项去掉首尾空白，区分大小写，各 1 至 128 个字符，禁止控制字符；不能用昵称、占位邮箱或人员姓名自动认领。允许同一平台用户关联多个外部身份，也允许一个外部身份关联多个平台用户。禁止完全相同的三元组重复；不同目录的同名账号不是同一个人。`GET /api/Account/Profile` 的 `canManageATrustBindings` 只控制入口，管理接口必须重新鉴权。

- `GET/POST /api/admin/users/{userId}/atrust-bindings` 读取或新增；`PUT .../{bindingId}` 切换启停，`DELETE .../{bindingId}?revision=...` 解除。写请求需要管理员身份及防伪令牌，按用户编号和绑定编号双重核对；修改、删除还校验绑定版本。重复或版本过期返回 409，刷新后再操作。绑定变更独立保存，不随编辑账号取消而回滚。
- 允许预先绑定停用的普通用户，但不激活、不授权、不修改密码；禁止把管理员当作目标。每个绑定独立启停，解绑不影响其他人的关联。禁用后再启用也会轮换版本，旧联调会话不可恢复。删除本地用户级联删除其绑定。员工离职、改名或目录迁移时，须先复核并撤销旧关系，避免登录名复用。
- 隔离联调程序要求扫码身份、具名测试名单、[应用直接授权](../branch-environments.md#直接授权复核不依赖日志)和平台绑定同时有效。外部身份相同但授权版本已变时必须重新登录，不允许复用旧授权打开的选择页或会话。只展示当前外部身份下仍启用、邮箱已确认、未锁定的普通账号，0 个拒绝、1 个自动选择、多个逐次明确选择，不合并权限。联调日志按外部身份、平台用户及绑定编号区分操作人。联调通过不等于已获得平台业务会话；现有账号密码、通行密钥和业务权限逻辑均未切换。

## 组织工作台

启用[组织架构同步](directory-sync.md#组织架构可选)时，新导入员工是无密码、停用的普通账号。部门负责人是业务关系，不会授予管理权限；启用前核对主属用户组及上级授权。

- 用户列表、重置密码和删除确认使用同一身份：姓名与用户名不同时显示「姓名（用户名）」，无姓名或两者相同时只显示一次用户名。操作仍以用户编号为准。当前账号和内置管理员的停用、删除限制不变。有市场计划的用户保留账号和[本人复盘记录](marketing-plans.md#计划完成)，删除返回冲突，改用停用；管理员不能代为保存复盘。
- 新建用户组或角色组时，默认上级是当前选中的实体组；在「全部」或「未分配」下则预选各自的根组。可在表单中另选上级。编辑沿用原上级，根组不可移动，组的自身和下级均不可作为其上级。此规则不改变新建用户或角色的归属，也不授予任何权限。
- 角色树的数字只统计直接归属该组的角色，不随角色名称搜索变化。右侧选中实体组时包括该组和全部下级；「全部角色」包括未分配角色，「未分配」只显示无所属组的角色。右侧匹配数按当前范围和角色名称搜索共同计算；树内搜索只筛选树节点。

## 实现与验证入口

- [组织工作台浏览器回归](../../src/Platform.Web/ClientApp/tests/e2e/admin-organization.spec.ts)。
- [业务角色控制器](../../src/Platform.Web/Features/Organization/BusinessRoleController.cs)、[角色组控制器](../../src/Platform.Web/Features/Organization/RoleGroupController.cs)、[组织控制器](../../src/Platform.Web/Features/Organization/DepartmentController.cs)、[鉴权中间件目录](../../src/Platform.Web/Security)。
- [BusinessRoleTests](../../src/Platform.IntegrationTests/Tests/Api/BusinessRoleTests.cs)、[RoleGroupTests](../../src/Platform.IntegrationTests/Tests/Api/RoleGroupTests.cs)、[OrganizationTests](../../src/Platform.IntegrationTests/Tests/Api/OrganizationTests.cs)。
