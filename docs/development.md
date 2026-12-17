# 开发与验证

[模块地图](architecture.md) · [统一验证](verification.md) · [部署](deployment.md)

## 工作树与快速预览

在 `/pi/dev/worktrees/<名称>` 中开发。即使目标是 `main`，也不在主目录 `/pi/dev/Platform` 直接开发；推送远程 `main` 成功后，按约定[快进同步本地 main](../AGENTS.md#快进同步本地-main)。要边改边看，参见[分支环境与实时设计工作台](branch-environments.md)。工作台由 Docker 运行，和下文直接启动开发进程的通用示例是两种不同方式。

## 环境与启动

- .NET SDK以 [global.json](../src/global.json) 为准，当前11.0.100并保留既有滚动策略。
- Node以根目录 [.node-version](../.node-version) 为准；pnpm以客户端 [packageManager](../src/Platform.Web/ClientApp/package.json) 为准。本机使用受控运行时，不探测系统默认版本后试跑。
- 本地、持续集成及发布共用版本声明和冻结锁文件。包管理器缺失时使用 `scripts/with-toolchain.sh`，不回退到npm安装应用依赖。
- 后端要求PostgreSQL，测试依赖Docker，开发依赖可由Aspire编排。
- Release需要有效ImageSharp许可证：`SixLaborsLicenseKey` 或仓库外 `SixLaborsLicenseFile`。持续集成使用 `SIXLABORS_LICENSE`；本机缺许可证时按约定使用Debug。

在已启用仓库Node版本的终端中：

```bash
export PLATFORM_ConnectionStrings__Database='Host=localhost;Database=platform;Username=postgres;Password=postgres'
bash scripts/with-toolchain.sh dotnet run --project src/Platform.Web/Platform.Web.csproj
# 另一个终端，从工作树根目录进入前端
cd src/Platform.Web/ClientApp
bash ../../../scripts/with-toolchain.sh pnpm install --frozen-lockfile
bash ../../../scripts/with-toolchain.sh pnpm dev
```

Pi本机命令通过 `fnm exec --using=26.14.0 --` 执行；SDK可通过PATH或 `DOTNET_ROOT` 指定。应用8080、前端63000、健康检查和指标3000，准确绑定以启动配置为准。普通开发服务器默认代理 `http://localhost:8080/`，自定义后端地址在客户端未跟踪的 `.env.local` 设置 `VITE_BACKEND_URL`；容器工作台始终只连本实例后端。

新建开发环境内置管理员为 `xiaoshae`；开发默认口令不等于已有数据库口令。生产初始化通过 `PLATFORM_ADMIN_PASSWORD` 提供，修改该变量不自动重置既有账号。启动编排见 [PrelaunchHelper](../src/Platform.Web/Startup/PrelaunchHelper.cs)，账号初始化见 [AdministratorInitializer](../src/Platform.Web/Infrastructure/Database/Initialization/AdministratorInitializer.cs)，独立测试账号另见仓库外环境约定。

环境变量前缀为 `PLATFORM_`。不把凭据放入浏览器可见的 `VITE_*` 变量。

## 检查入口

先按[统一验证指南](verification.md#验证选择与执行时机)选择最小充分范围，再从工作树根目录使用 `scripts/verify.sh <目标>`。`quick` 用于前端定向检查；现有模块目标是较完整的模块交付验证，不是所有局部修改的默认入口。后端定向测试按相关项目与过滤条件执行，如实记录范围。

```bash
bash scripts/verify.sh quick --test-file tests/tooling/verification.test.ts
bash scripts/verify.sh frontend
bash scripts/verify.sh customers
bash scripts/verify.sh service-tickets
bash scripts/verify.sh reports
bash scripts/verify.sh all --plan
```

完整范围、日志、非零退出码、独立测试环境及编译参数见[统一验证指南](verification.md)。默认Debug，Release需显式配置有效许可证。持续集成复用同一入口，不在工作流内另外维护一套检查顺序。

`pnpm lint` 只检查，使用 `--deny-warnings` 阻止新增警告；主动修复用 `pnpm lint:fix`。`check:node` 分别检查仓库与客户端工具、工具测试及继承 DOM/别名的浏览器测试。共享组件、鉴权或数据库上下文修改按实际影响扩大回归；不要把定向验证描述为模块通过，或把模块验证描述为全项目通过。测试新增、临时验证清理及随业务更新的要求统一见[测试用例生命周期](verification.md#测试用例生命周期)，不另维护第二套规则。

## 接口与生成文件

后端启动后，在前端目录执行 `pnpm genapi`，读取 `/openapi/v1.json` 更新生成客户端，不手改生成文件。核对自定义模板及axios、语言和SWR导入。模块手写类型仍需与后端请求/响应一起核对，尚未建立完整契约漂移门禁。

## 文档变更

纯文档变更运行 `scripts/verify.sh docs` 检查相对链接及标题锚点，另核对来源、过时说明和 `git diff --check`，无需构建应用或部署。独立文档工作流复用该入口；UI展示、复用门禁及候选截图见[视觉回归](design/visual-regression.md)。
