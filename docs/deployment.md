# 部署与数据约定

[开发指南](development.md) · [统一验证与冒烟配置](verification.md) · [工单业务](business/service-tickets.md)

## 分支环境入口

测试站和实时设计工作台按需独立创建，绑定、启停和销毁见[分支环境与实时设计工作台](branch-environments.md)。工作台不复用测试站的后端或数据，不能用测试站脚本部署、回退或重置工单。纯文档变更不部署、不启动工作台。

## 环境与脚本边界

[scripts/deploy.sh](../scripts/deploy.sh) 用于**更新已配置的独立测试环境**，不是通用生产部署工具。每次通过 `--env-dir` 显式选择仓库外的环境目录，脚本没有默认部署目标。该目录须包含 `compose.yml` 和 `.env`；应用源码始终来自脚本所在工作树。

下文 `TEST_ENV_DIR` 代表已核对的环境目录。执行前确认工作树、分支、目标实例和数据保留范围；更改 Compose 项目名时先确认数据卷仍指向预期数据。测试入口的[访问白名单](branch-environments.md#2-首次部署)由仓库维护；实例监听地址、账号及凭据由环境提供，不写入仓库。

本地测试部署脚本以 Debug 发布，不要求 ImageSharp 构建许可证；容器仍以 Production 运行。为每个实例配置独立的登录 Cookie 名称：浏览器 Cookie 不按端口隔离，避免同一主机的其他实例覆盖会话。

## 首次配置独立测试环境

本机分支环境由[分支脚本](../scripts/branch-env.sh)自动配置。以下是其他部署主机手动准备测试站的底层要求，不能用于把分支绑定到其他工作树的环境。

1. 在仓库外创建专用环境目录。复制 [Compose 模板](../scripts/test-deploy/compose.yml)、[入口白名单](../scripts/test-deploy/allowed-clients.env)、[环境变量模板](../scripts/test-deploy/.env.example) 和[冒烟模板](../scripts/smoke.env.example)，分别保存为 `compose.yml`、`allowed-clients.env`、`.env` 和 `smoke.env`。`.env` 与 `smoke.env` 设为权限 `0600`。手动维护的旧站更新时须同步模板与白名单，保留原实例配置和数据卷。
2. 填入环境独有的实例名、全小写 Compose 项目名、监听地址、HTTP 端口 `PLATFORM_PORT` 和 HTTPS 端口 `PLATFORM_HTTPS_PORT`。在该目录提供匹配监听地址的 PEM 证书 `tls.crt` 和私钥 `tls.key`，私钥权限 `0600`。模板只向应用挂载证书和私钥；HTTP 和 HTTPS 分别映射到应用的 `8080` 和 `8443` 端口。模板用实例名派生容器、网络、数据卷名称及登录 Cookie；应用之外的服务不发布端口。数据库口令和应用密钥另行生成，勿复用管理员口令。
3. 配置初始管理员口令，并在 `smoke.env` 填写同一实例的根地址和实际管理员凭据。核对实例名、Compose 项目名和端口未被其他环境使用，然后按[常规更新](#常规更新)执行首次部署。首次启动会创建数据库与文件卷。

## 数据库与业务规则同步

对本任务绑定或明确指定且**可丢弃**的开发库、工作台库和独立测试库（含远程测试库），智能体按[数据库授权](../AGENTS.md#数据库)直接修正或完整重建，**无需另行请示**。遇到生产库、需保留数据的库、其他任务的库或归属、用途不明的库，停止操作并报告。授权不包括整站销毁、删除文件卷或其他服务，也不扩大部署和[验证范围](verification.md#验证选择与执行时机)。

**核对目标和差异。** 对照工作树版本和实例用途，核实实际连接的主机、库名、数据卷归属和保留范围。按新版校验、枚举、关联、流程和存储格式检查结构与记录。例如选填改必填，即使表结构未变也要排查 `NULL`、空字符串和纯空白。同步更新模型和[内置样例及检查](branch-environments.md#一键导入工作台业务数据)，不为旧数据放宽规则或保留兼容分支。

**重建授权不等于已有导入能力。** 清库前须确认如何在原目标库初始化当前模型、重载同版本内置测试数据，以及失败时从何处、按什么步骤恢复。**未确认恢复路径可行，不得先清库。**

- 工作台：确认重建后能启动同版本应用，满足[工作台导入条件](branch-environments.md#一键导入工作台业务数据)。`preview seed` 仅支持就绪的本工作台，不能恢复人工录入或附件。
- 其他开发库、独立或远程测试库：逐库核实数据来源、工具、权限及导入或恢复目标。没有 `test seed`，不得改接工作台导入器、切换目标或借用其他实例。

**处理。** 暂停相关写入，一次性修正不合规的结构、约束和记录（含测试记录），或只重建目标库，用当前应用初始化空库后按已核实的路径重载样例。两种方式均不可行时保留现状并报告缺口。仅清空工单走[专项流程](#工单专项重建)。

[应用启动](../src/Platform.Web/Infrastructure/Configuration/EntityConfigurationProvider.cs)只为空库建模，不自动清库、迁移旧库、增量建表或转换旧记录。不要求编写旧库迁移脚本。文档、样式等不影响数据的变更不触发重建。

**验收与留证。** 脱敏记录目标、版本、保留范围、处理方式、数据来源和导入结果。对照前后数量、样例及保留数据，复核必填值、约束、外键和业务状态，确认无不合规记录；核验相关接口和页面。失败时记录中断位置、恢复来源（如快照标识）和实际恢复结果。容器健康、命令退出成功或应用回退均不能证明数据已恢复。

## 零信任业务入口

这是完整 `Platform.Web` 的可选入口，不需要让用户访问实验服务。仅在受信网关和内网入口有明确网络边界、具备独立 Redis、已按[绑定管理](branch-environments.md#零信任隔离联调)准备数据库后启用。默认不改变既有站点。发布前先关闭对应 Web 资源，核对网关出口、TLS 证书和访问名单。网关必须使用前端 Host、保留请求 Origin 和自定义请求头；优先使用受信 HTTPS 回源，若在专用受控内网使用 HTTP 回源，应限制链路访问，防止票据及会话暴露。用户通过浏览器访问的域名必须为 HTTPS。

- 给应用容器只读挂载独立私有 JSON，设置 `PLATFORM_ATrust__ConfigurationFile` 为容器内绝对路径。文件顶层 `ATrust` 包含 `Enabled: true`、`PublicOrigin`（公开 HTTPS 根地址）、`Gateway`（实际直接连接的代理 IP）、`Endpoint`（零信任 HTTPS 客户端接入根地址）、`AppId`、`AppSecret`、`Directories`（允许的企业微信用户目录全称数组）、`SessionSeconds`（30–3600，默认 900 秒）和 `AuthorizationMode`。仅在受限文件内提供应用密钥，不能放到 URL、前端、镜像、报告或版本库。`PLATFORM_ATrust__ManageBindings` 是内网绑定管理的单独开关。
- `DirectSnapshot` 为默认策略：还需 `ResourceName`、只读挂载 `/run/atrust-grants` 并接入[独立读取器](branch-environments.md#直接授权复核不依赖日志)，缺失或过期时拒绝访问。没有安全的管理接口凭据时，可显式选择 `Bindings`：网关负责应用访问，平台实时校验本地绑定；这不提供控制中心自动撤权同步，不可用作快照失败时的回退。不授予业务应用管理设备的权限。停权遵守[账号与权限](business/permissions.md#完整平台的零信任登录)。
- 控制中心仅对指定 Web 应用使用「票据共享 → OAuth 对接」，入口为对外地址的 `/sso/atrust/start`，回调为 `/sso/atrust/callback`。不启用免认证、密码返回或全员权限。平台在处理转发头之前同时校验真实来源和业务域名；二者只匹配一项即拒绝。内网不开放单点票据接口，外网不开放本地认证、管理和令牌入口。外网会话使用独立、仅 HTTPS 的主机 Cookie 与受保护的 Redis 记录，授权码与身份选择均只可消费一次，5 分钟内有效。禁止记录回调查询参数或签名。
- 更新后分别核对内网管理员登录、外网扫码进入实际业务页、直接访问域名、真实业务读取、本地认证拒绝、退出和重新登录。回退前先禁用网关资源，确保不会把旧版本的本地认证界面发布到公网。停用实验入口，不能让两个应用并行使用同一资源凭据。

## 常规更新

目标库已满足当前版本要求时，只更新应用。反向代理只通过 `ForwardedOptions:KnownIPNetworks`（CIDR）和 `ForwardedOptions:KnownProxies`（主机名或地址）配置额外可信来源。

在对应工作树根目录、完成相关检查后，按本机环境约定运行：

```bash
fnm exec --using="$(<.node-version)" -- bash scripts/deploy.sh --env-dir "$TEST_ENV_DIR"
```

脚本持部署锁，按[仓库声明](verification.md#唯一运行时来源)冻结安装依赖，完成下述预检后在临时目录构建镜像。应用镜像为 `<实例镜像仓库>:local`，同仓库用 `<部署编号>-candidate`、`<部署编号>-previous` 分别保留候选和上一版。通过临时 Compose 覆盖只替换应用，等待健康并核对实际镜像 ID 后执行冒烟；保留数据库、缓存容器及文件卷。

### 远程浏览器验收环境

**接口通过不等于页面通过。** 改由远程浏览器验收时，在直接部署命令前加 `DEPLOY_SMOKE_MODE=api`。脚本不会驱动远程浏览器，须另行核对登录、受影响页面和操作，单独记录结果。未检查的页面标为未验证。

[分支环境](branch-environments.md#3-分配和隔离规则)的首次配置和单端口升级用 `preview up` 或 `test up`，不要直接调用底层脚本分配端口。部署和启动时除下列冒烟外，分支脚本还会用实例证书验证 HTTPS 入口和 `/api/config`；测试站应用回退也执行此检查。自签证书只用于独立开发测试实例。

直接调用 `deploy.sh` 默认读环境目录的 `smoke.env`，可用 `PLATFORM_SMOKE_ENV_FILE` 指定，进程同名变量优先，须核对实际目标。分支入口核对绑定文件的权限和实例地址，冒烟时不继承外部站点和凭据。

更新和回退时，`deploy.sh` 先做[配置预检](../scripts/deployment/smoke-config.ts)（`--check-config`），只查根地址格式和凭据是否齐全，不连接站点。`browser` 还安装并试启 Chromium（`--check-browser`），与冒烟共用可写缓存 `/user/nodejs-usage/tool/cache/ms-playwright`；`api` 不安装或启动浏览器。预检失败不替换应用。预检通过不代表登录成功；`DEPLOY_SMOKE_SCOPE` 只在替换后的浏览器冒烟时传入。

| 入口 | 实际冒烟 | `smoke-summary.json` 所在目录 |
| --- | --- | --- |
| 直接 `deploy.sh` | 默认 `browser`，可显式选 `api`；直接调用对应脚本，不经 `verify.sh` | 环境目录 `deployments/<部署编号>-smoke/` |
| [分支入口](../scripts/branch-env.sh) `test up` | 固定以 `DEPLOY_SMOKE_MODE=api` 调用 `deploy.sh`，保留配置预检 | 同上 |
| `test start` | 启动原容器后直接做接口冒烟，不经部署预检 | 环境目录 `deployments/<UTC时间>-smoke/` |
| `preview up`、`preview start`、`preview seed`（含跳过导入） | 宿主机先查 `/api/config`，再由一次性容器经 Vite 内部地址做接口冒烟 | 同上 |
| 独立 [`scripts/verify.sh smoke`](../scripts/verification/verification-plan.ts) | 浏览器冒烟，须备好浏览器，不受部署模式影响；加 `--check-config` 只查配置，生成 `summary.json` 而非冒烟报告 | `.artifacts/verification/<本次运行>/` |

两种冒烟都用管理员账号实际登录、核验身份，只读业务数据：

- [接口](../scripts/deployment/api-smoke.ts)固定读取客户、渠道、供应商、产品线、工单、项目元数据和项目列表，不受 `DEPLOY_SMOKE_SCOPE` 影响。报告标注 `mode: api-only`、`browserVerified: false`，`checked` 列出已检查的接口。
- [浏览器](../src/Platform.Web/ClientApp/scripts/deployment-smoke.ts)默认 `all`，核对客户、渠道、供应商、工单、后台用户、项目、报价审批的读取接口和页面标题，检查脚本及非预期接口错误。工单还查产品线接口和管理弹窗、列表读模型、详情深链接（无记录时查缺失响应和提示）。直接部署用 `DEPLOY_SMOKE_SCOPE`，独立验证用 `--smoke-scope`，可将范围限定为 `customers` 或 `service-tickets`；以报告的 `scope` 和 `checked` 为准。

## 日常测试环境快速更新

需要人工联调时，完成[当前阶段必要检查](verification.md#验证选择与执行时机)和[数据核对](#数据库与业务规则同步)后，可对已授权的现有测试实例做[常规更新](#常规更新)和[部署验收](#部署验收)。可复用构建缓存，无需先推送或跑全量回归。已明确自动部署的环境无需重复确认；未绑定的工作树不默认覆盖共享实例。联调部署不是日常界面验证步骤，也不替代合并或发布验证。

## 工单专项重建

仅在开发阶段，对已使用当前表结构、明确可丢弃工单及跟进数据的独立测试环境，才可显式重置工单。此操作不修改表结构，不能用于数据库升级或普通界面调整。分支入口会清除重置开关，应用回退不能与重置并用：

```bash
RESET_SERVICE_TICKETS=1 fnm exec --using="$(<.node-version)" -- bash scripts/deploy.sh --env-dir "$TEST_ENV_DIR"
```

专项重建从数据库容器的 `POSTGRES_USER` 和 `POSTGRES_DB` 读取目标账号和库名。停止应用后先保存重建前数据库快照 `deployments/<部署编号>-before-ticket-reset.dump`；快照失败时不删除数据。随后在单一事务中仅清空 `ServiceTicketLifecycleEvents`、`ServiceTicketFollowUps`、`FaultHandlingTickets`、`ServiceTickets` 的记录，不删除表、不重置序列、不级联到其他表。

保留独立编号序列 `ServiceTicketNumbers`、技术回执 `ServiceTicketOperations`、客户、联系人、产品线、用户权限、缓存及文件卷。按[部署验收](#部署验收)核对保留项及四表处理结果。快照留在环境目录，不提交仓库，也不自动恢复旧工单。正式上线或需保留数据时先制定迁移与应用／数据库配套恢复方案。

## 部署验收

- 确认容器健康、数据库与缓存连接正常、管理员实际登录且受影响模块可读。按[入口及报告](#远程浏览器验收环境)核对本次 `passed` 和 `checked`；预检通过、报告缺失或部分步骤成功均不能代替冒烟通过。
- 浏览器中确认独立 Cookie 未串会话，检查页面、脚本错误、失败请求和受影响的关键操作；界面调整按[设计验收](design/verification.md)核对。冒烟不覆盖业务写入、并发、权限及全部交互。
- 常规更新确认原数据仍在；修正或重建按[数据同步要求](#数据库与业务规则同步)验收；工单专项重建确认只影响约定表。

`deploy.sh` 另存[部署记录](../scripts/deployment/record.ts) `deployments/<部署编号>.json`，包含操作、源提交与未提交状态、前后镜像引用和 ID、专项重建标记、时间、状态及退出码，不保存凭据。回退以 `rollbackOf` 关联原记录，`source` 为空。冒烟失败返回非零，不自动清库、修改密码或回滚数据。

## 独立测试环境应用回退

普通更新失败不自动清库、恢复数据库或回退应用。先查看部署记录、同编号冒烟结果和容器状态，确认数据库结构与上一版应用兼容，再显式执行：

```bash
# 部署编号来自环境目录deployments/<部署编号>.json，不是镜像的移动标签。
CONFIRM_APPLICATION_ROLLBACK=1 fnm exec --using="$(<.node-version)" -- bash scripts/deploy.sh --env-dir "$TEST_ENV_DIR" --rollback DEPLOYMENT_ID
```

脚本持同一部署锁，选择该记录的 `previous` 镜像，核对镜像仓库属于当前实例、保留标签对应的镜像ID与记录一致，再只替换应用并重新执行登录和业务读取冒烟。回退本身生成新的记录并保留回退前的镜像；冒烟失败仍返回非零，不假报恢复成功。

首次部署没有上一版时不执行回退；记录标注专项工单重建时也不直接回退，先单独评估结构与数据状态。`CONFIRM_APPLICATION_ROLLBACK=1` 表示人工已核对兼容性，不代表脚本恢复了数据。不要清理仍被记录引用的实例镜像标签。旧命名的回退记录不会被新脚本采用。

## 镜像发布门禁

分支发布、`v*` 标签及手动发布由 `ci.yml` 或 `work.yml` 调用唯一的 [publish.yml](../.github/workflows/publish.yml)。工作分支仅推送 `ghcr.io/<仓库所有者>/platform`；其他发布还推送 `outmost9271/platform` 至 Docker Hub。发布流程不会迁移旧镜像仓库中的标签。

```text
前置核对Release许可证及目标仓库凭据
  → 同一事件提交的文档、前端、后端local/rustfs、业务浏览器和固定环境视觉验证
  → 构建并上传唯一候选标签
  → 按仓库摘要在隔离数据库与随机端口中启动
  → 每个发布架构真实登录、身份接口、核心业务读取与页面冒烟
  → 先保留各发布标签的上一版，再提升同一镜像摘要
```

- 发布任务显式依赖配置、文档、业务验证与镜像冒烟；失败、取消或跳过必需任务时不进入后续发布。不是读取另一个分支最近的成功记录。发布入口自身及相关工作流变更包含在触发范围内；纯文档推送不触发应用发布。
- 候选标签包含提交、运行编号与尝试次数；实际验证使用 `image@sha256:...`，不是可移动标签。提交标签、平台、实际容器镜像ID和运行时标记均核对后才接受。
- 默认发布使用 `INSTALL_SATORI=true`。普通业务浏览器回归仍使用 `false`，仅作为业务逻辑回归；最终镜像冒烟覆盖真实发布运行时，两者不混称为同一产物验证。
- 正式版本标签 `vX.Y.Z` 或 `vX.Y.Z-patch.N` 构建amd64和arm64，分别在原生架构运行冒烟；其他分支及预发布标签只构建amd64。不将amd64结果当作arm64通过。
- 持续集成的Release构建需要有效 `SIXLABORS_LICENSE`，向Docker Hub发布还需 `DOCKER_PASSWORD`；缺失时停止，不静默改为Debug。独立测试部署的Debug通过不代表Release已验证。
- 发布流程串行执行，验证完成后不再重建镜像。提升后再次读取目标标签摘要，与候选摘要逐一核对。

## 发布记录、保留和恢复

验证摘要记录源提交、工作区状态、Node/pnpm声明和实际Node版本、过滤条件、编译配置及开始结束时间。镜像身份与冒烟结果由 `image-smoke-<架构>` 产物保存30天；`publication-record` 保存90天，记录候选摘要、提交、构建配置、工作流运行编号、各标签上一版摘要、保留标签和提升结果。本地未提交工作区明确标记，不作为已提交版本的发布凭证；镜像冒烟在持续集成中不接受脏工作区。

上一版通过 `rollback-<运行编号>-<尝试次数>-<原标签>` 保留。已移除原有自动删除无标签镜像的发布清理任务，不让回退记录指向已回收的产物。清理候选和历史保留标签前，先核对仍需恢复的版本，不自动删除。

不同标签及不同仓库之间没有原子事务。备份失败时不开始提升；提升中途失败时记录已确认成功的标签，不宣称整批成功，也不盲目覆盖另一批版本。按记录核对实际摘要后，可对受影响标签显式恢复上一版：

```bash
# 使用publication.json中对应标签的backup和previousDigest，先核对恢复对象。
docker buildx imagetools create --prefer-index=false --tag TARGET_TAG BACKUP_REPOSITORY@PREVIOUS_DIGEST
docker buildx imagetools inspect TARGET_TAG --format '{{.Manifest.Digest}}'
```

这只恢复镜像标签，不替换已运行的应用，也不恢复数据库；实例部署及应用回退仍按目标环境约定执行。远端工作流执行、仓库访问和许可证状态以实际运行记录为准，本地演练不冒充远端发布成功。当前凭据及远端核验状态统一见[维护状态](maintenance.md)。

依赖更新已转向 `main`，保留面板审批并关闭自动合并；Node/pnpm共用声明，浏览器工具链与候选截图更新仍需人工评审。详细范围见[统一验证指南](verification.md)。
