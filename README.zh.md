# YIIXCRM

YIIXCRM 是面向公司内部使用的客户管理系统基础平台，默认摘要为“YIIXCRM 客户管理系统”。当前代码保留账户、文章、用户管理、日志、文件、系统配置和接口令牌等通用能力，后续业务模块在此基础上开发。

## 技术栈

- 后端：.NET 11、ASP.NET Core、EF Core、PostgreSQL
- 前端：React、TypeScript、Vite、Mantine
- 缓存与实时日志：Redis、SignalR
- 文件存储：本地磁盘、S3 或 RustFS
- 测试：xUnit、Testcontainers、Playwright

## 项目结构

```text
src/
├── Platform.Web/              # 主应用与 React 前端
├── Platform.AppHost/          # Aspire 开发环境编排
├── Platform.UnitTests/       # 单元测试
└── Platform.IntegrationTests/ # 集成测试
```

## 开发环境

构建后端或运行后端测试前，请通过环境变量 `SixLaborsLicenseKey` 提供有效的 ImageSharp 许可证，或将 `SixLaborsLicenseFile` 指向工作区外的许可证文件。持续集成使用仓库密钥 `SIXLABORS_LICENSE`。如果许可证绑定程序集名称，须覆盖 `Platform.Web`；请勿将许可证提交到仓库。

需要 .NET SDK 11、Node.js 24+、pnpm 和 PostgreSQL。

```bash
export YIIXCRM_ConnectionStrings__Database='Host=localhost;Database=yiixcrm;Username=postgres;Password=postgres'
dotnet run --project src/Platform.Web/Platform.Web.csproj
```

后端使用 `8080`，前端开发服务器使用 `63000`，健康检查与指标使用 `3000`。

开发环境默认管理员：

```text
用户名：xiaoshae
密码：Admin@2022
```

生产环境通过 `YIIXCRM_ADMIN_PASSWORD` 设置初始管理员密码。平台显示名称固定使用 `YIIXCRM`，不添加其他后缀。

## 前端

```bash
cd src/Platform.Web/ClientApp
pnpm install
pnpm dev
```

后端开发环境启动后，可重新生成 API 客户端：

```bash
pnpm genapi
```

仓库地址为 <https://github.com/outmost9271/Platform>。私有仓库的贡献者数据需要在构建环境设置具有仓库读取权限的 `GH_TOKEN` 或 `GITHUB_TOKEN`。令牌只供构建插件使用，不要使用会暴露到前端的 `VITE_*` 变量；访问失败时输出警告并继续构建。

镜像工作流通过 `GHCR_PACKAGE: platform/yiixcrm` 统一发布与清理目标，即 `ghcr.io/outmost9271/platform/yiixcrm`。工作流不会迁移旧仓库路径下的镜像；Docker Hub 目标仍为 `outmost9271/yiixcrm`。

## 测试

```bash
dotnet build src/Platform.slnx -c Release -m:1
dotnet test src/Platform.UnitTests/Platform.UnitTests.csproj -c Release -m:1
dotnet test src/Platform.IntegrationTests/Platform.IntegrationTests.csproj -c Release -m:1

cd src/Platform.Web/ClientApp
pnpm check
pnpm test
pnpm exec oxlint
pnpm exec vite build
```

部署后还应验证首页无脚本错误、管理员登录、文章管理、用户管理、日志、系统设置及健康检查。

## 许可证

核心代码及原项目署名见 `LICENSE.txt`、`NOTICE`、`LICENSE_ADDENDUM.txt` 和相关许可证文件。
