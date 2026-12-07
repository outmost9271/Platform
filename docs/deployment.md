# 部署与数据约定

[开发指南](development.md) · [统一验证与冒烟配置](verification.md) · [工单业务](business/service-tickets.md)

## 环境与脚本边界

[scripts/deploy.sh](../scripts/deploy.sh) 是**现有独立测试环境专用脚本**，不是通用生产部署工具。当前固定使用主机上的 `/docker/daily-and-weekly-reports/compose.yml` 及配套环境文件；应用源码始终来自脚本所在工作树。其他分支的测试实例不能直接套用此目标。

具体主机地址、测试账号及口令、工具运行环境在仓库外本机约定中维护；不在项目文档复制凭据。执行前确认当前工作树、部署目标和数据保留范围。纯文档变更无需部署。

当前该测试环境缺少 ImageSharp 构建许可证，因此脚本以 Debug 发布，容器环境仍是 Production。保留该实例独立登录 Cookie 名称：浏览器 Cookie 不按端口隔离，避免同一主机的其他实例覆盖会话。

## 常规更新

在对应工作树根目录、完成相关检查后，按本机环境约定运行：

```bash
fnm exec --using=26.14.0 -- bash scripts/deploy.sh
```

脚本读取仓库Node/pnpm版本，冻结安装依赖，持部署锁并在临时目录构建镜像；只更新应用容器，保留数据库、缓存容器及文件卷。不要把整库清空作为常规发布步骤。

首次使用第四阶段脚本时，在环境目录配置权限0600的 `smoke.env`，或通过 `YIIXCRM_SMOKE_ENV_FILE`/进程环境显式提供站点、用户名和口令，见[模板](../scripts/smoke.env.example)。默认独立环境文件路径为 `/docker/daily-and-weekly-reports/smoke.env`，不在仓库内复制实际口令。缺失冒烟配置会在发布和替换应用前失败。

## 工单专项重建

当前工单及跟进结构、逻辑约束变化允许丢弃工单历史，直接重建相关表，不增加旧字段兜底或迁移兼容分支。命令只适用于上述独立测试环境：

```bash
RESET_SERVICE_TICKETS=1 fnm exec --using=26.14.0 -- bash scripts/deploy.sh
```

仅重建 `ServiceTickets`、`FaultHandlingTickets`、`ServiceTicketFollowUps`，保留客户、联系人、产品线、日报周报及其他数据。普通界面调整使用常规命令。出现正式上线或数据保留要求时先重新评估迁移策略。

## 部署验收

- 容器健康、数据库与缓存连接、受影响页面可访问。
- 使用环境约定的管理员实际登录，验证独立 Cookie 未串会话。
- 检查浏览器脚本错误和失败请求，执行受影响模块关键操作；界面调整按[设计验收](design/verification.md)核对。
- 保留数据库更新后确认目标数据仍在；专项重建确认只影响约定表。

当前脚本在容器健康后自动调用统一入口的 `smoke`：实际登录、验证身份接口，读取客户/产品线/工单/汇报及后台用户接口，并打开页面检查标题、脚本和接口错误。默认检查全部范围，可用 `DEPLOY_SMOKE_SCOPE` 显式缩小到对应模块。

结果保存在 `.artifacts/verification/`，失败返回非零；不自动清库、修改密码或掩盖失败。冒烟只读取业务数据，不代表写入、并发、权限及全部交互已覆盖，这些仍由独立回归验证。

## 镜像与持续集成

镜像工作流使用 `GHCR_PACKAGE: platform/yiixcrm`，Docker Hub目标为 `outmost9271/yiixcrm`，不自动迁移旧路径镜像。持续集成的 Release 构建依赖许可证密钥，与本机 Debug 测试流程区分。

依赖更新已转向 `main`，保留面板审批并关闭自动合并；Node/pnpm共用声明，浏览器工具链与候选截图更新仍需人工评审。详细范围见[统一验证指南](verification.md)。
