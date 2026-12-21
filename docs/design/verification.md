# 设计验收

[返回设计入口](../../frontend-design-style.md) · [统一验证指南](../verification.md)

## 界面验收维度与按需选择

**以下是场景索引，不是执行清单。** 按[统一验证指南](../verification.md#验证选择与执行时机)确定阶段和范围。[日常界面改动](../verification.md#日常界面改动的执行边界)只看受影响的页面和状态，共享变化按布局选代表页面，不把所有维度交叉组合。

入口或布局规则变化对照[全站视口验收](#全站视口验收)。需要比较截图时只选相关[展示场景](visual-regression.md#日常比较与显式更新)；没有基线时核对实际页面，不用整套截图替代。

1. **复用**：说明采用的页面模式、共享组件和新增变体理由；不因业务不同复制相同视觉。
2. **主题**：主题、颜色及共享视觉变更覆盖日间、夜间和至少一个非绿色自定义品牌；检查默认/悬停/选中/焦点/禁用/提交状态，包含浮层和弱化文字。
3. **状态**：首载、同一查询复核、空结果、错误、未登录。慢请求不重复提交，不用全屏遮罩阻塞导航；按[提交契约](components.md#弹窗与提交状态)区分可恢复失败、冲突、失权和结果未知。
4. **键盘**：Tab、可见焦点、Enter、Escape；图标按钮有名称，下拉可键盘选择。暂选/取消/确认行为按组件契约执行。
5. **布局**：桌面检查长文本、分页、滚动条出现与消失；标题、导航和操作不重复，隐藏控件不参与键盘导航。
6. **浮层**：打开、叠加、关闭均不推动页面；背景正确锁滚动，只有顶层交互。拖动不覆盖侧栏，在桌面窄容器、矮窗口及桌面范围内缩放后仍可操作。
7. **边界**：空选填、清空、非法输入、选中后重开、搜索无结果。业务允许值按对应业务文档，不写入全站视觉规则。

## 全站视口验收

以下矩阵用于验证[全站视口规则](foundations.md#全站视口规则)本身，覆盖公共页面、业务工作台、后台、认证页、错误页和组件展示。仅调整工作台布局时，选最小桌面宽度和一个常用宽度核对代表页面；涉及高度或滚动再补矮窗口。未改宽度限制时，不逐个检查所有被拦截的宽度。

| 视口宽度（CSS 像素） | 预期 |
| --- | --- |
| 320、390、768、1024、1080、1200、1280、1365 | 仅原插图、标题“页面宽度不足”和说明“请使用更宽的设备浏览本页面”。无返回首页按钮、移动业务导航、其他页面内容或可操作控件。首次直达不挂载业务或展示内容，不触发其数据请求。 |
| 1366、1367、1440、1920、2560 | 正常桌面页面，原语言选择不变；带导航的页面只有一套 `65px` 侧栏。检查最小宽度和宽桌面内的窄容器，表格、行操作、表单和浮层不应导致整页横向溢出。 |

- **缩小与恢复**：首次宽度不足时保留原地址，拉宽至 `1366px` 后进入原目标页面。在桌面打开表单，填写但不提交，聚焦字段后缩至 `1365px`。确认原页面隐藏、暂停，弹窗和浮层不外露，鼠标和键盘均不能操作隐藏内容。反复缩小并恢复到 `1366px` 或更宽，核对原表单、输入与焦点；不要求刷新后恢复。
- **工作台页头与品牌**：[navigation.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/navigation.spec.ts) 的 `workspace-frame` 在日夜主题、最小桌面和宽桌面核对侧栏品牌唯一、模块主标题、选中标签及面板、工具栏起点和宽度。`partner-tabs` 核对往来单位入口、客户与渠道的顺序、键盘焦点以及刷新和后退时的选中状态。`brand-links` 另查认证页完整品牌和侧栏图标的原生链接、可访问名称及按 Enter 进入 `/reports`。
- **汇报**：默认字号下核对 `1366px` 起双栏（编辑在右），缩小到提示再恢复不丢输入，阅读与编辑切换互不干扰。
- **矮窗口**：另测 `1366×560`、`1440×560` 等桌面窗口。侧栏所有入口和底部工具应能滚动到达，弹窗末项、操作区、日历与下拉可用；汇报双栏低于 `44rem` 时检查正文滚动与提交按钮可达性。

## 共享弹窗验收

- 共享弹窗整体验收至少覆盖工单或客户、用户或角色，以及汇报放大编辑。对照页面字段，确认弹窗标题、正文及底部操作区共用表面，字段按作用域用底色；检查鼠标、键盘聚焦和对比边线，确认禁用、错误或独立下拉的选项状态仍清晰。紧凑确认和汇报内嵌日历保留各自的外观。
- 在桌面窄容器和矮窗口内使用多字段、长说明或多条电话，使弹窗正文产生滚动。检查键盘可到达最后一个字段和底部操作，操作区不遮住聚焦字段、最后一行或校验提示；确认背景保持锁定，关闭后恢复。
- 在 `1366×560` 的多电话、多邮箱联系人弹窗逐个切换焦点，检查添加后聚焦新项、删除后重排和重复项提示，在 `1366×640` 和 `1366×480` 的汇报放大弹窗打开单日和整周日历。检查字段及周日列的中心点实际命中对应输入或日期，而非仅比较页面总宽或元素是否存在。
- 检查保存、放弃、删除等叠层确认使用紧凑外观，危险操作仍可辨。先关闭最上层浮层或确认框，返回原表单后保留输入和可操作焦点；取消不触发写入。

## 渲染时序验收

正常动画下，从操作前采样到响应和退出动画结束。用节点变更观察器检查错误占位、旧标题和短暂卸载，用逐帧检查核对可见尺寸、选中项和焦点。固定截图仍用于保护最终外观，不用禁动画的截图代替时序验证。

- **查询**：首载快慢、同键空结果与非空结果复核、切组/筛选/翻页、故障重试、乱序返回。不得插入假零、假空态、过期范围操作或全页遮罩；受限数据失效必须撤下。按意图和完整范围计数，分别核对缩页、定时刷新、重新打开和回执恢复。
- **退场**：正常关闭、带搜索关闭、嵌套取消、快速重开、成功与失败。退场不闪骨架、不变业务标题，敏感内容立即清理。旧请求不得重置后来打开的窗口或用户正在编辑的字段。
- **导航**：比较首次、再次访问和硬刷新。侧栏、主区节点保持稳定；标签与面板同轮提交。确认焦点、历史滚动只按当前用户意图恢复；分别检查工作台首次依赖优化和真实构建，不能靠延迟或刷新整页掩盖问题。

## 列表、状态与提交验收

- 按[业务数据表格变体](components.md#业务数据表格)核对表头、隔行色、换行与列对齐。只读行无点击暗示；可点击行检查悬停、按下、键盘焦点和末列命中，无行内详情或操作列。树形表另查缩进、叶子占位、键盘开合及新增下级不误触详情。
- 按[页面层级](patterns.md#主页面嵌入式详情与弹窗)核对客户、审批直达详情和原路返回。联系人、线索、渠道及产品线从详情到编辑再放弃，同层切换不累加遮罩，最多两层窗口，仅顶层可操作；退出时恢复草稿或原记录焦点。
- 客户详情的关联渠道核对无权限隐藏、空值、搜索后连续选择、逐项移除、清空保存和重新打开。下拉展开时 Escape 先收起面板；可恢复的保存失败应保留选择，未保存退出需确认。移除被引用的渠道时，弹窗指出受阻渠道，原关联整批保留；重新选回受阻渠道后可以保存其他修改。长渠道名不能挤掉编辑入口。见 [linked-channels 场景](../../src/Platform.Web/ClientApp/tests/e2e/customer-modules.spec.ts)。
- 客户档案及看板的客户跟进检查类型必选、切换后清理原选择并保留正文、下拉键盘操作。「关键人突破」只允许选择本客户联系人，至少一位，可多选。突破结果不预选，漏选时提示必填；分别核对已达成和未达成的保存与回显，切换类型或保存并继续后不带入上次结果。「商机来源」检查仅选客户联系人、仅选关联渠道、混选、两类都未选以及多渠道分别单选、多选联系人。清空任一渠道的联系人时不能保存，移除再加不得串用或恢复原渠道联系人。在客户档案核对时间线和概览摘要按保存顺序回显客户联系人、渠道及对应联系人；无渠道权限时隐藏渠道及其联系人，仍可选择客户联系人。见 [customer-history](../../src/Platform.Web/ClientApp/tests/e2e/customer-modules.spec.ts) 和 [independent-targets](../../src/Platform.Web/ClientApp/tests/e2e/marketing-follow-ups.spec.ts)。
- 客户概览核对默认全部时间、同日自定义区间和取消选择；核对无项目权限时不显示项目或金额，空数据不展示虚假比例。按工单等级和状态查看明细，检查范围、全量计数、清除筛选及原路返回；日期与金额口径见[客户概览统计口径](../business/customers.md#客户概览统计口径)。
- 客户及项目从非首页进入详情，用返回链接和浏览器后退核对筛选、页码与滚动位置；末页失效时回到有效页。桌面窄容器内点线索任意列打开详情弹窗，关闭后焦点回到原记录。
- 按[建档弹窗](patterns.md#市场工作)核对新建、线索转换与编辑的初值、八项必填标记和首错定位。漏填或金额非正整数时阻止提交。联系人至少一位，渠道可留空，两者均可多选；核对更换客户清空两类选择、编辑回显和清空渠道、无渠道权限仍能建档且不显示渠道、失效选择不能提交。转入不沿用线索日期，编辑核对可选类型。创建后直达需求识别，检查七项输入的顺序、必填标记和待填数量，问因方值碍的括号说明在编辑与历史查看时均完整可见。部分保存不推进，阶段表单不要求日期。
- 在项目详情与看板的项目跟进中，核对只选客户联系人、只选渠道和混合多选；两类全空、任一家渠道未选人都不能保存。切换或移除渠道不串用人员，重新选择后不恢复已清除项。检查无渠道权限、无有效候选、项目详情保存后历史及看板保存并继续仅保留客户和日期。
- 标准流程在第 4 步引导采购核对报价状态与操作入口，审批中和驳回后不能进入下一阶段。报价通过且阶段信息齐全后才可手动推进。第 5 步不能直接更换生效单；退回引导采购确认原单仍生效，原提交人撤回后检查引用消失、推进受阻，重新审批通过后恢复。
- 10W以下与续费项目只显示「1 需求识别 → 2 引导采购 → 项目完结」。核对第 2 步显示采购表单及报价操作、只能退至第 1 步，所有审批通过且资料齐全后可直接登记完结。确认首次推进前可切换流程，推进后即使回退也只能选择同一流程的类型。
- 报价单列表一行一单，整行和键盘均可进入独立单据。详情不显示项目标题、标签和摘要；核对列表返回、审批直达和未保存修改保护。修改单价及多级审批时，区分已保存与本次输入金额、个人与整单结果。复制不带审批记录，新单不覆盖已通过的引用；驳回、撤回保留审批记录且不能直接重提。多电话和审批设置校验失败时，应能直接到达出错字段。
- 恢复时序：项目冲突后返回同版本或刷新失败，仍不能再次提交；客户或联系人失权后再遇暂时错误，旧资料和编辑器不重新出现；工单响应丢失后刷新，只查原操作，不产生第二次写入。
- 个人资料与设置使用模拟慢请求、失败及重试，核对成功标志的时间、跳转时机和草稿。配置已生效而标志上传失败时单独提示部分完成。
- 工单主页核对搜索、状态、产品线、更多筛选、刷新及右侧操作的对齐，「产品线管理」显示包装盒图标，候选加载异常时也要按输入框本身对齐。核对表头和范围均显示「日期」，折叠后高级条件仍可读、可逐项移除且其他条件不变。检查长等级说明换行、窄容器重排、单页计数和多页翻页。
- 日期数字按实际选中底色核对对比度；切换管理员提供、默认或自定义主题，对照预览色盘与实际页面。默认日间、夜间和非绿色品牌都要检查。

## 已有自动化入口

相对路径均在 [浏览器测试目录](../../src/Platform.Web/ClientApp/tests/e2e)。以下按验收场景列出相关用例，不能据此推定已覆盖全部宽度或已经执行。

| 场景 | 用例 |
| --- | --- |
| 计划看板快捷跟进：客户优先的三种类型、零个或唯一及多个可跟进项目、切换保留文本、离开保护、连续录入、冲突核对和只读限制 | [marketing-follow-ups.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/marketing-follow-ups.spec.ts) |
| 看板选周联动四周期、个人目标与团队周期独立切换、商机与赢单业绩、周按业绩及其他周期按商机排序、含本人合计与填报人数、执行率进度、切组、只读明细叠层、焦点恢复和授权变化 | [marketing-board.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/marketing-board.spec.ts) |
| 计划完结：待办直达、返回筛选、预览、本人完结、未填报归档、跨月逾期、多人覆盖、未匹配与重复认领、跳至首个待核对项、失权及依据变化、只读归档、下期带入 | [状态](../../src/Platform.Web/ClientApp/src/features/marketing/model/planStatus.test.ts)、[匹配和延续规则](../../src/Platform.Web/ClientApp/src/features/marketing/model/review.test.ts)；工作台核对上述界面交互 |
| 左侧单列计划目录切换、季度开合、直属下级排序、状态筛选、定位当期及返回恢复、从父级限定周期新建、目标分解与实绩、年季月独立双金额及只读占比、各周期左右分栏与长表、跨类别填报及校验、离开保护、商机与赢单业绩分别核算、周商机数量达成率与实际金额占月目标、项目阶段快照与后续阶段选择、跨月关键人跟进的多人覆盖 | [marketing-plans.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/marketing-plans.spec.ts) |
| 项目表单、阶段切换及审批 | [projects.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/projects.spec.ts)、[projects-responsive.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/projects-responsive.spec.ts)、[approvals-regressions.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/approvals-regressions.spec.ts) |
| 设置保存、日志与分页 | [admin-settings.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin-settings.spec.ts)、[admin-pagination.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin-pagination.spec.ts) |
| 键盘操作名、最小桌面宽度下的工具栏、工单空态 | [platform.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/platform.spec.ts) |
| 视口边界、桌面导航与布局稳定 | [breakpoints.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/breakpoints.spec.ts)、[navigation.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/navigation.spec.ts)、[reporting-navigation.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/reporting-navigation.spec.ts) |
| 宽度不足时隔离交互、恢复表单与焦点、叠层退出 | [dialog-regressions.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/dialog-regressions.spec.ts) |
| 认证与资料 | [account.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/account.spec.ts) |
| 后台、树及用户操作 | [admin.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin.spec.ts)、[admin-organization.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin-organization.spec.ts) |
| 渠道权限、筛选、编辑放弃确认、详情无跟进入口、联系人同层切换与增删改 | [channels.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/channels.spec.ts)；和客户、联系人一起核对共享编辑器的离开确认与保留输入 |
| 客户列表直达详情、详情编辑删除及联系人弹窗 | [customers.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customers.spec.ts)、[customer-actions.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customer-actions.spec.ts)、[customer-modules.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customer-modules.spec.ts)、[customer-workspace.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customer-workspace.spec.ts) |
| 工单与产品线候选 | [service-tickets.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/service-tickets.spec.ts) |
| 汇报、叠层与提醒 | [reports.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/reports.spec.ts)、[report-guidance.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/report-guidance.spec.ts) |
| 共享下拉、长选项和跨页面状态 | [shared-ui.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/shared-ui.spec.ts)，覆盖日间、夜间和非绿色品牌色 |
| 浮层点击、裁切和视口边界 | [ui-popovers.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/ui-popovers.spec.ts) |

树选择另测长列表、1440×560px、搜索引起滚动条变化，核对行与对勾不横移。汇报另测列表/编辑独立切换、单层与叠层弹窗前后的横坐标/宽度、滚到底后的最后一行、复制单段及多段。

共享UI呈现由 [sharedUi.test.tsx](../../src/Platform.Web/ClientApp/src/shared/ui/sharedUi.test.tsx) 等单元测试检查，扩展边界门禁为 `pnpm check:ui`，支持本地传递依赖及原生控件入口。截图与交互见 [showcase.spec.ts](../../src/Platform.Web/ClientApp/tests/ui/showcase.spec.ts)，固定镜像运行方式见[视觉回归指南](visual-regression.md)。

## 当前限制

环境、覆盖范围及审核状态见[当前候选基线](visual-regression.md#当前候选基线)。宽度不足提示与恢复另做交互验收。[默认只比较](visual-regression.md#日常比较与显式更新)，缺图或差异超出容差即失败，持续集成禁止更新基线。业务用例截图不构成全站视觉基线；单元测试和截图比较不能代替未覆盖的交互、业务及可访问性验收。
