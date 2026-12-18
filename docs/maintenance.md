# 维护状态与剩余事项

只记录当前状态、关闭依据和待决事项，不在这里定义业务、设计或发布规则。不同阶段的[验证记录](archive/verification-history.md)不能当成本次结果。

## 需要负责人处理

- **G01 发布闭环：** 已实现并完成本地隔离演练。[远端核验](archive/verification-history.md#远端核验记录)只证明缺少配置会拦截发布，成功发布仍待验证。配置有效许可证和 Docker Hub 凭据后，按[发布门禁](deployment.md#镜像发布门禁)核对仓库权限、Release 和多架构候选验证结果，包括原生 arm64。
- **G02 主按钮与选中态：** 已实现[对比度策略](design/foundations.md#表面颜色与主题)，旧版浏览器和截图检查不代替负责人审核。请核对共享按钮和自定义品牌下拉选中态，记录审核范围与意见后再更新[基线清单](../src/Platform.Web/ClientApp/tests/ui/baselines/manifest.json)。
- **桌面视口：** 已统一入口限制并移除手机布局。[视口与恢复验收](design/verification.md#全站视口验收)和[候选截图审核](design/visual-regression.md#当前候选基线)是不同事项，后者仍待确认。

## 业务边界待确认

以下只列问题，不改变现行实现、授权或开发范围。

- [日报周报](business/reports.md#范围与权限)：有效登录用户当前可阅读其他作者的报告，是否长期沿用这一阅读范围？与作者写权限分开确认。
- [报价审批](business/projects.md#权限)：若当前节点的审批账号被永久删除，先核实删除保护，再决定是否需要补充阻止删除或恢复流程；不假定已有转交能力。
- [市场计划](business/marketing-plans.md#计划看板与查看范围)：没有访问权限时，是否保留可见的导航入口和权限提示？入口是否可见不改变接口鉴权。

## 已完成与暂缓

| 事项 | 状态及依据 |
| --- | --- |
| G05 轻量测试 | [定向检查](verification.md#验证入口)及零匹配失败已实现。 |
| G06 同名断点 | [共享来源](../src/Platform.Web/ClientApp/src/shared/theme/breakpoints.ts)已统一通用档位，汇报双栏阈值单独命名。详见[视口规则](design/foundations.md#全站视口规则)。 |
| G07 文档治理 | [文档门禁](verification.md#文档门禁)已统一检查相对链接和标题锚点，发布复用同一入口；[远端通过记录](archive/verification-history.md#远端核验记录)对应当时提交。 |
| G08 既有警告 | 联系人正则、跟进回调事件边界、用户分页成功回调及删除后回退页刷新三项已修复，修复时全量代码检查零警告。保留 `--deny-warnings`。 |
| G03、G04、G09 | 按负责人要求暂缓汇报分页与容量优化、接口契约全面改造和权限扩展，保留现有业务行为。 |
