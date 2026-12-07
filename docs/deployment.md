# 部署与数据约定

[开发指南](development.md) · [工单业务](business/service-tickets.md)

## 环境与脚本边界

[scripts/deploy.sh](../scripts/deploy.sh) 是**现有独立测试环境专用脚本**，不是通用生产部署工具。当前固定使用主机上的 `/docker/daily-and-weekly-reports/compose.yml` 及配套环境文件；应用源码始终来自脚本所在工作树。其他分支的测试实例不能直接套用此目标。

具体主机地址、测试账号及口令、工具运行环境在仓库外本机约定中维护；不在项目文档复制凭据。执行前确认当前工作树、部署目标和数据保留范围。纯文档变更无需部署。

当前该测试环境缺少 ImageSharp 构建许可证，因此脚本以 Debug 发布，容器环境仍是 Production。保留该实例独立登录 Cookie 名称：浏览器 Cookie 不按端口隔离，避免同一主机的其他实例覆盖会话。

## 常规更新

在对应工作树根目录、完成相关检查后，按本机环境约定运行：

```bash
fnm exec --using=26 -- bash scripts/deploy.sh
```

脚本持部署锁，临时目录构建镜像，只更新应用容器，保留数据库、缓存容器及文件卷。不要把整库清空作为常规发布步骤。

## 工单专项重建

当前工单及跟进结构、逻辑约束变化允许丢弃工单历史，直接重建相关表，不增加旧字段兜底或迁移兼容分支。命令只适用于上述独立测试环境：

```bash
RESET_SERVICE_TICKETS=1 fnm exec --using=26 -- bash scripts/deploy.sh
```

仅重建 `ServiceTickets`、`FaultHandlingTickets`、`ServiceTicketFollowUps`，保留客户、联系人、产品线、日报周报及其他数据。普通界面调整使用常规命令。出现正式上线或数据保留要求时先重新评估迁移策略。

## 部署验收

- 容器健康、数据库与缓存连接、受影响页面可访问。
- 使用环境约定的管理员实际登录，验证独立 Cookie 未串会话。
- 检查浏览器脚本错误和失败请求，执行受影响模块关键操作；界面调整按[设计验收](design/verification.md)核对。
- 保留数据库更新后确认目标数据仍在；专项重建确认只影响约定表。

**当前脚本只自动执行容器状态及部分页面HTTP检查，未自动完成管理员登录和业务交互验证。** 后两项仍需额外操作，不把页面返回成功等同于功能验收。

## 镜像与持续集成

镜像工作流使用 `GHCR_PACKAGE: platform/yiixcrm`，Docker Hub目标为 `outmost9271/yiixcrm`，不自动迁移旧路径镜像。持续集成的 Release 构建依赖许可证密钥，与本机 Debug 测试流程区分。

当前依赖更新配置仍面向 `work` 分支且开启自动合并，pnpm版本也未统一；这是待评估的流程配置，不在本轮文档治理中直接改变。
