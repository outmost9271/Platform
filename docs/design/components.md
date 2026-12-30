# 组件索引与交互契约

[返回设计入口](../../frontend-design-style.md) · [页面模式](patterns.md) · [验收](verification.md)

按[全局组件优先](../../frontend-design-style.md#全局组件优先)选型。这里索引现有实现，不是独立组件库；普通 Mantine 控件直接沿用主题。演示地址与状态见[展示页](visual-regression.md#展示页)，按改动选择[验收场景](verification.md#界面验收维度与按需选择)。

## 按用途选型

| 用途 | 当前入口 | 复用边界与示例 |
| --- | --- | --- |
| 全站宽度提示 | [WithWiderScreen](../../src/Platform.Web/ClientApp/src/app/layout/WithWiderScreen.tsx) | 应用与组件展示在入口统一执行[视口规则](foundations.md#全站视口规则)，不由页面或弹窗各自判断 |
| 导航外壳 | [PageShell](../../src/Platform.Web/ClientApp/src/app/layout/PageShell.tsx)、[WithNavBar](../../src/Platform.Web/ClientApp/src/app/layout/WithNavbar.tsx) | 导航和内容容器分工；不要在业务页面再造侧栏 |
| 模块页头 | [WorkspacePage](../../src/Platform.Web/ClientApp/src/app/layout/WorkspacePage.tsx) | 左侧 `title` 传本地化模块名，右侧可选 `navigation`（`tabs`、`active`、`onTabChange`）。标签只传 `tabKey`、本地化 `label` 和图标路径 `icon`，不自定图标大小或品牌。对照[汇报下的服务工单](../../src/Platform.Web/ClientApp/src/pages/Reports.tsx)和[往来单位](../../src/Platform.Web/ClientApp/src/app/layout/PartnerWorkspace.tsx)，有无标签都保持标题与工具栏起点一致；[日夜、最小和宽桌面](verification.md#全站视口验收)核对布局与键盘切换 |
| 工作区工具栏 | [WorkspaceToolbar](../../src/Platform.Web/ClientApp/src/shared/layout/WorkspaceToolbar.tsx) | 左侧放查询、筛选和反馈，右侧 `actions` 放主操作，透传 Mantine `Group` 布局参数。见[渠道和供应商](../../src/Platform.Web/ClientApp/src/features/partners/PartnerDirectory.tsx)、[工单](../../src/Platform.Web/ClientApp/src/features/serviceTickets/ServiceTicketsWorkspace.tsx)。组织树和详情页保留各自分区 |
| 后台内容与标签 | [withAdminPage](../../src/Platform.Web/ClientApp/src/features/admin/components/AdminPage.tsx)、[WithAdminTab](../../src/Platform.Web/ClientApp/src/features/admin/components/WithAdminTab.tsx) | 前者在管理员权限边界内挂载内容，后者按路由生成分组标题与标签；不套给普通业务页 |
| 子页面标签 | [IconTabs](../../src/Platform.Web/ClientApp/src/app/layout/IconTabs.tsx) | 由 `WorkspacePage` 放入模块标题；项目详情将返回入口和项目名一起传给 `aside`。已有档案标题时可用 `asidePosition="end"` 将操作放在标签右侧；标签的 `count` 有值时显示计数，保留零、略去未确认或无权限的值。示例：[客户详情](../../src/Platform.Web/ClientApp/src/features/customers/components/CustomerDetails.tsx)。不渲染品牌、不用于分页 |
| 详情返回 | [DetailBackLink](../../src/Platform.Web/ClientApp/src/shared/ui/DetailBackLink.tsx) | [项目](../../src/Platform.Web/ClientApp/src/features/projects/public/ProjectFile.tsx)、客户、工单、市场计划详情：左箭头放在标题左侧，与首行居中对齐。悬停和聚焦时用 `label` 提示去向，调用方传 `to`、`state` 保留来源。与刷新共用 `40×40px` 外观；不用作阶段切换、弹窗取消、日历翻页或登录导航 |
| 表单弹窗 | [DraggableModal](../../src/Platform.Web/ClientApp/src/shared/ui/DraggableModal.tsx) | 用例见 [TicketEditorModal](../../src/Platform.Web/ClientApp/src/features/serviceTickets/components/TicketEditorModal.tsx)；共享拖动及叠层行为 |
| 行级操作与确认 | [RowAction](../../src/Platform.Web/ClientApp/src/shared/ui/RowAction.tsx)、[ConfirmRowAction](../../src/Platform.Web/ClientApp/src/shared/ui/ConfirmRowAction.tsx) | 后台、客户和联系人共用图标、名称和状态：编辑跟随主题、删除红、重置橙。普通 `28×28px`，分组树 `22×22px`。立即操作用前者，确认即关闭用后者。保留工单菜单和通行密钥独立操作 |
| 搜索与刷新 | [SearchInput](../../src/Platform.Web/ClientApp/src/shared/ui/SearchInput.tsx)、[RefreshButton](../../src/Platform.Web/ClientApp/src/shared/ui/RefreshButton.tsx) | 用户、角色、权限目录、组织树和工单按[区域尺寸](#字段尺寸与对齐)搜索；用户管理和工单等用工具栏刷新。检查可访问名称、键盘焦点、搜索框右侧加载和刷新忙碌状态。宽度、防抖、筛选词、请求与重试归调用方 |
| 平级下拉 | [AppSelect、AppMultiSelect](../../src/Platform.Web/ClientApp/src/shared/ui/AppSelect.tsx) | 用户状态、组负责人、工单和客户筛选用单选；客户关联渠道等表单多选用后者。两者共用[面板与选项](#平级下拉与组织工具栏)，不混用工具栏和表单外观 |
| 树形选择 | [TreeSelect](../../src/Platform.Web/ClientApp/src/shared/ui/TreeSelect.tsx) | 用户、用户组、角色、角色组表单通过 [DepartmentSelect](../../src/Platform.Web/ClientApp/src/features/admin/components/DepartmentSelect.tsx) 传节点、文案和可选的清空项及图标；[暂选后确认](#树形选择交互) |
| 侧栏树 | [NavigationTree](../../src/Platform.Web/ClientApp/src/shared/ui/NavigationTree.tsx) | 支持搜索，点节点立即切换范围；再点已选分组只开合，独立箭头不切换范围。与 `TreeSelect` 共用 `treeModel`，在用户组和角色组中共用 `organizationTreeNodes` 适配器。图标、计数、特殊筛选、根节点保护及操作权限归组织层 |
| 远程业务选项 | [RemoteChoiceSelect](../../src/Platform.Web/ClientApp/src/features/serviceTickets/components/RemoteChoiceSelect.tsx) | 工单候选适配：通过 `AppSelect` 展示，搜索与已选补取分离，联系人候选按客户隔离 |
| 日期字段与日期格 | [DateField](../../src/Platform.Web/ClientApp/src/shared/ui/DateField.tsx)、[CalendarDay](../../src/Platform.Web/ClientApp/src/shared/ui/CalendarDay.tsx) | 按日选择封装 `DatePickerInput`，共用触发图标、浮层、日期格和角标；范围、选择逻辑、状态和挂载位置归调用方，见[日历外观](#日历外观) |
| 时间范围筛选 | [DateRangeTrigger、DateRangeDialog](../../src/Platform.Web/ClientApp/src/shared/ui/DateRangeField.tsx) | 组合筛选、工单和客户概览共用双月日历与侧栏快捷区间。是否允许单边、是否将本期截止到今天由调用方决定。示例：`/ui-showcase.html?case=calendars` |
| 年、季、月日历 | [YearField、QuarterField、MonthField](../../src/Platform.Web/ClientApp/src/shared/ui/DateField.tsx) | 分别封装 `YearPickerInput`、`QuarterPickerInput`、`MonthPickerInput`，返回所选周期首日。用例：[市场计划周期](../../src/Platform.Web/ClientApp/src/features/marketing/components/PeriodTools.tsx) |
| 普通业务日期 | [WorkDatePickerInput](../../src/Platform.Web/ClientApp/src/shared/ui/WorkDatePickerInput.tsx) | 组合普通日期格式、状态及边界说明；工单跟进由 [TicketDateField](../../src/Platform.Web/ClientApp/src/features/serviceTickets/components/TicketDateField.tsx) 附加手动录入 |
| 整周选择 | [DateField](../../src/Platform.Web/ClientApp/src/shared/ui/DateField.tsx)、[整周选择样式](../../src/Platform.Web/ClientApp/src/shared/styles/WeekPicker.module.css) | 市场计划的 [PeriodTools](../../src/Platform.Web/ClientApp/src/features/marketing/components/PeriodTools.tsx) 用 `dayLayout="continuous"` 在七列日历上直接选整周，不显示周号列，周期归属和可选范围见[计划规则](../business/marketing-plans.md#创建和查看) |
| 空结果和可重试错误 | [Empty](../../src/Platform.Web/ClientApp/src/shared/ui/Empty.tsx)、[RetryNotice](../../src/Platform.Web/ClientApp/src/shared/ui/RetryNotice.tsx) | 客户列表、用户表格和工单按需用标准、区域或紧凑空态。后台、客户、联系人和工单的局部重试不遮住有效数据、不提交表单。加载、错误、未登录不作空结果；权限、冲突、结果未知和成功不作普通失败重试 |
| 认证、账号与系统设置 | [StrengthPasswordInput](../../src/Platform.Web/ClientApp/src/shared/ui/StrengthPasswordInput.tsx)、[ColorPreview](../../src/Platform.Web/ClientApp/src/shared/ui/ColorPreview.tsx) | 复用密码强度与色板，保留认证页壳。头像按钮可用键盘打开 `Dropzone`，平台标志用 `FileInput`，重置图标须有可访问名称；保留权限检查、大小格式说明及预览 |
| 指标标题、图标和分布环 | [MetricLabel、MetricSymbol、DistributionRing](../../src/Platform.Web/ClientApp/src/shared/ui/MetricDisplay.tsx) 与[摘要样式](../../src/Platform.Web/ClientApp/src/shared/ui/MetricDisplay.module.css) | `panel` 用于整组指标的外沿，`strip` 在此基础上提供网格布局；日间白底细边，夜间使用填充底色。复用摘要栏、数字和图例的布局。仅有明细的标题传 `interactive`，点击与焦点由外层按钮承接。分布环接收已计算的百分比与色值；空分布不画假区段，保留中心文字。详见[固定示例](visual-regression.md#展示页) |
| 工单等级 | [TicketPriority](../../src/Platform.Web/ClientApp/src/features/serviceTickets/public/customerRecords.ts) | 客户概览和工单查询、详情、选项使用相同等级标记；说明、读写与筛选权限由各自页面决定 |
| [业务数据表格](#业务数据表格)与分页 | [BusinessTable](../../src/Platform.Web/ClientApp/src/shared/ui/BusinessTable.tsx)、[RecordList](../../src/Platform.Web/ClientApp/src/shared/ui/RecordList.tsx)、[ListFooter](../../src/Platform.Web/ClientApp/src/shared/ui/ListFooter.tsx) | 分页、查询、权限与数据归业务。工单在地址中保留筛选和页码，系统日志保留游标导航 |
| 记录编辑与放弃确认 | [RecordEditor](../../src/Platform.Web/ClientApp/src/shared/ui/RecordEditor.tsx) | 组合可拖动表单、保存锁和放弃确认，仅打开时拦截离开。[渠道和供应商](../../src/Platform.Web/ClientApp/src/features/partners/PartnerEditor.tsx)传入 `isDirty`、`saving` 和提交回调；[客户](../../src/Platform.Web/ClientApp/src/features/customers/components/CustomerFields.tsx)另传 `recordParam={['customer', 'tab']}`，同路径切记录或标签也检查，单参数可传字符串。`submitDisabled` 只禁用保存，不锁取消 |
| 多编辑区与加载反馈 | [WorkspaceGuardProvider、useWorkspaceGuard](../../src/Platform.Web/ClientApp/src/shared/layout/WorkspaceGuard.tsx)、[WorkspacePending、ReadError](../../src/Platform.Web/ClientApp/src/shared/layout/ReadFeedback.tsx) | 项目与市场计划各自在工作区共用一个导航拦截器：保存时阻止离开，有修改时确认放弃。读取等待用 `PendingRegion`；登录失效或失权单独提示，其他读取错误用 `RetryNotice` |
| 多项文本输入 | [RepeatedTextInputs](../../src/Platform.Web/ClientApp/src/shared/ui/RepeatedTextInputs.tsx) | [联系人电话和邮箱](../../src/Platform.Web/ClientApp/src/features/customers/components/ContactFields.tsx)单项通栏、多项两列；逐项移除，添加后聚焦新项。调用方传 `inputProps`、数量上限、移除条件和增删回调，处理必填、空值与重复校验 |
| 表单操作区 | [FormActions](../../src/Platform.Web/ClientApp/src/shared/ui/FormActions.tsx) | 用户与角色及其分组、客户、联系人和工单共用布局。取消不提交，默认原生提交；改密、改邮箱和移除通行密钥传 `onSubmitClick`。中间的 `secondaryAction`（如[保存并继续](../../src/Platform.Web/ClientApp/src/features/marketing/components/FollowUpWorkbench.tsx)）由调用方设 `type="button"` 和锁定状态。校验、关闭、输入清理、二次确认与重试归业务，直接授权独立自动保存 |
| 客户登记状态 | [CustomerStatus](../../src/Platform.Web/ClientApp/src/features/customers/components/CustomerStatus.tsx) | 七种状态均用带图标和背景色的 `Badge`，不省略正常。正常为青绿对勾、注销为灰色减号、吊销为红色禁止符、吊销未注销为玫红时钟、经营异常为橙色警告三角、其他异常为紫色圆形感叹号、未核实为蓝色圆形问号。列表、详情及 `AppSelect` 的 `renderCustomerStatusOption` 选项使用 `lg`，紧凑摘要用 `md`；「全部状态」只作筛选文字。 |
| 网格行与表格样式 | [RecordList.module.css](../../src/Platform.Web/ClientApp/src/shared/styles/RecordList.module.css)、[Table.module.css](../../src/Platform.Web/ClientApp/src/shared/styles/Table.module.css) | 网格表头用 `columns`，整行链接用 `link`；原生表格由 `BusinessTable` 应用 `records`。列宽、吸顶与业务状态由调用方控制 |
| 后台列表样式 | [AdminListTable.module.css](../../src/Platform.Web/ClientApp/src/features/admin/AdminListTable.module.css) | 后台表格保留独立语义、列宽与滚动，常规表头、行分隔和悬停颜色取自 [App.css](../../src/Platform.Web/ClientApp/src/shared/styles/App.css) 的 `--app-list-*` 变量 |

## 业务数据表格

字段能按列比较时用 `BusinessTable`，支持以下四种变体。以名称为主的多行记录可以用 `RecordList` 渲染语义列表，仅支持 `plain` 和 `clickable`。见[列表与树形表示例](visual-regression.md#展示页)。

| 变体 | 入口与用途 |
| --- | --- |
| 普通展示型 `plain`（默认） | 权限目录、明细、跟进历史等只读记录。网格列表用 `RecordListItem`，没有可点击暗示。 |
| 整行点击型 `clickable` | 每行只有一个入口。弹窗用 `li` 内的 `RecordButton`，主名称标注 `data-record-title`；原生表在主名称单元格放 `TableTrigger`。进入独立详情用整行链接；原生表的链接应用 `trigger`。保留键盘、焦点及链接的修饰键行为。 |
| 指标统计型 `metrics` | 原生表，使用等宽数字、对齐目标与完成值，可含进度条和合计。允许有权限的指标或成员行用 `TableTrigger` 打开明细；合计中含不同指标时按数值分别打开。只读项不假装可点击。 |
| 树形数据型 `tree` | 父行展开下级同类型记录，各级沿用同一组列头。首列用 [TreeTableNode](../../src/Platform.Web/ClientApp/src/shared/ui/BusinessTable.tsx) 组合折叠按钮、可选的新增下级入口与名称。不是在行内展开详情、表单或另一张表。 |

- 网格与原生表头共用 `--app-list-header-bg` 和 `--app-list-header-color`，首尾顶角 6px、单行基准高度 52px，内容多时自然增高；日间表头与记录均为白底，表头下用 `--app-hairline`，记录之间用 `--app-list-divider`，不画外框。夜间无行线，从首行起交替叠加 4% 正文色。不以右箭头暗示详情，也不保留箭头列；树形表首列的方向图标只表示开合。整行交互沿用项目列表：悬停和键盘聚焦时日间用控件悬停底色、夜间叠加 7% 正文色，主名称变为主题色，键盘焦点另加内轮廓；按下叠加 11% 正文色，不改变尺寸。
- 不设行内详情、操作列或嵌套按钮。按[页面层级](patterns.md#主页面嵌入式详情与弹窗)选择入口：复杂对象直接用 `Link` 进入工作区详情，不通过 `RecordDialog` 中转。示例：[客户列表](../../src/Platform.Web/ClientApp/src/features/customers/Customers.tsx)、[报价审批](../../src/Platform.Web/ClientApp/src/features/projects/public/ReviewInbox.tsx)。
- 简单对象用 `RecordDialog` 显示记录，`fields` 放标签和值，`children` 补充正文，`actions` 放操作。`useRecordSelection` 按当页标识匹配，记录失效后不复用旧值。第二层确认用 `paused` 隔离下层；编辑、查看联系人等同层步骤用 `replaced` 暂时卸载记录窗口，保留原行和详情滚动位置，回来时用 `data-autofocus` 或 `RowAction` 的 `returnTarget` 恢复焦点。示例：[渠道和供应商](../../src/Platform.Web/ClientApp/src/features/partners/PartnerList.tsx)。提交用 `busy` 防止关闭或重复操作，删除仍需确认。
- 导航树、树形选择、多选候选、报价录入等表单字段、长文阅读区与时间轴不是业务数据表格，不把勾选、输入或导航树操作套进记录弹窗。

### 树形表首列

- `BusinessTable variant="tree"` 保留原生表格语义。调用方决定可见行、顺序、`Table.Tr` 属性和展开状态，每条记录各占一个 `Table.Tr`，在首个 `Table.Td` 中放 `TreeTableNode`。
- `depth` 从 0 开始，每级缩进 `18px`。`expanded` 为布尔值时显示带 `aria-expanded` 的原生按钮，`toggleLabel` 由调用方标明动作和对象。点击、Enter 或空格切换；右方向键展开、左方向键收起，仅状态需要改变时调用 `onToggle`。叶子省略 `expanded`，保留对齐空位，不增加焦点。
- `action` 只放独立的新增下级入口，例如带 `type="button"` 和 `aria-label` 的 `ActionIcon`。权限和动作由调用方提供。入口不依赖悬停；标准图标按钮至少 `28×28px`，粗指针设备至少 `40×40px`。
- `children` 放 `<Link className={tableStyles.trigger}>名称</Link>` 或无链接文字，可并列徽标。链接延展到除折叠与新增按钮外的整行，保留原生链接行为；不在行上代理点击，不给链接与行之间的容器另设定位。无链接时只响应实际提供的按钮。

## 共享层边界

- 窄容器使用[响应式表格样式](../../src/Platform.Web/ClientApp/src/shared/styles/ResponsiveTable.module.css)，按内容选择普通或宽表档。保留一套字段和表头关联，列头使用 `Table.Th scope="col"`，折行后给数据标明列名；不把所有只读表格改成卡片。
- 业务组件组合共享组件；共享组件不反向依赖业务模块，也不持有接口地址、用户身份、权限判断或业务保存流程。
- 同一语义的选项对齐、日期格、列表容器、分页和表单操作区统一复用。数据、文案、校验和动作由调用方传入。
- 保留影响操作含义的差异，不因外观相似而合并。迁移不改变权限、请求或数据规则；`check:ui` 对原生控件入口及依赖的限制见[复用门禁](visual-regression.md#复用门禁)。

## 基础控件

- 短通知默认显示在工作区左下方，避开侧栏和右下主操作，容器空白处不拦截点击。调用方可指定位置；需要处理的失败、冲突或结果未知仍在操作区域提示，不用短通知替代。
- [基础控件示例](visual-regression.md#展示页)复用 Mantine 成品和 [Mantine UI](https://ui.mantine.dev/) 的组合方式。每个任务区域只强调主操作，`Button` 主操作用品牌实底，取消和重置等中性按钮日间用白底细边、夜间用填充底色，附属动作用 `light` 色底。已有 `subtle`、`outline`、`transparent` 按钮在主题层映射到有底色的次操作，删除保留危险色。独立跳转用带链接语义的按钮，正文和表格中的数据链接仍为链接。页面与弹窗按[提交状态](#弹窗与提交状态)防止重复请求。
- 平级范围和单位切换直接用 `SegmentedControl`，统一中性底、当前项品牌实底和 `120ms` 过渡，不加分项边线。后台树的即时导航与选择弹层的暂选仍然分开。
- `ActionIcon` 默认使用主题浅底，嵌入选项的展开图标可用透明底。仅图标按钮提供 `aria-label`，Tooltip 不作为唯一可访问名称。多项操作使用 `Menu`。
- 标签在字段上方，错误贴近字段，必填使用真实属性与标记，占位文字不替代标签。哪些字段必填或允许清空由业务规范决定。
- 带说明的后台开关复用 [firstLineSwitchStyles](../../src/Platform.Web/ClientApp/src/features/admin/components/SwitchLabel.tsx)，标题按块排版并继承行高，让滑轨对齐标题首行，不随说明换行移动。
- `Switch` 表示布尔值，`Radio` 表示少量互斥选项；徽标默认使用无描边的 `light` 底色，日间在白底上混入 45% 的原徽标底色，保留语义前景和图标。永久权限禁用与临时保存锁定分开。
- `Avatar` 缺图退回首字符，默认色随主题；列表小头像与两级文字组合，详情可放大。
- `ListFooter` 内的 `PageNumbers` 负责页码与本地化的翻页按钮，页码以数字命名，当前页另有 `aria-current`。`SegmentedControl` 用于互斥筛选，`IconTabs` 用于工作区切换；后者只让选中项进入 Tab 顺序，方向键及 Home、End 在组内导航，关联实际内容区。
- 密码显示切换可用键盘聚焦并保留按下状态。下拉清除、日期清除、弹窗关闭和纯图标导航必须有本地化名称；业务可提供更具体的动作名称。
- 全局 Loader 为条形。页面切换和后台刷新不遮住导航及标题；保留有效内容，首载在受影响区域占位。旧页面的遮罩不是新方案的默认做法。
- 通知提供短结果反馈，成功常用青绿勾选、失败红色叉号；持续问题用区域 `Alert` 或字段错误。既有通知层级 `5000`。

## 异步呈现与退场

- 首次读取、已确认的空结果、复核、暂时失败和访问失效是不同状态。先判断会话、资源和生效查询是否一致，再用 [readPhase](../../src/Platform.Web/ClientApp/src/shared/utils/readPhase.ts) 区分未启用、未就绪、失败、有结果和后台校验。空列表也是有效结果；同键复核不卸载它，不将刷新失败改写成无记录。见[读取状态演示](visual-regression.md#展示页)。
- 首载等候时按原布局预留本区域；[PendingRegion](../../src/Platform.Web/ClientApp/src/shared/ui/PendingRegion.tsx) 立即提供忙碌语义，约 140 毫秒后仍在等才绘制子提示。没有可用容器时用同文件的 `useDelayedFlag`。延迟只用于提示，不推迟取数、展示新结果、锁定写入或报错。工具栏刷新区分点击与短暂后台复核。`ListFooter pending` 保留统计行，不朗读假零或显示过期页码。
- 输入框即时响应。需要防抖且重置页码的搜索用 [usePagedSearch](../../src/Platform.Web/ClientApp/src/shared/hooks/usePagedSearch.ts)，把生效词和首页一次提交。换条件后，旧行、旧总数不能冒充新范围，尚未确认的记录不用于操作。不要关掉权限校验、产品线重开读取、缩页纠正、保存后核对或冲突恢复来消闪。
- 弹窗关闭后立即隔离交互，退出动画完成后重置展示。按需用 [useExitSnapshot](../../src/Platform.Web/ClientApp/src/shared/hooks/useExitSnapshot.ts) 保留非敏感标题、列表和比较内容，把回调接到 `onExitTransitionEnd`。请求、授权、提交仍以实时状态为准，不缓存密码、令牌或失效资料来完成动画。已直接卸载且无退场问题的窗口不必强制改造。
- `IconTabs` 的选中项和面板由同一已提交路由驱动；改变选中项时不补播旧颜色。未确认的依赖不能被显示为无权限或未配置。读取时保留侧栏、标题和局部容器；业务布局差异与稳定后的外观不因加载状态而统一改版。

## 同排徽标与文字对齐

- 同一排的编号、状态、顺序或进度优先用 Mantine `Badge` 同一尺寸，不分别覆盖字号、圆角或内边距。常规列表与表单用默认 `md`，整组需要突出时一起升级。颜色、描边与等宽字体可以表达不同语义。紧凑树计数、日历角标等有独立用途，不要求与普通列表同高。
- 徽标内的图标使用 `leftSection` / `rightSection`，避免在标签行盒内再嵌行内弹性盒而产生基线空隙。单元格里独立显示的徽标不参与文本基线。分别检查外框、图标、文字行的垂直中心，不能只看父级是否写了居中。
- 标题和旁边的操作共用首行，副标题、说明与错误信息放在该行外。长名称换行时按首行对齐行操作；整组换行时不要把编号与状态拆散。提示图标按首行对齐，多行内容保留自然行高。紧邻刷新按钮的工具栏操作按工具栏档等高。
- 示例：工单 [TicketHeading](../../src/Platform.Web/ClientApp/src/features/serviceTickets/components/TicketPresentation.tsx) 使用同一规格的状态与可复制编号；编号仍是原生按钮，有键盘焦点与可访问名称。见[工单详情演示](visual-regression.md#展示页)。

## 字段尺寸与对齐

| 场景 | 默认尺寸 | 用法 |
| --- | --- | --- |
| 工具栏 | `40px` 高、`8px` 圆角 | `SearchInput`、`AppSelect` 和年、季、月、日日期字段用 `appearance="toolbar"`；普通 `TextInput` 将 `FieldGeometry.module.css` 的 `toolbar` 类挂到 `input` 槽位。刷新按钮同高。 |
| 普通表单 | `36px` 高、`8px` 圆角 | 沿用 Mantine `sm`；同排搜索用 `SearchInput appearance="form"`。树形选择沿用普通表单规格。 |
| 紧凑浮层 | `30px` 高、`8px` 圆角 | 树形下拉内搜索用 `SearchInput appearance="compact"`。 |

尺寸按所在区域选，同一行对齐字段本身，不按标签、说明和错误提示的整体高度对齐。多行文本框共用状态样式，不固定高度。工单列表起止日期使用工具栏档；日期触发框的尺寸与浮层外观分开设置。

系统设置的同排字段把帮助文字放在输入框下方，避免说明换行推低某个框。数字框、密码框和单文件选择沿用普通表单档，不另封装。多项文本输入的移除动作放在字段末端，与输入框垂直居中。联系人对我司态度和备注可纵向调整。

## 平级下拉与组织工具栏

`AppSelect`、`AppMultiSelect` 复用 Mantine [Select](https://mantine.dev/core/select/) 和 [MultiSelect](https://mantine.dev/core/multi-select/) 的 `filled` 变体及组合框键盘交互。默认选项用 `withAlignedLabels` 和 `checkIconPosition="right"`；只有业务自定义 `renderOption` 时共享层才补对勾。类名支持对象与函数，均与共享类名组合。

`AppSelect` 选中后收起，再次打开可换值。可清空时用“×”替代默认箭头，只清空不展开；自定义右侧内容和加载提示保留。远程候选打开时重置查询并加载，已选名称不当作查询词；候选回显范围、加载失败与重试归业务层。

`AppMultiSelect` 用数组表示多选，点选后保留下拉面板，已选项带对勾，重新点选取消；输入框内按名称显示可移除的标签。`searchable` 支持搜索，`clearable` 同时提供全部清空。选择值和候选均由业务提供，已选项的移除和清空按钮有本地化名称。

[SelectionControls.module.css](../../src/Platform.Web/ClientApp/src/shared/styles/SelectionControls.module.css) 承载共享下拉面板和工具栏表面；[TreeSelect.module.css](../../src/Platform.Web/ClientApp/src/shared/ui/TreeSelect.module.css) 在共享下拉表面上保留树选择的布局。工具栏沿用[字段尺寸](#字段尺寸与对齐)和[全局字段底色与边框](foundations.md#表面颜色与主题)；选项文字和右侧 `16px` 对勾预留区间隔 `8px`，未选中时也对齐。默认 `appearance="form"` 保留表单尺寸。对工具栏的已生效筛选，调用方按业务条件传 `filterActive`，由 `AppSelect` 加重并着色选项值；“全部”、普通表单或选择查看对象不自动强调。参见[下拉展示](../../src/Platform.Web/ClientApp/src/design-system/Showcase.tsx)的「工具栏筛选」。

下拉面板使用 `--app-picker-surface` 和共享浮层阴影，分组标题不加装饰线。输入、文字、辅助图标和悬停沿用[全局表面](foundations.md#表面颜色与主题)。平级和树形下拉共用当前品牌的选中底色与前景，前景用于选项文字和对勾。对勾与实际底色对比至少 `3:1`；区分悬停、焦点和选中，保留对勾与辅助技术可读的选中状态。

## 树形选择交互

- 触发框复用 [Mantine 树形组合框](https://github.com/mantinedev/mantine/blob/9.8.2/apps/mantine.dev/src/combobox-examples/examples/TreeSelectCombobox/TreeSelectCombobox.tsx) 的 `InputBase`、占位和箭头。带搜索和确认区的面板保持 `Popover` 对话框语义，内部用 `Tree` 而非把节点拍平成普通选项。可选空项和侧栏快捷范围使用按钮形式的 `NavLink`；侧栏树仍即时切换。
- 浮层与字段等宽：搜索、可滚动树、可选空项、右对齐取消/确认。先取消后确认，确认主按钮。
- 首次点击暂选；再次点击已暂选且有下级的节点才展开/收起；再次点击叶子不清空。只有确认应用值；取消、Escape 和外部点击舍弃暂选。取消、确认或按 Escape 后焦点回到触发框。搜索框、树节点和按钮上的 Escape 只关闭浮层，再按才由外层弹窗处理。是否允许空项、选择自身或下级由业务决定。
- 打开时回显已确认路径，展开选中分支；搜索保留匹配项的上级路径。行缩进 `14px`、至少高 `32px`，行间 `4px`，选中另有右侧对勾。
- 浮层不推动外层弹窗；搜索和按钮固定，树区上限 `250px`，矮屏缩短。滚动条预留 `8px`、内容侧留白 `14px`，对勾距行右边 `10px`。有无滚动条均不横移。

## 弹窗与提交状态

- 直接渲染复用 `DraggableModal`；由 `ModalsProvider` 创建的确认框沿用现有拖动策略。菜单、Tooltip、下拉不是可拖动窗口。
- 全站弹窗共享圆角、标题栏和拖动契约。`DraggableModal` 默认使用表单外观，覆盖工单、客户、账号设置及管理后台。可用字段与页面共用日间白底细边、夜间填充底色，聚焦、错误和禁用保持清晰。`FormActions` 或带 `data-form-actions` 的操作区在表单弹窗内吸附底部；不改变页面内表单和自定义无边框控件。
- 短提示、结果与确认用 `appearance="compact"` 保留紧凑间距及现有操作语义；`ModalsProvider` 的确认框使用同一紧凑外壳。删除和放弃操作仍保留危险按钮，授权控件与嵌套浮层行为不变。
- 默认居中，标题上方、正文表单表面、底部动作右对齐。表单标题使用 `lg`，操作区以留白和不透明底色隔开可滚动内容。默认淡入淡出 `160ms`，减少动态效果时取消过渡。复用尺寸档位；用户表单既有 `xl`，用户组 `lg`，不按每次字段数任意计算宽度。
- 拖动区覆盖顶部至标题栏底边，关闭按钮和其他交互控件不参与；正文输入不受影响。关闭再开复位；桌面以侧栏右侧工作区为边界，可部分拖出，但保留至少约 `72×28px` 的可拖回标题区域。
- 拖动时保持弹窗和字段不透明，保留阴影；遮罩降至 `16%`，不模糊背景。
- 根元素 `scrollbar-gutter: stable` 负责槽位，锁滚动时不重复补宽；不支持时保留原补偿。打开、叠加、逐层关闭均不改变背景内容横坐标和宽度，最后一层关闭恢复背景滚动。
- 长表单滚动时，聚焦字段须位于标题和底部操作之间，键盘正向及反向切换都检查字段实际可见性。一次 Escape 只处理已有的最上层；若关闭请求打开了放弃确认，新确认框必须等待下一次操作。确认框开始退场即退出交互层级，不能拦截返回原记录后的下一次 Escape。真正的提交、放弃、返回编辑由业务决定。
- 提交时用 `inert/aria-busy` 等策略临时锁定主体，不用整表 `disabled` 造成闪灰。叠层只允许最上层交互，不争抢焦点。确认成功后才离开或提示完成；多步保存分别说明已完成和待重试的步骤。
- **只有明确可恢复的失败才解除临时提交锁，保留输入供重试。** [项目版本冲突](../business/projects.md#未保存的修改与冲突恢复)保留输入和提交锁，显式刷新取得新版本后再核对；[客户或联系人读取失权](../business/customers.md#当前规则)撤下失效资料和编辑器；[工单冲突或结果未知](../business/service-tickets.md#并发恢复和草稿)分别核对最新记录或查询回执。不自动重发写入，不因请求结束解除权限限制。

### 共享字段外观

带业务导航的页面、组件展示页和表单弹窗共用[字段变量与焦点规则](foundations.md#表面颜色与主题)。在日夜、默认及自定义品牌下，用鼠标和键盘检查搜索、文本、日期、选择框及树浮层搜索的主色轮廓和相邻表面对比。认证页和紧凑确认弹窗也沿用字段主题，显式无样式控件保持自己的外观。展开后的日期面板、下拉选项、树节点选中态不随字段底色变化。

## 日历外观

`DateField` 和周期字段使用 Mantine Dates 的 `filled` 触发框，左侧日历图标，右侧按需显示清除按钮。字段外不放前后周期按钮。弹层内的[日历标题](https://mantine.dev/dates/date-picker/#change-header-controls-order)居中，上一页和下一页分居左、右两端。中文数字与年月日留空格，例如「2026 年 12 月」。点击标题进入月份网格，再点「2026 年」进入年份网格；月度和季度选择器直接点年份进入年份网格。年份网格顶部居中显示静态范围（如「2020–2029 年」），不使用下拉列表。左右按钮按十年翻页，直接点选年份。浏览范围或切换层级不提交字段值。

筛选起止日期用 `DateRangeDialog`。左侧依次为本年度、上一年度、下一年度、本季度、上季度、下季度、本月、上月、下月、本周、上周、下周、今天；右侧顶部可输入起止日期，下方并列两个月，周一为首日。单箭头翻月、双箭头翻年，点击月标题可选月和年。按北京时间计算自然日，选同一天两次可查单日。选快捷项或日历只更新暂选，「确定」回填区间，「清空」移除区间，取消、关闭或 Escape 丢弃暂选。弹窗内的范围筛选不会提前提交外层表单。

`DateField` 默认不显示底部快捷按钮，不为「今天」预留空间。需要业务[预设项](https://mantine.dev/dates/date-picker-input/#presets)时，由调用方传入有效日期和本地化文案，选择后沿用字段的 `onChange`。

`DateField` 默认按单日选择，普通日期使用原生日期格，需要角标或当天高亮时才用 `CalendarDay`。选中、悬停和键盘焦点底色向内缩进日期格的八分之一（`40px` 日期格内显示 `30px` 底色），相邻底色之间留白，点击面积不变。`CalendarDay` 的状态角标距上、右各 `2px`，大小 `1rem`，不拦截日期点击。跨月淡化未选数字，不淡化角标。使用角标时，调用方同时提供可访问的状态说明；见[日期格状态示例](../../src/Platform.Web/ClientApp/src/design-system/LiveShowcaseExamples.tsx)。工单跟进用绿色圆圈对勾标记已占用日期，禁用时仍可辨认；可选范围见[每日跟进](../business/service-tickets.md#每日跟进)。

整周选择复用 `DatePickerInput` 七列日期和键盘导航，不渲染周号列。市场计划以周一为首日，点击周内可选日期或按 Enter 确认均返回该周周一。选中周始终保留整行主题底色。悬停其他可选周时，该行单独使用中性悬停底色；移开只清除悬停色。相邻周间隔 `4px`。日期和当天数字均无独立底色。

`YearField` 打开年份网格，`QuarterField` 第一行 `Q1`、`Q2`，第二行 `Q3`、`Q4`，上下方向键在同列移动，选择后显示「2029 Q4」这样的年份和季度，`MonthField` 展示四行三列的月份日历，不使用下拉列表。浏览日历不提交选择；点选或键盘确认目标周期才回填。选中格沿用品牌底色和对比前景。业务方可通过对应的 `getYearControlProps`、`getQuarterControlProps` 或 `getMonthControlProps` 标注当期或禁用无效周期。未选中的当期以浅品牌底和加重文字区分；日期范围和挂载位置由调用方决定。

上述字段与 `DateField` 共用触发框和浮层边界，触发框按[字段尺寸](#字段尺寸与对齐)设置，浮层支持默认和方边外观。桌面窄容器内的日期面板须容纳七列日期，矮窗口打开后首末行应可见可点，不因弹窗裁切而丢列。工单日期浮层挂载在弹窗滚动区外，按视口可用空间调整位置。
