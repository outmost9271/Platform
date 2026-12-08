# Platform 前端设计入口

项目是内部业务工作台：**中性色承载信息，主题色强调操作，优先以留白和表面色差分层**。工作台正文直接铺在主表面，不给每块内容重复套圆角、描边和阴影。内容页、认证页、后台工作台使用各自页面壳，不互抄布局。

## 按任务阅读

| 任务 | 权威文档 |
| --- | --- |
| 配色、主题、字体、间距、断点 | [设计基础](docs/design/foundations.md) |
| 找已有控件、确认适用边界 | [组件索引与交互契约](docs/design/components.md)、[基础控件盘点与迁移](docs/design/control-inventory.md) |
| 列表、双栏、表单、导航的组合方式 | [页面模式](docs/design/patterns.md) |
| 日夜、窄屏、键盘、浮层和滚动验收 | [设计验收](docs/design/verification.md) |
| 查真实组件示例、比较截图、检查复用边界 | [组件展示与视觉回归](docs/design/visual-regression.md) |
| 权限、日期计算、校验及保存规则 | [业务文档入口](docs/architecture.md#业务模块) |
| 服务工单 | [设计开发总方案](docs/design/service-ticket-redesign.md)、[业务规则](docs/business/service-tickets.md) |

## 修改前的约定

- 先查现有组件与实际用例，再写界面；复用优先于复制。
- 使用 Mantine 主题、现有 CSS Modules 和共享组件。局部业务样式不自动成为全站变量。
- 通用视觉/交互与业务规则分开记录；组件文档描述交互状态，业务文档决定状态何时成立。
- 已有界面不是自动认可的标准。明确的场景差异保留；遗漏统一和同义不同表现应修正。共享层实施范围见[第二批决策](docs/design/shared-ui-decisions.md)。
- 当前默认主题为日间；保存过的用户选择可覆盖。日间、夜间及自定义品牌色均属支持范围；涉及颜色、主题或共享视觉的修改覆盖这些场景，其他局部修改按设计验收选择相关范围。
- 本入口和 `docs/` 随当前工作树代码维护，不再引用其他分支目录或从仓库外覆盖。维护方式见[文档维护约定](docs/documentation.md)。

文档治理以 `9335fb9` 为起点；共享层范围见[第二批决策](docs/design/shared-ui-decisions.md)，展示页、复用门禁和候选截图见[第三批指南](docs/design/visual-regression.md)。候选基线尚待负责人确认，不表示所有现有外观已被认可，也不表示全部业务页面已有视觉覆盖。
