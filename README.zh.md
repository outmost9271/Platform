# Platform

Platform 是面向公司内部的客户管理系统，包含客户、简称、联系人、独立产品线、服务工单与跟进、日报周报，以及账户、用户与组织、角色权限、日志、文件、设置和接口令牌等平台能力。网页默认显示品牌为 `YIIXCRM`，不添加后缀。

## 技术与项目

- 后端：.NET 11、ASP.NET Core、EF Core、PostgreSQL。
- 前端：React、TypeScript、Vite、Mantine。
- 缓存与实时通信：Redis、SignalR；存储支持本地、S3或RustFS。
- 测试：xUnit、Testcontainers、Vitest、Playwright。

```text
src/
├── Platform.Web/
│   ├── Features/              # 按业务划分的后端模块
│   ├── Infrastructure/        # 数据库、缓存、日志、存储等
│   ├── Security/              # 身份与访问控制
│   ├── Shared/                # 后端公共类型与工具
│   ├── Startup/               # 服务注册与启动编排
│   └── ClientApp/src/         # React 入口、pages、app、features、shared
├── Platform.AppHost/          # Aspire 开发编排
├── Platform.UnitTests/        # 后端单元测试
└── Platform.IntegrationTests/ # 后端集成测试
```

## 开发与维护入口

| 内容 | 文档 |
| --- | --- |
| 智能体开发约定 | [AGENTS.md](AGENTS.md) |
| 代码与业务模块地图 | [架构](docs/architecture.md) |
| 环境、启动、检查、API生成 | [开发指南](docs/development.md) |
| 前端风格与组件复用 | [设计入口](frontend-design-style.md) |
| 数据保留与测试部署 | [部署指南](docs/deployment.md) |
| 文档职责、来源和更新流程 | [文档维护](docs/documentation.md) |

开发、测试及部署命令只在对应指南维护；实际环境账号与口令不从通用示例推断。Release构建需要有效ImageSharp许可证，当前独立测试环境使用Debug；详见开发及部署指南。

仓库：<https://github.com/outmost9271/Platform>。

## 许可证

核心许可证及原项目署名见 [LICENSE.txt](LICENSE.txt)、[NOTICE](NOTICE)、[LICENSE_ADDENDUM.txt](LICENSE_ADDENDUM.txt)、[PROPRIETARY_COMPONENTS.md](PROPRIETARY_COMPONENTS.md) 及相关许可证文件。许可标识与受限组件名称不作为普通品牌字符串批量替换。
