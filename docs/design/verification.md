# 设计验收

[返回设计入口](../../frontend-design-style.md) · [开发检查命令](../development.md)

## 界面验收维度与按需选择

以下是场景索引，不是逐项执行清单。日常改动按[轻量验证、停止条件与扩大范围前的确认规则](../verification.md#日常界面改动的执行边界)执行。先选受影响的页面，再选相关主题、视口和交互，不把所有维度交叉组合。

- 局部样式验证受影响页面和状态；主题、颜色及共享视觉变化覆盖日间、夜间及非绿色自定义品牌。
- 入口或布局规则变化按[全站视口验收](#全站视口验收)核对临界宽度；浮层、键盘、提交行为变化验证对应交互及失败状态。
- 共享基础变化按不同布局选代表页面。需要固定环境截图时，只选受影响的[展示场景](visual-regression.md#日常比较与显式更新)；没有对应基线时检查实际页面，不用整套截图替代。单元测试和截图比较不替代其未覆盖的真实交互。

1. **复用**：说明采用的页面模式、共享组件和新增变体理由；不因业务不同复制相同视觉。
2. **主题**：日间、夜间、至少一个非绿色自定义主题；检查默认/悬停/选中/焦点/禁用/提交状态，包含浮层和弱化文字。
3. **状态**：首载、保留数据的刷新、空结果、错误、未登录；慢请求与失败保留输入，提交不重复，不用全屏遮罩阻塞导航。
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
- **工作台页头**：用 [navigation.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/navigation.spec.ts) 的 `workspace-frame` 在日夜主题、最小桌面和宽桌面核对侧栏品牌唯一、模块主标题、选中标签及面板、工具栏起点和宽度。客户和渠道没有单项标签；认证页仍有可返回汇报的完整品牌链接。
- **汇报**：默认字号下核对 `1366px` 起双栏（编辑在右），缩小到提示再恢复不丢输入，阅读与编辑切换互不干扰。
- **矮窗口**：另测 `1366×560`、`1440×560` 等桌面窗口。侧栏所有入口和底部工具应能滚动到达，弹窗末项、操作区、日历与下拉可用；汇报双栏低于 `44rem` 时检查正文滚动与提交按钮可达性。

## 共享弹窗验收

- 抽查业务与后台的代表性表单，至少覆盖工单或客户、用户或角色，以及汇报放大编辑。对照页面字段，确认弹窗标题、正文及底部操作区共用表面，字段按作用域用底色；检查鼠标、键盘聚焦和对比边线，确认禁用、错误或独立下拉的选项状态仍清晰。紧凑确认和汇报内嵌日历保留各自的外观。
- 在桌面窄容器和矮窗口内使用多字段、长说明或多条电话，使弹窗正文产生滚动。检查键盘可到达最后一个字段和底部操作，操作区不遮住聚焦字段、最后一行或校验提示；确认背景保持锁定，关闭后恢复。
- 在 `1366×560` 的多电话、多邮箱联系人弹窗逐个切换焦点，检查添加后聚焦新项、删除后重排和重复项提示，在 `1366×640` 和 `1366×480` 的汇报放大弹窗打开单日和整周日历。检查字段及周日列的中心点实际命中对应输入或日期，而非仅比较页面总宽或元素是否存在。
- 检查保存、放弃、删除等叠层确认使用紧凑外观，危险操作仍可辨。先关闭最上层浮层或确认框，返回原表单后保留输入和可操作焦点；取消不触发写入。

## 渲染时序验收

正常动画下，从操作前采样到响应和退出动画结束。用节点变更观察器检查错误占位、旧标题和短暂卸载，用逐帧检查核对可见尺寸、选中项和焦点。固定截图仍用于保护最终外观，不用禁动画的截图代替时序验证。

- **查询**：首载快慢、同键空结果与非空结果复核、切组/筛选/翻页、故障重试、乱序返回。不得插入假零、假空态、过期范围操作或全页遮罩；受限数据失效必须撤下。按意图和完整范围计数，分别核对缩页、定时刷新、重新打开和回执恢复。
- **退场**：正常关闭、带搜索关闭、嵌套取消、快速重开、成功与失败。退场不闪骨架、不变业务标题，敏感内容立即清理。旧请求不得重置后来打开的窗口或用户正在编辑的字段。
- **导航**：比较首次、再次访问和硬刷新。侧栏、主区节点保持稳定；标签与面板同轮提交。确认焦点、历史滚动只按当前用户意图恢复；分别检查工作台首次依赖优化和真实构建，不能靠延迟或刷新整页掩盖问题。

## 列表、状态与提交验收

- 业务数据表格对比普通展示、整行点击、指标统计和树形四型，核对表头、从首行起的隔行色、长字段换行与列对齐。只读行无点击暗示；可点击行核对悬停、按下、键盘焦点、末列命中与返回。不提供行内详情与操作列。树形表格单独核对缩进、展开按钮键盘操作、显示下级行与新增下级操作，确认均不误触详情。客户、审批等复杂对象应一步直达工作区详情，按原筛选、页码与滚动位置返回。检查联系人、线索、渠道和产品线的详情、编辑与放弃步骤，同层切换不累加遮罩，最多两层窗口，只有当前层可操作；退出时恢复草稿或原记录焦点。

- 客户详情的关联渠道核对无权限隐藏、空值、搜索后连续选择、逐项移除、清空保存和重新打开。下拉展开时 Escape 先收起面板；保存失败应保留选择，未保存退出需确认。长渠道名不能挤掉编辑入口。见 [linked-channels 场景](../../src/Platform.Web/ClientApp/tests/e2e/customer-modules.spec.ts)。
- 客户档案及看板的客户跟进检查类型必选、切换后清理原选择并保留正文、渠道范围和可留空、联系人必选及多选、下拉键盘操作。核对时间线和近期摘要按保存顺序回显对应名称，无渠道权限时不显示渠道名称。见 [customer-history](../../src/Platform.Web/ClientApp/tests/e2e/customer-modules.spec.ts) 和 [independent-targets](../../src/Platform.Web/ClientApp/tests/e2e/marketing-follow-ups.spec.ts)。
- 客户概览核对默认全部时间、同日自定义区间和取消选择；核对无项目权限时不显示项目或金额，空数据不展示虚假比例。按工单等级和状态查看明细，检查范围、全量计数、清除筛选及原路返回；日期与金额口径见[客户概览统计口径](../business/customers.md#客户概览统计口径)。
- 客户及项目从非首页进入详情，分别使用返回链接和浏览器后退，核对筛选、页码和滚动坐标；模拟总数减少，末页不可用时回到有效页。桌面内限制线索工作区宽度，确认点击任意列打开详情弹窗，关闭后焦点回到原记录。新建、线索转入和编辑时核对名称、客户、联系人、负责销售、项目状态、项目类型、商机金额和预签时间的必填标记。漏填或商机金额不是正整数时须提示并阻止提交，定位首个错误。更换客户不得沿用原联系人；转入时不沿用线索日期。编辑时核对必填资料回显和可选类型范围。验证创建成功直达需求识别，核对七项输入的顺序、必填标记和待填数量，问因方值碍的括号说明在编辑与历史查看时均完整可见。确认部分保存与推进分离，阶段表单不再要求日期。
- 标准流程在第 4 步引导采购核对报价状态与操作入口，审批中和驳回后不能进入下一阶段。报价通过且阶段信息齐全后才可手动推进。第 5 步核对报价只读，从此阶段退回引导采购，核对历史审批和新草稿。
- 10W以下与续费项目只显示「1 需求识别 → 2 引导采购 → 项目完结」。核对第 2 步显示采购表单及报价操作、只能退至第 1 步，所有审批通过且资料齐全后可直接登记完结。确认首次推进前可切换流程，推进后即使回退也只能选择同一流程的类型。
- 报价修改单价、查看历史轮次及多级审批时，区分已保存与草稿金额、个人与整单结果。多电话和审批设置提交失败时，应能直接到达出错字段。
- 个人资料与设置使用模拟慢请求、失败及重试，核对成功标志的时间、跳转时机和草稿。配置已生效而标志上传失败时单独提示部分完成。
- 工单主页核对搜索、状态、产品线、更多筛选、刷新及右侧操作的对齐，「产品线管理」显示包装盒图标，候选加载异常时也要按输入框本身对齐。核对表头和范围均显示「日期」，折叠后高级条件仍可读、可逐项移除且其他条件不变。检查长等级说明换行、窄容器重排、单页计数和多页翻页。
- 日期数字按实际选中底色核对对比度；切换管理员提供、默认或自定义主题，对照预览色盘与实际页面。默认日间、夜间和非绿色品牌都要检查。

## 已有自动化入口

相对路径均在 [浏览器测试目录](../../src/Platform.Web/ClientApp/tests/e2e)。以下按验收场景列出相关用例，不能据此推定已覆盖全部宽度或已经执行。

| 场景 | 用例 |
| --- | --- |
| 计划看板快捷跟进：双栏选取、历史摘要、离开保护、连续录入、冲突核对和只读限制 | [marketing-follow-ups.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/marketing-follow-ups.spec.ts) |
| 统一看板选周联动四周期、时间标记、组员排序与含本人合计、切组、只读明细叠层、焦点恢复和授权变化 | [marketing-board.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/marketing-board.spec.ts) |
| 计划管理层级展开、排序、返回恢复、从父级限定周期新建、目标分解与实绩、金额与占比换算、周计划左右分栏与长表、跨类别填报及校验、离开保护、目标选择、跨月跟进和任务勾选 | [marketing-plans.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/marketing-plans.spec.ts) |
| 项目表单、阶段切换及审批 | [projects.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/projects.spec.ts)、[projects-responsive.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/projects-responsive.spec.ts)、[approvals-regressions.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/approvals-regressions.spec.ts) |
| 设置保存、日志与分页 | [admin-settings.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin-settings.spec.ts)、[admin-pagination.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin-pagination.spec.ts) |
| 键盘操作名、最小桌面宽度下的工具栏、工单空态 | [platform.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/platform.spec.ts) |
| 视口边界、桌面导航与布局稳定 | [breakpoints.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/breakpoints.spec.ts)、[navigation.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/navigation.spec.ts)、[reporting-navigation.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/reporting-navigation.spec.ts) |
| 宽度不足时隔离交互、恢复表单与焦点、叠层退出 | [dialog-regressions.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/dialog-regressions.spec.ts) |
| 认证与资料 | [account.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/account.spec.ts) |
| 后台、树及用户操作 | [admin.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin.spec.ts)、[admin-organization.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/admin-organization.spec.ts) |
| 渠道权限、筛选、编辑放弃确认、记录弹窗、联系人同层切换与增删改 | [channels.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/channels.spec.ts)；和客户、联系人一起核对共享编辑器的离开确认与保留输入 |
| 客户列表直达详情、详情编辑删除及联系人弹窗 | [customers.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customers.spec.ts)、[customer-actions.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customer-actions.spec.ts)、[customer-modules.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customer-modules.spec.ts)、[customer-workspace.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/customer-workspace.spec.ts) |
| 工单与产品线候选 | [service-tickets.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/service-tickets.spec.ts) |
| 汇报、叠层与提醒 | [reports.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/reports.spec.ts)、[report-guidance.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/report-guidance.spec.ts) |
| 共享下拉、长选项和跨页面状态 | [shared-ui.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/shared-ui.spec.ts)，覆盖日间、夜间和非绿色品牌色 |
| 浮层点击、裁切和视口边界 | [ui-popovers.spec.ts](../../src/Platform.Web/ClientApp/tests/e2e/ui-popovers.spec.ts) |

树选择另测长列表、1440×560px、搜索引起滚动条变化，核对行与对勾不横移。汇报另测列表/编辑独立切换、单层与叠层弹窗前后的横坐标/宽度、滚到底后的最后一行、复制单段及多段。

共享UI呈现由 [sharedUi.test.tsx](../../src/Platform.Web/ClientApp/src/shared/ui/sharedUi.test.tsx) 等单元测试检查，扩展边界门禁为 `pnpm check:ui`，支持本地传递依赖及原生控件入口。截图与交互见 [showcase.spec.ts](../../src/Platform.Web/ClientApp/tests/ui/showcase.spec.ts)，固定镜像运行方式见[视觉回归指南](visual-regression.md)。

## 当前限制

[视觉对比矩阵](visual-regression.md#当前候选基线)为 5 种桌面环境、59 张候选图（共享 50 张、工单 9 张），全部待负责人确认。宽度不足提示和恢复行为另做交互验收，不计入候选图。默认只比较，缺少基线或差异超过规定容差时失败，持续集成禁止更新基线。业务端到端截图不构成全业务视觉基线；截图比较通过不替代页面交互、业务和可访问性验收。
