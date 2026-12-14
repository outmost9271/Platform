# 浏览器端到端测试

推荐从工作树根目录使用统一入口：

```bash
# 已启用仓库.node-version；Pi本机加 fnm exec --using=26.14.0 -- 前缀
bash scripts/verify.sh browser
# 按业务模块：前端检查、后端模块测试及浏览器回归
bash scripts/verify.sh customers
bash scripts/verify.sh service-tickets
bash scripts/verify.sh reports
```

需要与 `src/global.json` 匹配的SDK、锁定Node/pnpm及Docker。默认Debug，显式Release需有效ImageSharp许可证。运行器始终从自身工作树发布，不使用其他分支源码。

每次运行创建唯一Compose项目、镜像和随机回环端口，自动设置浏览器测试地址及独立测试口令；不使用部署环境数据库或调用方已有的测试URL。成功、失败和正常中断清理本次容器及镜像标签。

日志、截图、追踪、服务日志及 `browser-environment.json` 在 `.artifacts/verification/<本次运行>/`。强制终止宿主进程时可能残留容器，按该文件的唯一项目名处理，不全局清理Docker或部署数据。

直接调用 `ClientApp` 的 `pnpm test:e2e` 仍可用于已知的独立测试环境，但不会替你构建和启动应用；统一入口不依赖默认18080端口。展示页的固定视觉回归是另一套无后端测试，见[视觉回归指南](../../docs/design/visual-regression.md)。

范围、参数、失败退出码和完整报告格式见[统一验证指南](../../docs/verification.md)。部署站点只运行单独的只读 `smoke`，不把会创建用户或业务记录的端到端用例指向部署环境。
