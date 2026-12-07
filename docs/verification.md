# 第四阶段：统一验证、工具版本与部署冒烟

[开发入口](development.md) · [部署约定](deployment.md) · [视觉回归](design/visual-regression.md)

## 唯一运行时来源

- Node.js：仓库根目录 [.node-version](../.node-version)，当前26.14.0。
- pnpm：前端 [package.json](../src/Platform.Web/ClientApp/package.json) 的 `packageManager`，当前12.26.0；锁文件同时记录包管理器解析，不升级应用依赖。
- .NET：沿用 [global.json](../src/global.json) 的SDK及允许的滚动策略。
- 本地、部署和持续集成读取同一来源。`scripts/with-toolchain.sh` 校验Node版本，再引导锁定pnpm；子进程继承同一环境。自备SDK通过PATH或 `DOTNET_ROOT` 提供；现有独立主机仍兼容原 `/user/dotnet` 路径。
- 发布不再回退npm或忽略锁文件。构建依赖使用 `--frozen-lockfile`，版本不符明确失败。

## 验证入口

从工作树根目录运行；本机Pi通过受控运行时执行：

```bash
fnm exec --using=26.14.0 -- bash scripts/verify.sh frontend
fnm exec --using=26.14.0 -- bash scripts/verify.sh customers
# 先查看计划：不安装包、不运行Docker或.NET、不产生验证目录
fnm exec --using=26.14.0 -- bash scripts/verify.sh all --plan
```

在已启用仓库指定Node版本的普通终端或持续集成中，可以直接 `bash scripts/verify.sh ...`。

| 目标 | 实际范围 |
| --- | --- |
| `frontend` | 锁定依赖、应用/工具类型、UI边界、只检查的lint、全部前端单元、正常构建及展示页隔离 |
| `backend` | 后端构建、全部后端单元和集成测试；集成测试使用Testcontainers独立数据库 |
| `customers` | 前端检查、客户/联系人集成测试、4个客户浏览器用例文件 |
| `service-tickets` | 前端检查、工单集成测试、工单/产品线/共享UI/浮层浏览器回归 |
| `reports` | 前端检查、工作日历单元、汇报集成及相关浏览器回归 |
| `browser` | 独立环境中的全部既有业务浏览器测试，不排除历史失败用例 |
| `ui` | 前端检查、展示构建与固定环境视觉比较；镜像内直接比较，主机调用固定容器 |
| `all` | 完整前端、后端、全部业务浏览器和视觉检查，不自动部署或连接独立部署站点 |
| `smoke` | 显式目标站点的管理员登录、身份接口、业务读取接口和页面；不创建业务记录 |

参数：

```bash
bash scripts/verify.sh backend --integration-mode rustfs
bash scripts/verify.sh backend --configuration Release
bash scripts/verify.sh smoke --smoke-scope service-tickets
bash scripts/verify.sh smoke --check-config
```

默认编译 `Debug`，与当前缺少ImageSharp许可证的独立测试环境一致；`Release` 需提供有效许可证。持续集成有对应密钥时显式使用Release。集成模式默认 `local`，`rustfs` 只改变后端测试存储。模块过滤及具体命令以[计划实现](../src/Platform.Web/ClientApp/scripts/verification-plan.ts)和 `--plan` 输出为准。

## 只检查与修复分开

`pnpm lint` 现在只检查；需要主动修复时执行 `pnpm lint:fix`。统一验证从不调用修复命令或自动接受截图，并显式禁止测试中的 `.only`，避免只跑部分用例却报告完整目标通过。构建、测试和报告会产生忽略的产物，但不把格式化和业务修改混进验证。

## 日志、退出码与中断

每次运行写入独立 `.artifacts/verification/<时间>-<进程>/`：

- `summary.json` 原子更新，记录目标配置、每步命令、状态、退出码、时长和日志路径。
- 阶段执行期间整体状态为 `running`；结束为 `passed`、`failed` 或 `interrupted`。后续未运行步骤明确为 `skipped`，不要只看摘要中的初始退出码判断通过。
- 各阶段完整文本保存在编号日志，默认终端只显示阶段结果和测试计数；失败打印末尾诊断并保留日志原文（凭据值脱敏）。
- 首个失败后停止，保留其非零退出码。中断转发到子进程组；单阶段默认15分钟超时，给予最多15秒退出时间后终止残留进程组，并保留中断结果，不伪装为成功。
- 环境中的常见口令/令牌值及终端控制字符会处理；摘要逐字段脱敏，不破坏JSON布尔值或转义。目录权限为0700，主日志与摘要为0600。日志仍可能含业务数据，目录不纳入版本控制。

