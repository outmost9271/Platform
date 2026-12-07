# 仓库约定

## 前端设计

新增或调整前端界面前，先阅读 [前端设计风格](frontend-design-style.md)，沿用项目现有的布局、日夜主题、组件样式和交互约定。

## 提交前同步规范文档

每次提交前，先将本文件所在目录中的 `AGENTS.md` 和 `frontend-design-style.md` 复制到本次提交所在的 worktree 仓库根目录，覆盖同名文件，并将同步产生的变更一并纳入本次提交。

## 提交说明

提交标题用一句话概括本次的主要目的；正文简要说明为什么改、改了哪些关键内容。涉及多个方面时，用短条目分别说明。写到读者不看差异也能理解改动意图和范围即可，不逐文件罗列，也不堆砌实现细节。

## 数据库（正式上线前）

当前处于快速迭代阶段，允许通过重建开发或测试数据库应用结构变更，不要求保留旧数据。开发和审查以新建数据库能否正确初始化并支持当前功能为准；缺少旧库迁移脚本不作为合并阻塞项。此约定不豁免数据完整性和并发一致性要求。

正式上线或出现数据保留要求时，重新评估迁移策略。

## `roles-and-permissions` 部署

本分支的测试部署固定使用 `/docker/roles-and-permissions/compose.yml`，后台入口为 <http://192.168.111.133:8081/admin/users>。后续更新部署到同一环境，常规更新只重建应用容器，保留数据库和文件卷；只有明确要求重置时才清空数据。部署后检查容器健康状态和受影响的页面。

## `customer-management` 测试部署

本分支固定更新现有的 `/docker/daily-and-weekly-reports/compose.yml` 环境，客户页面入口为 <http://192.168.111.133:8081/customers>。后续每次代码修改完成并通过相关检查后，直接在本 worktree 根目录运行 `fnm exec --using=26 -- bash scripts/deploy.sh`，无需另行确认。脚本始终从自身所在 worktree 构建，不使用其他分支的源码。常规更新只重建应用镜像并更新应用容器，保留数据库、缓存容器和文件卷；只有明确要求重置时才清空数据。部署后检查容器健康状态、受影响的页面以及下述测试管理员登录。构建使用 `Debug`，容器运行环境仍为 `Production`，并保留现有独立登录 Cookie 名称。

### 服务工单结构变更

当前服务工单无需兼容旧数据。涉及工单或跟进记录的数据结构、逻辑约束变化时，直接清空并重建服务工单相关表，不保留旧字段、历史数据兜底或迁移兼容分支。部署命令为 `RESET_SERVICE_TICKETS=1 fnm exec --using=26 -- bash scripts/deploy.sh`。该命令只重建 `ServiceTickets`、`FaultHandlingTickets`、`ServiceTicketFollowUps`，保留客户、联系人、独立产品线、日报周报及其他数据。普通界面修改仍使用常规部署命令，不重置数据。

## `daily-and-weekly-reports` 测试部署

当前缺少 `Platform.Web` 依赖的 ImageSharp 构建许可证，这套测试环境构建和部署应用时使用 `Debug` 编译模式（`dotnet publish -c Debug`），容器运行环境仍为 `Production`。取得有效许可证后可使用 `Release` 编译模式。

### 测试管理员账号

部署到 `/docker/daily-and-weekly-reports/compose.yml` 时，测试管理员 `xiaoshae` 的密码固定为 `Hunan@2026`。首次部署或明确重置数据库时，用该值初始化管理员；保留数据库更新时，部署后验证该账号可用此密码登录，必要时通过应用修改密码，不清空数据库。此约定仅适用于这套独立测试环境。
