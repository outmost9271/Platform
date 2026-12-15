# 架构与模块地图

[开发指南](development.md) · [文档维护](documentation.md) · [设计入口](../frontend-design-style.md)

## 技术结构

- [Platform.Web](../src/Platform.Web)：.NET 11 / ASP.NET Core、EF Core、PostgreSQL，主命名空间 `Platform.Web`；内含 React 19 / TypeScript / Vite / Mantine 前端。
- [Platform.AppHost](../src/Platform.AppHost)：Aspire 编排开发依赖，包括 PostgreSQL、Redis、RustFS。
- [Platform.UnitTests](../src/Platform.UnitTests)：后端单元测试；[Platform.IntegrationTests](../src/Platform.IntegrationTests)：Testcontainers 集成测试。
- [ClientApp/src](../src/Platform.Web/ClientApp/src)：`pages` 文件路由、`components` 组件与业务模块、`hooks`、`styles`、`locales`。
- [ClientApp/tests/e2e](../src/Platform.Web/ClientApp/tests/e2e)：Playwright；[独立测试编排](../tests/e2e/compose.yml)。

## 业务模块

| 模块 | 前端入口 | 后端入口 | 业务规则 |
| --- | --- | --- | --- |
| 项目与报价审批 | [项目管理路由](../src/Platform.Web/ClientApp/src/pages/projects/) | [SalesProjectsController](../src/Platform.Web/Controllers/SalesProjectsController.cs) | [项目管理](business/projects.md) |
| 市场周月计划 | [市场工作计划](../src/Platform.Web/ClientApp/src/pages/projects/plans.tsx)、[市场计划看板](../src/Platform.Web/ClientApp/src/pages/Marketing.tsx) | [MarketingPlansController](../src/Platform.Web/Controllers/MarketingPlansController.cs) | [市场计划](business/marketing-plans.md) |
| 客户与联系人 | [Customers](../src/Platform.Web/ClientApp/src/pages/Customers.tsx)、[customers](../src/Platform.Web/ClientApp/src/components/customers) | [CustomersController](../src/Platform.Web/Controllers/CustomersController.cs)、[CustomerModulesController](../src/Platform.Web/Controllers/CustomerModulesController.cs) | [客户](business/customers.md) |
| 渠道管理 | [Channels](../src/Platform.Web/ClientApp/src/pages/Channels.tsx)、[channels](../src/Platform.Web/ClientApp/src/components/channels) | [ChannelsController](../src/Platform.Web/Controllers/ChannelsController.cs) | [渠道](business/channels.md) |
| 产品线 | 管理页已移除；工单保留产品线选择 | [ProductLinesController](../src/Platform.Web/Controllers/ProductLinesController.cs) | [工单与产品线](business/service-tickets.md) |
| 日报周报 | [Reports](../src/Platform.Web/ClientApp/src/pages/Reports.tsx)、[reports](../src/Platform.Web/ClientApp/src/components/reports) | [ReportsController](../src/Platform.Web/Controllers/ReportsController.cs)、[日历服务](../src/Platform.Web/Services/Reports) | [汇报](business/reports.md) |
| 服务工单 | `/reports?section=service-tickets`、`/reports/service-tickets/:ticketId`、[serviceTickets](../src/Platform.Web/ClientApp/src/components/serviceTickets) | [ServiceTicketsController](../src/Platform.Web/Controllers/ServiceTicketsController.cs)、[ServiceTicketWrites](../src/Platform.Web/Services/ServiceTicketWrites.cs) | [工单](business/service-tickets.md) |
| 用户、组织、角色 | [后台组件](../src/Platform.Web/ClientApp/src/components/admin) | [AdminController](../src/Platform.Web/Controllers/AdminController.cs)、[DepartmentController](../src/Platform.Web/Controllers/DepartmentController.cs)、[BusinessRoleController](../src/Platform.Web/Controllers/BusinessRoleController.cs)、[RoleGroupController](../src/Platform.Web/Controllers/RoleGroupController.cs) | [账号与权限](business/permissions.md) |

账户、日志、文件、设置、接口令牌、Passkey 属于通用平台，入口见 [Controllers](../src/Platform.Web/Controllers)。文件存储支持本地或S3兼容存储；Redis用于缓存和SignalR，未配置时部分缓存回落内存。`AdminHub` 提供后台实时日志；保留已有健康检查、OpenTelemetry及结构化日志配置。

## 已决策的模块重设计

服务工单的布局见[页面模式](design/patterns.md#服务工单)；写入恢复、数据约束、源码与测试入口见[工单业务文档](business/service-tickets.md)。

## 跨层定位

一次业务变更按“页面 → 模块组件及接口封装 → 请求模型 → 控制器 → 实体/约束 → 测试”核对。

- 通用API客户端为 [Api.ts](../src/Platform.Web/ClientApp/src/Api.ts)，由 OpenAPI 生成；客户、渠道、工单、汇报还存在手写模块类型和 axios/SWR 封装，并非所有调用都走生成客户端。
- 数据层包括 [Repositories](../src/Platform.Web/Repositories) 和直接使用 `AppDbContext` 的控制器，不强称全项目统一仓储模式。
- 结构入口为 [AppDbContext](../src/Platform.Web/Models/AppDbContext.cs)、[PrelaunchHelper](../src/Platform.Web/Utils/PrelaunchHelper.cs)、[ServiceTicketSchema](../src/Platform.Web/Utils/ServiceTicketSchema.cs)。新库初始化与既有库补齐逻辑并存；数据保留边界见[部署指南](deployment.md)。
- 前端共享代码仍与业务目录存在部分耦合，见[组件索引](design/components.md)；本轮不声明已经完成分层重构。
