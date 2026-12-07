# 开发与验证

[模块地图](architecture.md) · [部署](deployment.md)

## 环境与启动

- .NET SDK 版本以 [global.json](../src/global.json) 为准，当前11.0.100，允许同一主版本内的较新次版本。
- 当前持续集成使用 Node.js 26；本机使用受控运行时，遵循本机工具约定，不使用系统默认版本猜测环境。
- 前端使用 pnpm 与锁文件。当前仓库尚未统一 `packageManager`：持续集成安装最新 pnpm，部署脚本固定12.26.0；统一版本是后续工作，不是已完成能力。
- 后端要求 PostgreSQL；测试依赖 Docker，开发依赖可由 Aspire 编排。
- Release 构建需要有效 ImageSharp 许可证：`SixLaborsLicenseKey` 或指向仓库外文件的 `SixLaborsLicenseFile`。持续集成使用 `SIXLABORS_LICENSE`；本机缺许可证时按独立测试部署约定用 Debug，不自动假设 Release 可构建。

```bash
export YIIXCRM_ConnectionStrings__Database='Host=localhost;Database=yiixcrm;Username=postgres;Password=postgres'
dotnet run --project src/Platform.Web/Platform.Web.csproj
# 另一个终端
cd src/Platform.Web/ClientApp
pnpm install --frozen-lockfile
pnpm dev
```

应用8080、前端开发63000、健康检查与指标3000；准确绑定以启动配置为准。新建开发环境内置管理员为 `xiaoshae`，开发默认口令不等于任何已存在数据库的实际口令。生产初始化通过 `YIIXCRM_ADMIN_PASSWORD` 提供；既有账号不会因修改此环境变量自动重置密码，见[初始化实现](../src/Platform.Web/Utils/PrelaunchHelper.cs)。本机测试账号以仓库外环境约定为准。

环境变量前缀为 `YIIXCRM_`。客户端私有仓库贡献者读取使用构建环境 `GH_TOKEN/GITHUB_TOKEN`，不要放进会暴露给浏览器的 `VITE_*` 变量；访问失败应警告并继续构建。

## 检查入口

以下是现有命令，按受控环境和许可证选择编译模式；`--no-build` 测试必须使用与构建一致的配置。文档示例采用 Debug，持续集成持有效许可证时采用 Release。

```bash
# 仓库根目录，运行前确认 Node.js/pnpm 环境，构建可能间接启动前端工具
dotnet build src/Platform.slnx -c Debug -m:1
dotnet test src/Platform.UnitTests/Platform.UnitTests.csproj -c Debug --no-build
dotnet test src/Platform.IntegrationTests/Platform.IntegrationTests.csproj -c Debug --no-build

# 前端目录
cd src/Platform.Web/ClientApp
pnpm check
pnpm check:node
pnpm exec oxlint
pnpm test
pnpm exec vite build
```

`check:node` 依次检查纯Node配置/插件与独立的 `tsconfig.e2e.json`；浏览器测试继承前端DOM及路径别名，不按纯Node类型环境检查。`pnpm lint` 当前带 `--fix`，检查用 `pnpm exec oxlint`，避免验证时意外修改文件。前端纯逻辑测试在 `src`，浏览器测试在 `tests/e2e`。独立浏览器环境的启动、运行和清理见[端到端测试说明](../tests/e2e/README.md)；只在隔离测试数据上运行，清理卷前确认目标。

持续集成已有单元测试、集成测试、前端检查和浏览器任务，见 [integration-tests.yml](../.github/workflows/integration-tests.yml)。共享组件、鉴权或数据库上下文变化扩大回归范围；模块测试入口见对应业务文档。当前没有统一 `verify.sh` 或自动文档链接门禁。第三批已加入 `check:ui`、独立组件展示、固定环境视觉比较和 `check:ui:production`，使用方式见[视觉回归指南](design/visual-regression.md)；候选截图不等于全部业务页面已获设计确认。

## 接口与生成文件

后端启动后，在前端目录执行 `pnpm genapi`，读取本地 `/openapi/v1.json` 更新生成客户端；不手改生成文件。核对自定义模板及 axios、语言和SWR导入。模块手写类型需要同时与后端请求/响应核对，尚未有完整契约漂移门禁。

## 文档变更

仅调整文档时检查内部链接、规范来源、失效路径及 `git diff --check`；不因此部署应用。组件和业务变化各自更新其权威文档，详见[文档维护约定](documentation.md)。
