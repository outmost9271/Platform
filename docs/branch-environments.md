# 分支环境与实时设计工作台

[开发指南](development.md) · [测试站部署与回退](deployment.md) · [组件展示与视觉回归](design/visual-regression.md)

只想看样式时用 `preview`，需要业务资料时可[一键导入工作台业务数据](#一键导入工作台业务数据)，需要验收打包后的应用时用 `test`。**两者按需创建，互不依赖。** 纯文档修改不部署。脚本会输出实例名、访问地址和环境目录，不要猜端口。

| 用途 | Docker 容器 | 宿主机唯一入口 | 什么时候看到改动 |
| --- | --- | --- | --- |
| `preview` 实时设计工作台 | Vite、独立应用、PostgreSQL、Redis | 自动分配的端口 → Vite `63000` | 前端 `src/` 保存即更新，包括未提交修改 |
| `test` 分支测试站 | 带已构建前端的应用、PostgreSQL、Redis | 另一个自动分配的端口 → 应用 `8080` | 执行测试站更新后 |

工作台的前后端构建和运行全部在 Docker 内完成，不启动宿主机 Vite、Node.js 常驻进程或 `systemd` 服务。测试站沿用[原有部署流程](deployment.md#常规更新)，由宿主机工具链构建，服务运行在 Docker 内。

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

首次创建时，按本机约定设置专用宿主机 IPv4；工作台另需浏览器所在机器的 IPv4。以下用变量表示，实际地址和测试账号由仓库外的本机约定提供：

```bash
export PLATFORM_LISTEN_HOST="${HOST_IP:?请先设置宿主机地址}"
export PLATFORM_PREVIEW_CLIENT="${BROWSER_IP:?请先设置浏览器所在机器地址}"
```

首次创建会询问内置测试管理员用户名及初始口令（输入口令不回显）。非交互操作通过外部环境注入 `PLATFORM_TEST_ADMIN_USERNAME`、`PLATFORM_TEST_ADMIN_PASSWORD`；用户名须与应用内置管理员一致，口令避开单引号、反斜杠和换行。不把凭据写进命令行、日志、仓库或 `VITE_*`。已有环境使用原配置，再次执行 `up` 不重置账号。

### 只预览前端

```bash
bash scripts/branch-env.sh preview up
```

打开输出地址，路径可沿用业务路由，例如 `/customers`、`/projects`、`/reports?section=service-tickets`。首次登录使用**工作台自己的测试账号和数据**，不会继承测试站登录或记录。需要立即查看有内容的示例，可直接打开：

- `/ui-showcase.html?view=fixture`：固定虚拟数据，不请求业务数据。
- `/ui-showcase.html?view=fixture&case=tickets&state=recovery`：工单表单和异常状态。

工作台从 HTML 和所有页面源文件扫描依赖，提前优化系统日志和登录验证所需的包，避免第一次打开这些页面时因发现新依赖整页刷新。其他依赖变化仍可能触发重新优化，排查白屏时核对 Vite 日志并区分文档重载与站内路由切换。

普通样式和支持快速刷新的组件保存后自动更新，不用重复执行 `up`。语言包、入口或部分模块变化可能整页刷新，注意未保存的输入。仅将本工作树的 `src/Platform.Web/ClientApp/src` 只读挂到 `/client/src`，不挂载宿主机依赖、其他工作树、环境目录或 Docker 套接字。后端、依赖、插件、HTML、构建配置、Compose 模板变化时重新执行 `preview up`。开发模式使用本地字体，不代替正式截图和功能验收。

### 一键导入工作台业务数据

后端业务规则或数据库结构变化时，必须在同一变更中更新[内置数据生成器](../src/Platform.Workbench/)的相关样例及[导入检查](../scripts/test-deploy/check-seed.sh)，确保必填字段、关联关系和业务流程符合新规则。无效输入只用作拒绝路径的测试，不写入正常样例。

工作台首次需要业务数据或按[数据库与业务规则同步](deployment.md#数据库与业务规则同步)重建后，先执行 `preview up` 初始化空库，再在当前工作树根目录执行：

```bash
bash scripts/branch-env.sh preview seed
```

- 仅限已就绪的 `preview`。使用[独立导入容器](../scripts/test-deploy/seed.yml)写入本工作台数据库，不启动测试站、不需要宿主机安装 .NET，也不把导入工具打进应用。普通 `up`、`start` 均不自动导入。结束后检查管理员登录和业务读取，刷新已打开的页面。
- 保留内置管理员的登录名和密码，新增 7 位普通成员。管理员与成员分入行业客户组、渠道交付组，每组 4 人；账号登记日按当年元旦设置，以便查看本年汇报。新增成员没有预设密码；要以其身份登录，在「管理 → 用户管理」对相应账号重置密码。联系方式为虚构资料，不作投递用途。
- [生成器](../src/Platform.Workbench/Program.cs)以北京时间导入日期为随机种子，从当年 1 月起生成 5 家客户、各自的联系人和独立跟进、5 家渠道及跟进、产品线、工单及处理记录、线索、各阶段项目、报价审批、年季月周计划和日报周报。每月增加 10 个商机、8 张工单，另有近期业务；单个项目金额在 4.8 万至 56.8 万元之间。跨年周按周一归属补齐上级计划。可从 `/reports`、`/customers`、`/channels`、`/projects` 和 `/marketing` 查看，固定组件展示页不读取这些数据。
- 5 家客户共 20 位联系人，5 家渠道共 15 位独立联系人，客户与渠道有 10 条关联。客户跟进中的「商机来源」选用已关联渠道，「关键联系人突破」选用本客户联系人，均包含按选择顺序保存的多对象快照。项目类型决定标准或简化流程；报价审批在引导采购阶段办理。除 1 个待录入项目外，可对照查看未完结和已完结项目的 C631S 分析。周计划引用项目及对应渠道，日报周报按本人历史目标连续引用。
- 首次只接受业务为空、组织和审批配置仍为初始状态的工作台。整批在一个事务中写入，失败回滚；已成功导入时重复执行会跳过，不覆盖人工修改，也不补回手工删除的记录。**跳过不代表样例已更新。** 对[授权范围内的库](deployment.md#数据库与业务规则同步)，直接修正不符合新规则的记录，或重建该库后重新导入，不绕过非空库保护。重新生成后编号、日期和标识符可能变化。**这不是备份**，不会恢复导入后的人工录入或附件。
- 修改导入逻辑时运行 `bash scripts/test-deploy/check-branches.sh` 和 `bash scripts/test-deploy/check-seed.sh`。后者在无对外端口的临时容器中验证空库导入、非空库保护、末批失败回滚、重复执行、联系人和渠道快照、项目流程与分析及业务文案，结束后删除临时资源。

### 只部署测试站

```bash
fnm exec --using="$(<.node-version)" -- bash scripts/branch-env.sh test up
```

只在需要验证已构建应用时执行。入口会显式传入绑定的 `--env-dir`，按工作树版本调用 [deploy.sh](../scripts/deploy.sh)，保留部署记录与应用回退能力。测试站需另准备[开发工具链](development.md#环境与启动)。测试站更新不会将工作台数据复制过来，也不会顺带创建工作台。

## 3. 分配和隔离规则

- [分支入口](../scripts/branch-env.sh)按**工作树绝对路径、分支原名、用途**核对绑定。主目录、分离头指针、直接检出的 `main`、其他工作树的同分支实例都会被拦截。同一分支的两个用途也使用不同实例。
- 两种用途共用 `63001` 至 `65535` 的宿主机端口池。智能体执行脚本即可，无需人工挑选。创建时持有本机分配锁，按升序跳过监听端口、运行中或已停止容器的映射，以及已保留实例目录的端口；启动前再次核对。端口已被其他进程抢占时保留原绑定并报错，不挤占、不自动切换数据卷。见[端口检查](../scripts/test-deploy/ports.sh)。
- 例如端口池为空时，先创建工作台得到 `63001`，再建同分支测试站得到 `63002`。停止不会释放端口预留，销毁才释放。旧实例仍可保留其原端口，不作为新工作台的后端。
- 实例目录为 `/docker/Platform-<规范化分支名>-<test或preview>-<端口>`，包含 `worktree`、`branch`、Compose 文件及权限 `0600` 的 `.env`、`smoke.env`。每个实例独立生成数据库口令和应用密钥，独立命名 Compose 项目、镜像、容器、网络、数据库卷和文件卷。Redis 使用独立临时存储。不要提交运行目录。
- [基础模板](../scripts/test-deploy/compose.yml)与[工作台覆盖模板](../scripts/test-deploy/preview.yml)组合：工作台撤销应用端口发布，只有 Vite 对外；`/api`、`/assets`、`/hub` 等固定转给本项目 `app:8080`。数据库和缓存在内部数据网络，Vite 不加入数据网络。[构建镜像](../scripts/test-deploy/preview.Dockerfile)使用工作树声明的 Node.js、pnpm 和 .NET SDK 版本。工作台仅在 Debug 发布时跳过重复打包前端。
- 浏览器 Cookie 不按端口隔离，因此登录和防伪 Cookie 均带实例名。多实例登录时这些 Cookie 会一起发出，工作台 Vite 的请求头上限与后端默认值对齐为 32 KiB，避免携带防伪令牌的写入请求先被代理以 431 拒绝。业务页的写操作会真实修改**当前实例**，不要将开发服务公开到互联网。宿主机只发布到指定地址；容器内部的通配监听不代表宿主机所有网卡开放。

## 4. 查看、停止、恢复与验收

```bash
bash scripts/branch-env.sh preview status
bash scripts/branch-env.sh preview stop
bash scripts/branch-env.sh preview start
```

把 `preview` 换成 `test` 即可管理测试站；测试站 `start` 和 `up` 用上文 `fnm exec` 前缀。`stop` 保留容器、配置、数据库和文件卷；`start` 只启动原容器，不打包新代码。更新镜像或缺少容器时使用 `up`。

1. `status` 查看地址及健康状态。工作台应有四个服务、测试站三个，每套只公布一个端口。首次构建慢于后续热更新。按需执行 `docker logs --tail 50 <实例名>-vite` 或查看 `-app` 日志，勿输出包含秘密的完整环境配置。
2. `up` 和 `start` 检查容器健康、实际管理员登录、身份和业务读取。工作台另从宿主机核对代理，并用一次性容器执行登录冒烟，不把口令挂入 Vite。结果保存在实例的 `deployments/` 内；接口冒烟不等于浏览器通过。
3. 打开目标页面，核对渲染、登录、接口、热更新。若同时有测试站，在工作台调整样式，确认测试站保持旧版；切换两个站点，确认会话和数据不串用。若页面连不上，先核对机器地址、浏览器来源地址、端口、服务健康和当前工作树。不要用其他环境的接口地址临时顶替。

## 5. 彻底销毁指定实例

**销毁测试站或实时设计工作台时，默认不备份，也不保留该实例的部署记录和专项备份。** 只有用户明确要求备份时，才按指定范围将资料保存到实例目录之外，核验成功后再销毁。若只是暂时不用，请执行 `stop`。

销毁会删除该实例的容器、网络、数据库和文件卷、专用镜像标签、配置及凭据。必须先看 `status`，将输出首列的完整实例名传给 `destroy` 确认。以下只演示操作一种用途：

```bash
kind=preview  # 要销毁测试站时改为 test，再单独核对实例名
bash scripts/branch-env.sh "$kind" status
read -rp '确认销毁的完整实例名：' instance
bash scripts/branch-env.sh "$kind" destroy "$instance"
```

脚本核对工作树、分支、用途、实例名和有效 Compose 配置，只对目标项目执行 `down --volumes`。如果实例有 `deployments/`，当前脚本会将其移到 `/docker/.history-<实例名>.<随机后缀>`，不会自动备份数据库或文件卷。

销毁成功后，若脚本输出了历史目录，核对实例名和完整路径，删除本次生成的目录并确认已清理。不要用通配符批量删除其他历史目录，也不要清理全机共享的 Docker 基础镜像和构建缓存。此时 `status` 应提示尚未创建，其他实例仍可用。重新 `up` 将初始化新数据库并重新分配端口。

移除工作树前，先分别处理这棵树已有的两种环境，确认提交和推送状态，最后从工作树外执行 `git worktree remove`。不要在运行中的工作树切分支或移动目录。旧版宿主机服务 `platform-main-preview` 如仍存在，先核对归属并用 `systemctl disable --now platform-main-preview` 停用；不迁移其指向的测试站数据，不删除旧测试站。新环境不需要任何该服务的文件。
