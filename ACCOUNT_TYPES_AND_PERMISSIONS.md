# 账号类型与业务权限

系统账号类型只有 `Admin` 和 `User`。`Admin` 是全局管理员；启用的 `User` 可以使用登录和个人资料等基础功能，业务权限只来自分配给他的角色。停用是独立的账号状态，两类账号停用后都不得通过账号鉴权。

- `PermissionCatalog` 由代码声明权限码。新增或调整权限点需要发布代码，管理接口只读目录，角色只能引用目录中的值。
- 业务角色、角色权限、用户角色关系分别使用现有 `AspNetRoles`、`AspNetRoleClaims` 和 `AspNetUserRoles`。业务角色不是账号类型，可为同一普通账号分配多个角色。
- 业务入口使用 `RequirePermission`，每次请求依据当前数据库授权判定。无授权默认不允许；撤销角色分配不需要用户重新登录。系统管理接口继续使用 `RequireAdmin`。
- 首批权限点为 `posts.create`、`posts.update`、`posts.delete`；现阶段按操作授权，不包含记录范围或字段权限。新增可委派的模块时，需要明确为对应业务操作接入权限检查。

## 管理接口

只有 `Admin` 可调用以下接口：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/admin/roles/permissions` | 查看内置权限目录 |
| `GET` | `/api/admin/roles` | 查看已有业务角色 |
| `POST` | `/api/admin/roles` | 创建角色，提交 `name`、`permissions` |
| `PUT` | `/api/admin/roles/{roleId}` | 修改角色名称和权限集合 |
| `DELETE` | `/api/admin/roles/{roleId}` | 删除角色及其分配 |
| `GET` | `/api/admin/roles/users/{userId}` | 查看员工分配的角色编号 |
| `PUT` | `/api/admin/roles/users/{userId}/{roleId}` | 给普通账号分配角色 |
| `DELETE` | `/api/admin/roles/users/{userId}/{roleId}` | 撤销分配 |

管理员可以在「管理 → 权限目录」（`/admin/permissions`）查看全部内置权限，按名称、权限码或模块搜索。该页面仅供查看，角色配置仍通过接口完成。

`GET /api/Account/Profile` 会返回当前普通账号已生效的权限，用于决定界面显示哪些操作。前端的显示状态不取代服务端鉴权。旧数据库迁移不在本次范围，新数据库由现有初始化流程建立。
