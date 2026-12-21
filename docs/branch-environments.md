# 分支环境与实时设计工作台

[开发指南](development.md) · [测试站部署与回退](deployment.md) · [组件展示与视觉回归](design/visual-regression.md)

边改边看用 `preview`，需要样例时可[导入工作台业务数据](#一键导入工作台业务数据)；联调打包后的应用用 `test`。**两者按需创建，互不依赖。** 复用已有绑定，实例名、访问地址和环境目录以脚本输出为准。

环境操作不扩大[当前阶段的验证范围](verification.md#验证选择与执行时机)。纯文档变更不部署、不启动工作台。[日常界面验证](verification.md#日常界面改动的执行边界)只用已运行的工作台，不为验证另起环境、重建工作台或重置数据；环境不可用时注明未验证。

| 用途 | Docker 容器 | 宿主机双入口（HTTP / HTTPS） | 什么时候看到改动 |
| --- | --- | --- | --- |
| `preview` 实时设计工作台 | Vite、独立应用、PostgreSQL、Redis | 独立分配 → Vite `63000` / `8443` | 前端 `src/` 保存即更新，包括未提交修改 |
| `test` 分支测试站 | 带已构建前端的应用、PostgreSQL、Redis | 独立分配 → 应用 `8080` / `8443` | 执行测试站更新后 |

工作台在 Docker 内构建和运行，不启动宿主机 Vite、Node.js 常驻进程或 `systemd` 服务。测试站由[宿主机工具链](development.md#环境与启动)构建，服务运行在 Docker 内。

## 1. 必须先建工作树

`/pi/dev/Platform` 是本地 `main` 的参考目录。除只读检查和 Git 工作树管理外，仅允许从 `origin/main` [快进同步本地 main](../AGENTS.md#快进同步本地-main)。**禁止在主目录直接开发或合入任务分支**。即使最终要修改 `main`，也先从目标版本创建独立任务分支和工作树：

```bash
# 名称示例，按任务更换。先刷新远端引用，避免从过期版本创建工作树。
git -C /pi/dev/Platform fetch --no-tags origin main
name=customer-layout
mkdir -p /pi/dev/worktrees
git -C /pi/dev/Platform worktree add --no-track -b "$name" "/pi/dev/worktrees/$name" origin/main
cd "/pi/dev/worktrees/$name"
git status --short --branch
```

新工作树统一为 `/pi/dev/worktrees/<名称>`。目录名以英文字母、数字或下划线开头，其余只用英文字母、数字、点、下划线和连字符，不嵌套。后续命令和子任务都从这棵树执行。需要合入时按[分支合并约定](../AGENTS.md#分支合并)在本地合并、验证后推送到远程目标分支，不创建 GitHub 拉取请求，不强制重复检出 `main`，不复制回主目录。

## 2. 首次部署

宿主机需要 Bash、Git、Docker Engine、Docker Compose（支持 `!override`、`!reset` 和 `start --wait`）、`flock`、`ip`、`ss`、`jq`、`openssl`、`curl`，以及管理 Docker 和写 `/docker` 的权限。首次构建需能获取镜像和依赖。检查容器模板无需启动服务：

```bash
docker compose version
bash scripts/test-deploy/check-branches.sh
```

首次创建时，按本机约定设置专用宿主机 IPv4。工作台如需允许额外的浏览器来源，可同时设置 `PLATFORM_PREVIEW_CLIENT`（单个 IPv4）：

```bash
export PLATFORM_LISTEN_HOST="${HOST_IP:?请先设置宿主机地址}"
export PLATFORM_PREVIEW_CLIENT="${BROWSER_IP:-}"
```

**设计工作台和测试站**统一使用仓库的[入口白名单](../scripts/test-deploy/allowed-clients.env)：允许 `192.168.133.1`、`192.168.133.233`，另保留宿主机和容器回环访问以便冒烟和健康检查。工作台的附加地址不会替换上述地址。仅按实际连接来源匹配，不信任转发头，不放开整个网段。通过白名单后仍须正常登录。

`preview up` 和 `test up` 均刷新实例内的白名单与模板，`start` 只重启原容器。工作台由 Vite 检查，拒绝时直接断开连接（可能提示 `ERR_EMPTY_RESPONSE`），其内部应用不重复检查代理地址；测试站由应用在静态文件和转发头处理前检查，拒绝时返回 `403`。正式部署不使用该测试配置。

两种用途都同时提供 HTTP 和 HTTPS，不强制跳转。首次部署及原 HTTP 单端口实例首次升级均用 `up`；升级保留原地址、实例名、账号、数据库和文件卷。旧实例仍能查看、停止和销毁，先升级再执行 `start` 或 `seed`。

`up` 在实例目录为监听 IPv4 [生成自签证书](../scripts/test-deploy/tls.sh) `tls.crt` 和私钥 `tls.key`，权限 `0600`，仅只读挂入入口容器。工作台需要能把这两个文件交给容器内的 `node` 用户（UID 1000）。证书有效期一年，后续 `up` 复用，过期前七天内重新签发。浏览器默认不信任自签证书，使用前通过可信渠道核对该实例的证书指纹；只分发公钥证书，不分发私钥，不全局禁用证书校验。证书更新后重新核对。将实例目录和 HTTPS 根地址分别赋给 `ENV_DIR` 和 `HTTPS_URL` 后，可用 `curl --cacert "$ENV_DIR/tls.crt" "$HTTPS_URL/api/config"` 核验。

首次创建会询问内置测试管理员用户名及初始口令（输入口令不回显）。非交互操作通过外部环境注入 `PLATFORM_TEST_ADMIN_USERNAME`、`PLATFORM_TEST_ADMIN_PASSWORD`；用户名须与应用内置管理员一致，口令避开单引号、反斜杠和换行。不把凭据写进命令行、日志、仓库或 `VITE_*`。已有环境使用原配置，再次执行 `up` 不重置账号。

### 只预览前端

```bash
bash scripts/branch-env.sh preview up
```

打开输出地址，路径可沿用业务路由，例如 `/customers`、`/projects`、`/reports?section=service-tickets`。首次登录使用**工作台自己的测试账号和数据**，不会继承测试站登录或记录。需要立即查看有内容的示例，可直接打开：

- `/ui-showcase.html?view=fixture`：固定虚拟数据，不请求业务数据。
- `/ui-showcase.html?view=fixture&case=tickets&state=recovery`：工单表单和异常状态。

工作台只将本树的 `src/Platform.Web/ClientApp/src` 只读挂到 `/client/src`，不挂载宿主机依赖、其他工作树、环境目录或 Docker 套接字。普通样式和支持快速刷新的组件保存即更新；后端、依赖、插件、HTML、构建配置或 Compose 模板变化要等下次 `preview up` 才生效。开发模式使用本地字体，不代替正式截图和功能验收。

工作台扫描 HTML 和所有页面源文件，提前优化系统日志和登录验证所需的包。其他依赖、语言包或入口变化仍可能触发整页刷新，注意未保存的输入。排查白屏时核对 Vite 日志，区分文档重载与站内路由切换。

### 一键导入工作台业务数据

**仅限本工作树、当前分支已就绪的 `preview`。** 新建工作台或按[数据库与业务规则同步](deployment.md#数据库与业务规则同步)重建该库后，用 `preview up` 让当前应用初始化空库。`up`、`start` 都不自动清库或导入。确认应用与生成器版本匹配，且 `db`、`cache`、`app`、`vite` 均健康后，在工作树根目录执行：

```bash
bash scripts/branch-env.sh preview seed
```

[独立导入容器](../scripts/test-deploy/seed.yml)只接入本工作台的内部数据网络，写入本项目的 `db`。不启动测试站，不依赖宿主机 .NET，不把工具打进应用。没有 `test seed`，不得改连接、网络或绑定来导入其他库。

- [首次导入](../src/Platform.Workbench/Program.cs)要求业务为空、只有可用的内置管理员、组织和审批配置仍处于初始状态。不符合时拒绝写入，不绕过保护。整批写入同一事务，提交前失败回滚。
- 已有导入标记时直接跳过，不覆盖人工修改，也不补回已删记录。**跳过不是更新，样例不是备份。** 重新生成的编号、日期和标识符可能变化，不能恢复人工录入或附件。
- 先看输出是导入计数还是跳过提示，再核对[接口冒烟](deployment.md#远程浏览器验收环境)和库内样例，刷新已打开的页面。后续冒烟失败不会撤销已提交的数据。

可从 `/reports`、`/customers`、`/channels`、`/projects` 和 `/marketing` 查看以下样例，固定组件展示页不读取这些数据：

- 保留内置管理员的登录名和密码，新增 7 位普通成员。管理员与成员分入行业客户组、渠道交付组，每组 4 人；账号登记日按当年元旦设置，以便查看本年汇报。新增成员没有预设密码；要以其身份登录，在「管理 → 用户管理」对相应账号重置密码。联系方式为虚构资料，不作投递用途。
- 5 家客户共 20 位联系人，5 家渠道共 15 位独立联系人，10 条客户渠道关联。每家内置渠道都关联两家客户且已有联系人，适合核对[客户解除关联时的引用保护](business/customers.md#关联渠道)；验证可正常解除时，另建只关联到一个客户、未被其他记录引用的渠道。
- 客户跟进中的「商机来源」覆盖仅客户联系人、仅关联渠道和混选。混选样例同时选择两家渠道，一家选两位联系人，另一家选一位。「关键人突破」只选本客户联系人。均按选择顺序保存快照，不生成独立的渠道跟进。
- 以北京时间导入日期为随机种子，从当年 1 月起每月增加 10 个商机、8 张工单，另有近期业务、产品线、工单处理记录和线索。项目金额为 4.8 万至 56.8 万元，按类型走标准或简化流程，报价审批在引导采购阶段办理。除 1 个待录入项目外，可对照查看未完结和已完结项目的 C631S 分析。
- 新建和线索转入的项目都至少关联 1 位本客户联系人，渠道可不选，只能从该客户已关联的渠道中选择。样例按生成顺序每 6 个项目覆盖 1、2 位联系人与 0、1、2 家渠道的全部组合。两类标识分别去重，联系人姓名、渠道全称按对应标识顺序保存快照；未选渠道时，渠道标识和名称均为空数组。
- 每条项目跟进至少选择一位项目已关联的客户联系人或一家项目已关联的渠道。每家所选渠道都要选择本渠道的一位或多位有效联系人。样例覆盖仅客户、仅渠道和双方共同跟进，包括一次选择多家渠道、每家多位联系人的情形。按项目关联顺序、渠道内联系人建档顺序保存标识、姓名及渠道全称快照，未选的一侧保存空数组 `[]`。
- 年季月周计划按跨年周的周一归属补齐上级计划。[各周期计划](business/marketing-plans.md#计划填写与统计)均安排项目推进、单人及多人关键人突破，早于客户和项目建档的跨年上级周期不引用未来资料。年、季、月分别设置业绩金额和商机金额，不生成商机明细。周计划样例按月业绩目标及当月天数折算七天的业绩目标，另含客户商机明细。赢单样例含最终审批含税报价与商机金额不同的项目，便于核对两种统计。日报周报引用本人计划及历史目标。计划按期初建档，初始化不代替用户完结。项目创建、推进、完结事件记录结构化阶段，供[本人复盘](business/marketing-plans.md#完结复盘)核对期末结果。

业务规则或表结构变化时，须在同一变更中更新[生成器](../src/Platform.Workbench/)的相关样例及[导入检查](../scripts/test-deploy/check-seed.sh)，无效输入只用于拒绝路径。修改导入逻辑时，按[验证阶段](verification.md#验证选择与执行时机)执行 `bash scripts/test-deploy/check-branches.sh` 和 `bash scripts/test-deploy/check-seed.sh`。后者在不发布端口的临时容器中验证空库导入、非空保护、末批失败回滚和重复执行。脚本核对客户跟进、项目及项目跟进的关联归属和快照顺序，并检查项目关联组合与数量、跟进对象组合、项目流程、分析及业务文案。检查结束后清理临时资源，不向目标库导入。

### 只部署测试站

```bash
fnm exec --using="$(<.node-version)" -- bash scripts/branch-env.sh test up
```

`test up` 向本工作树的 [deploy.sh](../scripts/deploy.sh) 显式传入绑定的 `--env-dir`，按[常规更新](deployment.md#常规更新)保留部署记录与[应用回退](deployment.md#独立测试环境应用回退)能力。更新不会创建工作台或复制其数据。

## 3. 分配和隔离规则

- [分支入口](../scripts/branch-env.sh)按**工作树绝对路径、分支原名、用途**核对绑定。主目录、分离头指针、直接检出的 `main`、其他工作树的同分支实例都会被拦截。同一分支的两个用途也使用不同实例。
- 两种用途共用两组独立的宿主机端口：HTTP 从 `63001` 到 `65535`（`PLATFORM_PORT`），HTTPS 从 `8441` 到 `63000`（`PLATFORM_HTTPS_PORT`）。脚本持有同一分配锁，分别按升序跳过监听端口、运行中或已停止容器的映射以及实例目录和 `.env` 中的预留，写入绑定后才释放锁。启动前再次核对两个端口，任何一个被抢占均保留原绑定并报错，不挤占、不自动切换数据卷。见[端口检查](../scripts/test-deploy/ports.sh)。
- 例如两组端口均为空时，先创建工作台得到 `63001` 和 `8441`，再建测试站得到 `63002` 和 `8442`。停止不会释放端口预留，销毁才释放。两组独立分配，不能从一个端口推算另一个。
- 实例目录为 `/docker/Platform-<规范化分支名>-<test或preview>-<HTTP端口>`，包含 `worktree`、`branch`、Compose 文件及权限 `0600` 的 `.env`、`smoke.env`。每个实例独立生成数据库口令和应用密钥，独立命名 Compose 项目、镜像、容器、网络、数据库卷和文件卷。Redis 使用独立临时存储。不要提交运行目录。
- [基础模板](../scripts/test-deploy/compose.yml)与[工作台覆盖模板](../scripts/test-deploy/preview.yml)组合：工作台撤销应用端口发布，只有 Vite 对外；`/api`、`/assets`、`/hub` 等固定转给本项目 `app:8080`。数据库和缓存在内部数据网络，Vite 不加入数据网络。[构建镜像](../scripts/test-deploy/preview.Dockerfile)使用工作树声明的 Node.js、pnpm 和 .NET SDK 版本。工作台仅在 Debug 发布时跳过重复打包前端。
- 浏览器 Cookie 不按端口隔离，因此登录和防伪 Cookie 均带实例名。多实例登录时这些 Cookie 会一起发出，工作台 Vite 的请求头上限与后端默认值对齐为 32 KiB，避免携带防伪令牌的写入请求先被代理以 431 拒绝。业务页的写操作会真实修改**当前实例**，不要将开发服务公开到互联网。宿主机只发布到指定地址；容器内部的通配监听不代表宿主机所有网卡开放。

## 4. 查看、停止、恢复与验收

```bash
bash scripts/branch-env.sh preview status
bash scripts/branch-env.sh preview stop
bash scripts/branch-env.sh preview start
```

把 `preview` 换成 `test` 即可管理测试站；测试站 `start` 和 `up` 用上文 `fnm exec` 前缀。`stop` 保留容器、配置、数据库和文件卷；`start` 只启动原容器，不打包新代码。更新镜像或缺少容器时使用 `up`。

1. `status` 查看地址及健康状态。工作台应有四个服务、测试站三个，每套只由入口容器公布 HTTP 和 HTTPS 两个端口。首次构建慢于后续热更新。按需执行 `docker logs --tail 50 <实例名>-vite` 或查看 `-app` 日志，勿输出包含秘密的完整环境配置。
2. 脚本通过实例证书校验 HTTPS 入口的 `/api/config`，`smoke.env` 保留原 HTTP 地址。`test up` 固定用 `api` 模式部署；`test start` 和工作台的 `up`、`start`、`seed` 直接做接口冒烟。工作台不把口令挂入 Vite。按[入口和报告](deployment.md#远程浏览器验收环境)核对管理员登录、身份和业务读取，不能据此报告页面通过。
3. 另用浏览器检查登录、目标页面、接口和工作台热更新。若同时有测试站，确认工作台样式变化不影响测试站，两个站点的会话和数据互不串用。若页面连不上，先核对机器地址、浏览器来源地址、端口、服务健康和当前工作树。不要用其他环境的接口地址临时顶替。

## 5. 彻底销毁指定实例

**销毁测试站或实时设计工作台时，默认不备份，也不保留该实例的部署记录和专项备份。** 只有用户明确要求备份时，才按指定范围将资料保存到实例目录之外，核验成功后再销毁。若只是暂时不用，请执行 `stop`。

销毁会删除该实例的容器、网络、数据库和文件卷、专用镜像标签、配置、证书、私钥及凭据，并释放两个端口。必须先看 `status`，将输出首列的完整实例名传给 `destroy` 确认。以下只演示操作一种用途：

```bash
kind=preview  # 要销毁测试站时改为 test，再单独核对实例名
bash scripts/branch-env.sh "$kind" status
read -rp '确认销毁的完整实例名：' instance
bash scripts/branch-env.sh "$kind" destroy "$instance"
```

脚本核对工作树、分支、用途、实例名和有效 Compose 配置，只对目标项目执行 `down --volumes`。如果实例有 `deployments/`，当前脚本会将其移到 `/docker/.history-<实例名>.<随机后缀>`，不会自动备份数据库或文件卷。

销毁成功后，若脚本输出了历史目录，核对实例名和完整路径，删除本次生成的目录并确认已清理。不要用通配符批量删除其他历史目录，也不要清理全机共享的 Docker 基础镜像和构建缓存。此时 `status` 应提示尚未创建，其他实例仍可用。重新 `up` 将初始化新数据库并重新分配端口。

移除工作树前，先分别处理这棵树已有的两种环境，确认提交和推送状态，最后从工作树外执行 `git worktree remove`。不要在运行中的工作树切分支或移动目录。旧版宿主机服务 `platform-main-preview` 如仍存在，先核对归属并用 `systemctl disable --now platform-main-preview` 停用；不迁移其指向的测试站数据，不删除旧测试站。新环境不需要任何该服务的文件。