完整日志不是持续集成成功的替代品；出现失败需查看对应步骤，不通过过滤全部失败、放宽断言或改写基线取得通过。

## 浏览器环境按运行隔离

[scripts/test-browser.sh](../scripts/test-browser.sh) 从当前工作树发布应用，为每次运行建立唯一镜像和Compose项目，分配随机回环端口。它不使用部署实例的数据库，不复用调用方的测试URL；使用独立测试口令，不传播部署口令。独立功能回归Compose关闭限流，避免大量页面请求共享桥接地址后排队，限流策略由独立单元测试验证；部署实例的设置不变。

成功、失败和正常中断均清理自己创建的容器及镜像标签；只清理该次项目。失败的服务日志、截图和追踪保留在本次验证目录；`browser-environment.json` 记录本次项目、镜像和地址。强制终止整个宿主进程可能绕过清理，需按该文件的唯一项目名清理，不执行全局容器或数据卷清空。

## 部署冒烟

使用[配置模板](../scripts/smoke.env.example)，在仓库外建立权限0600的环境文件：

```text
SMOKE_BASE_URL=http://HOST:PORT
YIIXCRM_TEST_ADMIN_USERNAME=USERNAME
YIIXCRM_TEST_ADMIN_PASSWORD=PASSWORD
```

通过 `YIIXCRM_SMOKE_ENV_FILE` 指定文件；同名进程环境优先。只将dotenv作为数据解析，不执行其中的Shell，不读取它来改变PATH或Node选项。地址不得携带口令或查询参数；缺失配置提前失败，不猜测已存在账号的密码。

检查会实际登录并读取身份接口，再读取选定范围的API、打开页面并验证标题、脚本错误及接口错误；只使用GET读取业务数据。登录会产生正常会话及访问记录，不修改客户、工单、汇报等业务记录。

不保存登录追踪、Cookie或storageState；失败截图遮蔽密码框。结果 `smoke-summary.json` 不含口令，失败返回非零。

现有独立部署脚本在替换应用前检查冒烟配置并安装/验证浏览器环境，容器健康后自动执行 `smoke`；缺少配置或浏览器环境异常时不会替换正在运行的应用。冒烟失败不自动清库、不重置口令、不掩盖部署失败，也不自动回滚数据。

## 持续集成与依赖升级

- 前端、后端、业务浏览器及视觉任务复用同一验证入口；镜像发布和CodeQL也统一读取Node/pnpm来源。
- 后端在 `local/rustfs` 矩阵运行，PostgreSQL测试固定18主版本，与浏览器测试一致。
- 验证日志上传为独立产物。视觉基线仍为候选，复用统一入口不改变其审核状态。
- [Renovate配置](../renovate.json) 面向 `main`，保留依赖面板审批，关闭自动合并，设置3天发布观察期；运行时/包管理器和浏览器/视觉工具链分别分组。
- 浏览器依赖、固定镜像、清单及截图环境需人工协调；分组不是自动认可新截图。版本升级后执行适用的统一验证，再审查差异。

## 本阶段执行记录

- `all` 的15个阶段完整通过，退出码0，无失败或未执行步骤：前端85项单元、后端76项单元、127项本地模式集成、86项业务浏览器、70项视觉比较。
- 单独验证RustFS矩阵，76项单元和127项集成通过；客户定向验证包含10项集成及11项浏览器检查。
- 验证失败、中断、日志脱敏及JSON摘要由单元测试覆盖；缺少冒烟配置时实测返回非零，正在运行的应用容器ID未改变。
- 修正原有模糊/过时的测试定位、等待拖动入场动画稳定，修复树浮层Escape误关父表单；没有禁用这些用例，保留页面、尺寸和交互检查。
- 新部署脚本实测完成版本/配置/浏览器前置检查、Debug发布、容器健康及真实登录冒烟，保留既有数据库和文件数据。
- 验证仍有3条既有前端检查警告及既有SDK/许可证提示，不宣称零警告；本机未用缺失许可证验证Release发布。
- 持续集成已接入同一入口，远端任务结果应以推送后的GitHub运行记录为准；本阶段的本机验证不代替远端执行记录。
