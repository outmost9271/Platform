# 架构与模块地图

[开发指南](development.md) · [文档维护](documentation.md) · [设计入口](../frontend-design-style.md)

## 技术结构

- [Platform.Web](../src/Platform.Web)：.NET 11 / ASP.NET Core、EF Core、PostgreSQL，主命名空间 `Platform.Web`；内含 React 19 / TypeScript / Vite / Mantine 前端。
- [Platform.AppHost](../src/Platform.AppHost)：Aspire 编排开发依赖，包括 PostgreSQL、Redis、RustFS。
- [Platform.Workbench](../src/Platform.Workbench)：仅在[工作台导入](branch-environments.md#一键导入工作台业务数据)时单独构建的控制台工具，复用 Web 的实体、业务规则和数据库上下文；不作为应用启动步骤或正式发布依赖。
- [Platform.UnitTests](../src/Platform.UnitTests)：后端单元测试；[Platform.IntegrationTests](../src/Platform.IntegrationTests)：Testcontainers 集成测试。
- [ClientApp/src](../src/Platform.Web/ClientApp/src)：[文件路由](../src/Platform.Web/ClientApp/src/pages/)、[应用装配](../src/Platform.Web/ClientApp/src/app/)、[业务模块](../src/Platform.Web/ClientApp/src/features/)、[共享层](../src/Platform.Web/ClientApp/src/shared/)、`locales` 语言资源、`types` 环境声明和 `design-system` 展示入口。
- [ClientApp/tests/e2e](../src/Platform.Web/ClientApp/tests/e2e)：Playwright；[独立测试编排](../tests/e2e/compose.yml)。

## 目录与依赖约定

保持一个 Web 工程和一个客户端。按业务组织代码，不按目录数拆工程。模块名称与位置见下表。

- 前端 `pages/` 保留文件路由与页面组合，`app/` 负责应用装配、导航和会话。`features/<业务>/` 收纳该业务的视图、请求和规则；小模块可平铺，较大模块按需要增设 `components/`、`api/`、`hooks/`、`model/`。专属样式及单元测试随实现存放。
- 外部通过 `@Features/<业务>` 的 `index.ts` 访问模块。会话清理、路由辅助等需要独立加载的能力可用 `public/` 子入口；不把内部文件全部重新导出。模块不得导入 `pages/`。跨模块先核对业务语义，不将专有算法提升为通用方法。
- `shared/` 仅放不依赖具体业务、应用装配或页面的代码。`shared/ui/` 不调用业务接口。`pnpm check:ui` 按解析后的路径检查依赖方向和模块公开入口，包括动态导入、重导出及样式组合。共享的工作区组合与纯控件分别放在 `shared/layout/` 和 `shared/ui/`，依赖会话、品牌配置或导航的布局放在 `app/layout/`。
- 手写代码使用 `@App/*`、`@Features/*`、`@Shared/*`；`@Utils/I18n` 为生成客户端和模板保留精确映射。`hooks/useConfig.ts` 和 `components/Copyright.tsx` 按[受限组件清单](../PROPRIETARY_COMPONENTS.md)原样保留。检查脚本不允许在客户端根级 `components/`、`hooks/`、`utils/`、`styles/` 增加其他实现；模块内部的同名目录不受此限制。
- 后端 `Features/<业务>/` 放控制器、请求、实体及专有服务；数据库初始化、存储、缓存等归 `Infrastructure/`，安全策略归 `Security/`。`Shared/` 只放跨业务的公共类型和工具。只维护当前数据模型和接口契约。后端不兼容旧表、旧字段、旧请求或旧流程；前端同步更新类型、表单校验、提交和展示，不读取旧字段、不为旧数据补默认值或保留旧页面分支。
- 仓库级命令保留在 `scripts/`，实现按[验证](../scripts/verification/)、[部署](../scripts/deployment/)、[发布](../scripts/publication/)划分；共用[工具链和记录处理](../scripts/lib/)。这些脚本只依赖 Node 内置能力。需使用客户端依赖或构建产物的文档解析、界面检查、浏览器冒烟留在 [ClientApp/scripts](../src/Platform.Web/ClientApp/scripts/)，共用同一个冻结锁文件。
- [工具测试](../src/Platform.Web/ClientApp/tests/tooling/)与[业务浏览器测试](../src/Platform.Web/ClientApp/tests/e2e/)、[视觉测试](../src/Platform.Web/ClientApp/tests/ui/)独立发现。迁移时同步检查类型配置、构建、测试发现、共享边界、文档链接和受控路径，不在旧位置保留第二份实现。

## 业务模块

| 模块 | 前端入口 | 后端入口 | 业务规则 |
| --- | --- | --- | --- |
| 项目与报价审批 | [项目管理路由](../src/Platform.Web/ClientApp/src/pages/projects/)、[项目工作区](../src/Platform.Web/ClientApp/src/features/projects/) | [SalesProjectsController](../src/Platform.Web/Features/SalesProjects/SalesProjectsController.cs)、[请求模型](../src/Platform.Web/Features/SalesProjects/Models/SalesProjectModels.cs) | [项目管理](business/projects.md) |
| 市场计划管理 | [个人看板、团队看板与计划管理](../src/Platform.Web/ClientApp/src/pages/Marketing.tsx)、[市场模块](../src/Platform.Web/ClientApp/src/features/marketing/) | [MarketingPlansController](../src/Platform.Web/Features/MarketingPlans/MarketingPlansController.cs) | [市场计划](business/marketing-plans.md) |
| 绩效管理 | [月度考核与查阅](../src/Platform.Web/ClientApp/src/pages/Performance.tsx)、[绩效组](../src/Platform.Web/ClientApp/src/pages/admin/performance-groups.tsx) | [考核与分阶段提交](../src/Platform.Web/Features/Performance/PerformanceController.cs)、[绩效组管理](../src/Platform.Web/Features/Performance/PerformanceGroupsController.cs) | [绩效管理](business/performance.md) |
| 客户与联系人 | [客户路由](../src/Platform.Web/ClientApp/src/pages/Customers.tsx)、[客户模块](../src/Platform.Web/ClientApp/src/features/customers/) | [CustomersController](../src/Platform.Web/Features/Customers/CustomersController.cs)、[CustomerModulesController](../src/Platform.Web/Features/Customers/CustomerModulesController.cs) | [客户](business/customers.md) |
| 渠道管理 | [渠道路由](../src/Platform.Web/ClientApp/src/pages/Channels.tsx)、[往来单位目录](../src/Platform.Web/ClientApp/src/features/partners/) | [ChannelsController](../src/Platform.Web/Features/Channels/ChannelsController.cs) | [渠道](business/channels.md) |
| 供应商管理 | [供应商路由](../src/Platform.Web/ClientApp/src/pages/Suppliers.tsx)、[往来单位目录](../src/Platform.Web/ClientApp/src/features/partners/) | [SuppliersController](../src/Platform.Web/Features/Suppliers/SuppliersController.cs) | [供应商](business/suppliers.md) |
| 产品线 | [工单内产品线目录](../src/Platform.Web/ClientApp/src/features/serviceTickets/components/ProductLinesModal.tsx) | [ProductLinesController](../src/Platform.Web/Features/ProductLines/ProductLinesController.cs) | [工单与产品线](business/service-tickets.md) |
| 汇报页壳 | `/reports`、周报 `/reports?section=weekly`、[Reports](../src/Platform.Web/ClientApp/src/pages/Reports.tsx) | 无独立接口 | [页面壳与导航](design/patterns.md#页面壳与导航) |
| 日报 | `/reports`、[dailyReports](../src/Platform.Web/ClientApp/src/features/dailyReports) | [DailyReportsController](../src/Platform.Web/Features/DailyReports/DailyReportsController.cs)、[DailyReportSources](../src/Platform.Web/Features/DailyReports/DailyReportSources.cs) | [填写、引用和查看规则](business/daily-reports.md) |
| 服务工单 | `/reports?section=service-tickets`、`/reports/service-tickets/:ticketId`、[serviceTickets](../src/Platform.Web/ClientApp/src/features/serviceTickets) | [ServiceTicketsController](../src/Platform.Web/Features/ServiceTickets/ServiceTicketsController.cs)、[ServiceTicketWrites](../src/Platform.Web/Features/ServiceTickets/ServiceTicketWrites.cs) | [工单写入与恢复](business/service-tickets.md)、[页面布局](design/patterns.md#服务工单) |
| 销售订单 | [只读订单工作台](../src/Platform.Web/ClientApp/src/features/salesOrders/) | [SalesOrdersController](../src/Platform.Web/Features/SalesOrders/SalesOrdersController.cs) | [销售订单与来源范围](business/directory-sync.md#销售订单) |
| 往来同步 | [后台管理](../src/Platform.Web/ClientApp/src/features/admin/) | [DirectorySyncController](../src/Platform.Web/Features/DirectorySync/DirectorySyncController.cs) | [同步与历史对账](business/directory-sync.md) |
| 用户、组织、角色 | [后台组件](../src/Platform.Web/ClientApp/src/features/admin) | [AdminController](../src/Platform.Web/Features/Admin/AdminController.cs)、[DepartmentController](../src/Platform.Web/Features/Organization/DepartmentController.cs)、[BusinessRoleController](../src/Platform.Web/Features/Organization/BusinessRoleController.cs)、[RoleGroupController](../src/Platform.Web/Features/Organization/RoleGroupController.cs) | [账号与权限](business/permissions.md) |

[账号前端](../src/Platform.Web/ClientApp/src/features/account/)与[账号、通行密钥接口](../src/Platform.Web/Features/Account/)对应。通用站点、文件和错误接口见 [Site](../src/Platform.Web/Features/Site/)，后台配置、令牌管理和实时日志入口见 [Admin](../src/Platform.Web/Features/Admin/)。文件存储支持本地或 S3 兼容存储；Redis 用于缓存和 SignalR，未配置时部分缓存回落内存。服务注册、健康检查及遥测装配见 [Startup](../src/Platform.Web/Startup/)。

## 跨层定位

一次业务变更按“页面 → 模块组件及接口封装 → 请求模型 → 控制器 → 实体/约束 → 测试”核对。

- 通用API客户端为 [Api.ts](../src/Platform.Web/ClientApp/src/Api.ts)，由 OpenAPI 生成；客户、渠道、供应商、工单还存在手写模块类型和 axios/SWR 封装，并非所有调用都走生成客户端。
- [仓储基类](../src/Platform.Web/Infrastructure/Database/RepositoryBase.cs)由[文件](../src/Platform.Web/Infrastructure/Storage/)、[日志](../src/Platform.Web/Infrastructure/Logging/)及[接口令牌](../src/Platform.Web/Security/Tokens/)按需复用；业务控制器也可直接使用 `AppDbContext`。
- [配置提供器](../src/Platform.Web/Infrastructure/Configuration/EntityConfigurationProvider.cs) 首次加载前调用 `EnsureCreatedAsync`。[AppDbContext](../src/Platform.Web/Infrastructure/Database/AppDbContext.cs) 在空库一次性创建当前表、索引、外键和[业务约束](../src/Platform.Web/Infrastructure/Database/Schemas/)，同时写入公司总部、角色总组和空审批配置。[PrelaunchHelper](../src/Platform.Web/Startup/PrelaunchHelper.cs) 负责[内置管理员](../src/Platform.Web/Infrastructure/Database/Initialization/AdministratorInitializer.cs)及缓存检查。启动不迁移或回填已有数据库；即使不改表，业务规则变化也按[数据库与业务规则同步](deployment.md#数据库与业务规则同步)处理。
- [安全策略](../src/Platform.Web/Security/)与[公共类型](../src/Platform.Web/Shared/)分别维护。应用级日志、序列化、缓存与存储辅助代码见[基础设施](../src/Platform.Web/Infrastructure/)。
- 客户端共享[请求与分页](../src/Platform.Web/ClientApp/src/shared/api/moduleApi.ts)、[接口错误分类](../src/Platform.Web/ClientApp/src/shared/api/httpError.ts)、[东八区业务日期](../src/Platform.Web/ClientApp/src/shared/utils/businessDate.ts)、[自然周](../src/Platform.Web/ClientApp/src/shared/utils/calendarWeek.ts)和[人民币展示](../src/Platform.Web/ClientApp/src/shared/utils/currency.ts)。[项目商机](business/projects.md#建档联系人和阶段数据)按元校验至分，报价舍入留在项目模块；市场计划独立校验可含分的商机目标和业绩目标，赢单业绩取项目最终审批含税报价，通过各模块公开入口跳转和跟进。共享交互见[组件索引](design/components.md)。
