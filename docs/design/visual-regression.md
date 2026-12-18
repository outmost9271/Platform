# 组件展示、视觉回归与复用门禁

[设计入口](../../frontend-design-style.md) · [组件契约](components.md) · [设计验收](verification.md)

## 展示页

实时预览与固定场景均遵守[全站视口规则](foundations.md#全站视口规则)。视口宽度不足 `1366px` 时只显示统一提示，不能通过展示链接绕过限制；桌面组件对比和宽度提示的[交互验收](verification.md#全站视口验收)分开进行。

**先按[验证阶段](../verification.md#验证选择与执行时机)确定范围。** 日常看界面只用已有工作台，不另起服务或构建。下列命令仅在相应阶段允许且确有需要，或获明确授权时使用。命令在 `src/Platform.Web/ClientApp` 下执行，Node.js 取根目录 [.node-version](../../.node-version)，pnpm 取 [package.json](../../src/Platform.Web/ClientApp/package.json) 的 `packageManager`。

```bash
pnpm dev:ui
# 打开 http://127.0.0.1:63010/ui-showcase.html?view=fixture

pnpm build:ui
pnpm preview:ui
# 不接业务后端的固定场景：http://127.0.0.1:64010/ui-showcase.html?view=fixture
```

本机 Pi 从仓库根目录使用受控工具链，例如将 `pnpm dev:ui` 写成 `fnm exec --using="$(<.node-version)" -- bash scripts/with-toolchain.sh pnpm --dir src/Platform.Web/ClientApp dev:ui`。固定镜像对比另见[执行边界](#日常比较与显式更新)。

**实时预览**：同站点 `/ui-showcase.html` 默认展示组件，不嵌入业务页面。主题和品牌默认跟随业务，可仅在展示页切换。客户、联系人候选和列表按权限读取，空记录不补假数据。`?case=lists` 在展示区内演示客户整行直达详情、联系人弹窗及返回。`?case=calendars` 展示月份、日报、周报和工单日期控件；周报从业务当周开始，汇报日历状态及所选工单的跟进占用日期来自接口。

**实时页也有固定示例**：`?case=tickets` 始终使用 [TicketShowcase](../../src/Platform.Web/ClientApp/src/design-system/TicketShowcase.tsx) 的虚拟工单，不是实时工单列表。下拉校验、禁用和加载，日期格选中与角标，表单保存中、失败保留输入、弹窗日期浮层及各类反馈均可在本地演示，不写入业务数据。

**固定场景**：独立静态预览与截图回归显式传 `view=fixture`。生产组件和[主题定义](../../src/Platform.Web/ClientApp/src/shared/theme/ThemeDefinition.ts)不变，使用本地中文文案和虚拟数据，不访问业务接口。切换主题、品牌或分类会更新地址中的 `theme`、`brand`、`case`。`state` 指定初始示例；列表的「查看操作示例」会改写为 `state=actions`，表单内切换状态则不回写地址。`brand=custom` 时可用 `color=%23FFFFFF` 等六位色值覆盖样例：

```text
/ui-showcase.html?view=fixture&case=selects&theme=dark&brand=custom
/ui-showcase.html?view=fixture&case=forms&theme=light&state=saving
```

| 固定场景分类 | 覆盖范围 |
| --- | --- |
| 下拉 | 表单/工具栏、搜索、长选项、加载、错误、禁用及右侧对勾 |
| 日期 | 工单开始日期、工单跟进日期、日报单日、周报整周、角标、禁用与浮层；工单和日报使用固定日期演示未来日期限制 |
| 列表 | [业务数据表格](components.md#业务数据表格)的普通展示、整行点击与指标统计；长名称、详情弹窗、分页与登记状态。树形表另用独立状态展示 |
| 表单 | 普通、失败保留输入、提交中、弹窗与日期叠层 |
| 反馈 | 普通空态、紧凑说明、加载和区域错误；不把它们合成一个模板 |
| 工单 | `?view=fixture&case=tickets&state=list`（列表及筛选空态）、`state=detail`（详情、跟进和当前完结说明）、`state=recovery`（表单、占用日期、冲突及结果未知）；均仅使用虚拟数据 |

以下独立演示用于核对[共享入口](components.md#按用途选型)及交互，无需登录。

| 独立演示 | 展示入口 |
| --- | --- |
| 读取状态：首载、确认零条、复核时保留空结果 | `/ui-showcase.html?view=fixture&case=feedback&state=read` |
| 工具栏与树形选择：用产品分类树核对等高控件、搜索、暂选、取消、确认和焦点返回 | `/ui-showcase.html?view=fixture&case=selects&state=tree` |
| 同排字段：桌面工具栏与表单尺寸对齐、日期只调整触发框 | `/ui-showcase.html?view=fixture&case=selects&state=field-geometry` |
| 通用日期字段：日期上下界、状态角标、弹窗内浮层、月份日历跨年选择 | `/ui-showcase.html?view=fixture&case=calendars&state=field` |
| 行操作与表单：多项别名输入、删除确认、取消、禁用和原生提交 | `/ui-showcase.html?view=fixture&case=lists&state=actions` |
| 表单次操作：取消和原生提交之间的「保存并继续」，只重置示例输入，不发送请求 | `/ui-showcase.html?view=fixture&case=forms&state=continue` |
| 树形表：三级分类、开合、叶子占位、新增下级入口、整行链接和只读名称 | `/ui-showcase.html?view=fixture&case=lists&state=tree` |
| 侧栏与列表工作台：立即筛选、保留已有数据的重试、紧凑分页 | `/ui-showcase.html?view=fixture&case=lists&state=workspace` |

树形表不改变默认 `lists.png`，没有单独的候选截图。核对[首列交互](components.md#树形表首列)时，在日夜与自定义品牌下检查键盘焦点、左右方向键、Enter 和空格；点击新增只提示对应上级，点击有链接行的末列直接进入示例详情。触控时两个按钮均可见，按钮和链接的命中范围不重叠。

源码入口：[实时预览](../../src/Platform.Web/ClientApp/src/design-system/LiveShowcase.tsx)和[截图夹具](../../src/Platform.Web/ClientApp/src/design-system/Showcase.tsx)。固定场景的数据不是业务规则。

## 随业务发布与独立静态预览

默认应用构建将展示页发布到同站点的 `/ui-showcase.html`。展示页保留独立入口和资源目录 `showcase-assets/`，不加入业务导航。实时预览不绕过业务页面原有的登录或权限要求；固定场景不需要登录。展示页 HTML 每次访问重新验证缓存，带哈希的资源可以缓存。

`pnpm check:ui:production` 验证正常应用构建包含可独立打开的展示页、其专用资源和字体许可，并确认业务首页不引用展示资源。工作台、独立静态预览和打包页面共用[展示页入口](../../src/Platform.Web/ClientApp/ui-showcase.html)中的内联图标，不依赖站点的 `/favicon.ico`。

`pnpm build:ui` 仍通过[独立 Vite 配置](../../src/Platform.Web/ClientApp/vite.showcase.config.mts)输出 `build-ui/`，可用独立静态服务器提供 `/ui-showcase.html?view=fixture`，此模式无需后端。独立服务应对 HTML 重新验证缓存，不将缺失资源回退到业务首页。

## 当前候选基线

[视觉对比配置](../../src/Platform.Web/ClientApp/playwright.ui.config.ts)与[基线清单](../../src/Platform.Web/ClientApp/tests/ui/baselines/manifest.json)覆盖 **5 种桌面环境、59 张候选图**。全部仍为 `candidate-awaiting-owner-review`，通过比较不代表项目负责人已经认可设计。

| 环境 | 视口 | 共享场景 | 工单专项 | 合计 |
| --- | --- | ---: | ---: | ---: |
| `light-desktop` 默认日间 | 1366×900 | 10 | 3 | 13 |
| `dark-desktop` 默认夜间 | 1366×900 | 10 | 3 | 13 |
| `custom-light` 自定义日间 | 1366×900 | 10 | 3 | 13 |
| `custom-dark` 自定义夜间 | 1366×900 | 10 | 0 | 10 |
| `dark-short` 夜间矮窗口 | 1366×560 | 10 | 0 | 10 |
| 合计 | | 50 | 9 | 59 |

五种环境共用 `desktopMinWidth` 作为视口宽度。宽度不足时只检查提示和恢复，不对比业务界面。调整宽度时重点检查整页浮层截图的居中位置及按视口计算的工单详情内边距，不批量更新未变化的局部图。

迁移时另发现日间、夜间、紫色日间各两张日历旧图未反映已落地的单日选中范围和前景对比度。使用同一固定环境复现改动前的桌面呈现，确认上述 `calendars.png`、`calendar-open.png` 共 6 张与迁移后实际结果逐像素一致，才定向同步候选图。未改动日历业务或放宽容差。

- 工单专项为列表、详情和恢复三个场景。列表整行链接使用统一行底色与主名称高亮反馈，表格和时间轴使用中性主题表面。业务数据表格改造后，逐项对照旧图、实际图和差异图，仅更新 11 张候选图：五种环境的 `lists.png` 展示三种表格；三种工单环境的 `tickets-list.png` 移除操作列与箭头，调整列宽及隔行布局；`tickets-detail.png` 标题行从 36px 调整至 40px，与返回入口等高。其他 48 张及比较阈值不变，候选状态仍待负责人审核。业务浏览器测试另保存已填数据的真实页截图，不由展示页截图替代。主按钮计算样式对比度和日报日期交互检查不生成额外截图。
- 固定Playwright 1.56.1 noble镜像及摘要、Chromium、中文回退字体、语言、时区和设备比例；Lexend本地资产与许可见[字体说明](../../src/Platform.Web/ClientApp/src/design-system/fonts/README.md)。
- 固定虚拟数据和日期，截图等待字体，关闭动画和光标；每张最多容忍50个差异像素，像素阈值0.2，不通过大比例容差掩盖布局变化。
- 周报内嵌日期外观使用 [DateInputSurfaces.module.css](../../src/Platform.Web/ClientApp/src/shared/styles/DateInputSurfaces.module.css)，不依赖日报容器，不改变整周规则、日期限制和浮层挂载方式。

主按钮已在共享主题层按实际背景选择黑字或白字，正常及悬停分别计算，保留品牌底色；日夜及自定义浅深品牌均需检查计算样式。下拉与树形选择的选中底色及对勾已接入自定义品牌，默认品牌保留原色。候选基线的后续审核统一见[维护状态](../maintenance.md)，不把实现者检查写成负责人认可。

工单按表中三种代表环境复核 `tickets-list.png`、`tickets-detail.png` 和 `tickets-recovery.png`。列表与筛选空态不再套面板；核对问题等级在「日期」和状态之前、说明可换行，以及恢复提示。详情样例使用同一张已完结工单，核对横排摘要、多电话、当前结论与通栏时间轴，处理中工单的新增工作记录弹窗由业务浏览器用例另测；另检查编号与状态规格、图标中心、键盘复制、列表等级与说明及查看入口对齐。桌面窄容器内的工单重排由[业务交互用例](../../src/Platform.Web/ClientApp/tests/e2e/service-tickets.spec.ts)另行检查。

## 日常比较与显式更新

**固定镜像对比不属于日常轻量检查。** 先遵守[测试执行边界](../verification.md#日常界面改动的执行边界)，用户明确授权或对应阶段门禁要求时，才按受影响的环境和用例过滤。Linux/WSL 运行器挂载[仓库指定版本](../../.node-version)的受控 Node.js 二进制，不采用镜像内的默认版本。

```bash
# 获准后，例如只比较日间长选项
pnpm test:ui:container --project=light-desktop -g long-options
```

已处于相同固定镜像、工具链及浏览器环境中，可直接 `pnpm test:ui` 并沿用相同过滤条件。不带过滤条件将执行整套视觉回归。其他系统本地运行得到的字体或抗锯齿差异，不直接用于更新Linux基线。

变更流程：

1. 看实际差异、失败截图和交互测试，先判断是意外回归、遗漏统一还是明确设计变化。
2. 意外回归修代码；遗漏统一修改共享层并说明影响；明确差异保留，按场景扩展，而非复制新控件。
3. 确认设计变化后，在固定环境中**定向**更新，不运行无理由的全量接受：

   ```bash
   pnpm test:ui:container --project=light-desktop -g 长选项 --update-snapshots
   ```

4. 审查旧图、新图、差异图，确认关联主题和视口；重新运行不带更新参数的比较。设计取舍写入本目录文档，截图变化与源码一起评审。
5. 初始候选得到负责人确认后，更新清单审核状态及说明；如展示页提示随之调整，也应审查相应截图变化。

配置默认 `updateSnapshots: 'none'`，缺少基线或视觉差异超过规定容差时失败。持续集成禁止更新参数，不自动接受新图。报告和差异在 `playwright-report/ui`、`test-results/ui`，均为临时产物；只有 `tests/ui/baselines` 的基线图是版本化资产。

## 复用门禁

```bash
pnpm check:ui
```

[实现](../../src/Platform.Web/ClientApp/scripts/ui-boundary-rules.ts) 使用Babel AST解析脚本、PostCSS解析样式，检查：

- 桌面界面边界：检查手机专属组件路径、移动布局标识、菜单入口、低于准入宽度的视口上限规则及小屏混入样式。新场景不得另加手机专属样式或交互；桌面窄容器和矮窗口适配仍需保留。
- `shared/` 的本地传递依赖不得反向到业务模块、页面、应用装配或平台配置；其中 `shared/ui/` 还不得访问生成客户端和请求层。按[目录与依赖约定](../architecture.md#目录与依赖约定)检查旧目录回流、跨模块引用、未解析的本地导入和业务反向依赖路由。
- 解析项目路径别名、相对路径、重导出、静态字符串动态导入及CSS组合，不只匹配一行导入文本。
- JSX中直接使用原生 `Select/Modal/DatePickerInput/MonthPickerInput` 时，要求通过共享适配入口；导入别名、命名空间和原生控件重导出也受检查。
- 适配入口逐文件写在 `uiAdapters` 中并附理由，不全目录豁免。日期和月份的共享入口及调用方职责见[组件选型](components.md#按用途选型)。
- 扫描客户端 `src/` 中共享及模块内的样式，跨文件相同声明只提示核对，不自动合并、不直接阻塞。相同声明不是同一设计语义的充分证据。

这不是完整程序证明：运行时计算出的模块路径、任意值传递、所有相似样式与可访问性仍需要评审和浏览器验证。默认Mantine基础控件、业务插槽和有依据的局部差异不被一刀切禁止。

## 持续集成与限制

[独立UI工作流](../../.github/workflows/ui-regression.yml) 不依赖后端许可证或数据库，在固定镜像中运行类型、边界、单元、构建及截图检查，上传差异和可预览的静态展示包。现有前端任务也检查复用边界和展示页发布产物。

当前覆盖共享组件场景，不等于全部业务页面的视觉基线，也不替代原有API、权限、键盘、滚动和业务端到端测试。旧版验证范围见[历史执行记录](../verification.md#历史执行记录)，不作为当前视口方案的验收结果。

## 第三批历史执行记录

以下仅记录当时的环境与结果，不适用于上面的桌面对比计划。

- 类型检查、复用门禁与73项单元测试通过；正常应用、独立展示均构建成功，正常产物隔离检查通过。
- 固定镜像下生成70张候选图，随后以持续集成只比较模式重复通过70项视觉/交互检查；不依赖更新参数取得通过结果。
- 临时故障注入改变背景色时，截图比较按预期失败，原基线哈希保持不变；探针已移除。持续集成更新参数的保护也已实测。
- 独立测试环境53项相关业务浏览器回归通过；应用更新保留原数据，管理员实际登录与受影响日夜页面检查通过。
- 构建和检查仍保留原有许可证、弃用API及3条代码检查警告；不将本次记录描述为零警告或全量后台测试全绿。
- 初始基线保持候选审核状态，截图生成/检查不代表负责人已经认可所有设计取舍。
