# 开发与验证

[模块地图](architecture.md) · [统一验证](verification.md) · [部署](deployment.md)

## 工作树与快速预览

在 `/pi/dev/worktrees/<名称>` 中开发。即使目标是 `main`，也不在主目录 `/pi/dev/Platform` 直接开发；推送远程 `main` 成功后，按约定[快进同步本地 main](../AGENTS.md#快进同步本地-main)。要边改边看，参见[分支环境与实时设计工作台](branch-environments.md)。工作台由 Docker 运行，和下文直接启动开发进程的通用示例是两种不同方式。

## 环境与启动

- 按[统一版本声明](verification.md#唯一运行时来源)准备 .NET SDK、Node.js 和 pnpm。本机用受控运行时，不试跑系统默认版本。`scripts/with-toolchain.sh` 提供锁定的包管理器，不回退到 npm 安装应用依赖。
- 后端要求 PostgreSQL，测试依赖 Docker，开发依赖可由 Aspire 编排。宿主机运行应用需安装与[应用最低版本](../src/Platform.Web/Platform.Web.csproj)匹配或更新的 .NET 11 和 ASP.NET Core 11 运行时。升级安全补丁时，同时核对[工作台](../scripts/test-deploy/preview.Dockerfile)与[应用镜像](../src/Platform.Web/Dockerfile)的运行时，不能只更新 NuGet 包。
- Release需要有效ImageSharp许可证：`SixLaborsLicenseKey` 或仓库外 `SixLaborsLicenseFile`。持续集成使用 `SIXLABORS_LICENSE`；本机缺许可证时按约定使用Debug。

在已启用仓库 Node.js 版本的终端中，通过环境变量提供当前开发库的连接字符串，不将实际凭据写入命令历史：

```bash
: "${PLATFORM_ConnectionStrings__Database:?请先配置开发库连接字符串}"
bash scripts/with-toolchain.sh dotnet run --project src/Platform.Web/Platform.Web.csproj
# 另一个终端，从工作树根目录进入前端
cd src/Platform.Web/ClientApp
bash ../../../scripts/with-toolchain.sh pnpm install --frozen-lockfile
bash ../../../scripts/with-toolchain.sh pnpm dev
```

本机 Pi 在工作树根目录使用 `fnm exec --using="$(<.node-version)" --` 前缀；SDK 可通过 `PATH` 或 `DOTNET_ROOT` 指定。应用8080、前端63000、健康检查和指标3000，准确绑定以启动配置为准。普通开发服务器默认代理 `http://localhost:8080/`，自定义后端地址在客户端未跟踪的 `.env.local` 设置 `VITE_BACKEND_URL`；容器工作台始终只连本实例后端。

新建开发环境的管理员名称由 [UserInfo.BuiltInAdministratorName](../src/Platform.Web/Features/Account/Models/UserInfo.cs) 定义；不能用开发默认口令推断既有数据库口令。生产初始化通过 `PLATFORM_ADMIN_PASSWORD` 提供，修改该变量不自动重置既有账号。启动编排见 [PrelaunchHelper](../src/Platform.Web/Startup/PrelaunchHelper.cs)，账号初始化见 [AdministratorInitializer](../src/Platform.Web/Infrastructure/Database/Initialization/AdministratorInitializer.cs)，独立测试账号另见仓库外环境约定。

环境变量前缀为 `PLATFORM_`。不把凭据放入浏览器可见的 `VITE_*` 变量。

## 检查入口

按[任务阶段和改动影响](verification.md#验证选择与执行时机)选择最小必要用例，再核对[命令实际执行范围](verification.md#验证入口)。[日常界面改动](verification.md#日常界面改动的执行边界)中，纯样式优先看现有工作台，有直接相关的单元用例才选 `quick --test-file`。后端用 `dotnet test --filter` 限定受影响的行为。

`check:node` 分别检查仓库与客户端工具、工具测试及继承 DOM/别名的浏览器测试。另见[检查与修复分开](verification.md#只检查与修复分开)、[测试用例生命周期](verification.md#测试用例生命周期)。

## 接口与生成文件

后端启动后，在前端目录执行 `pnpm genapi`，读取 `/openapi/v1.json` 更新生成客户端，不手改生成文件。核对自定义模板及axios、语言和SWR导入。模块手写类型仍需与后端请求/响应一起核对，尚未建立完整契约漂移门禁。

## 文档变更

按[文档维护约定](documentation.md#更新流程)核对正文来源和引用。纯文档只做 `scripts/verify.sh docs` 和差异检查，不构建应用、不启动工作台、不部署。
