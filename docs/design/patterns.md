# 页面模式

[返回设计入口](../../frontend-design-style.md) · [组件索引](components.md)

## 页面壳与导航

以下模式用于视口宽度 `≥1366px` 的桌面；不足时只显示[全站宽度提示](foundations.md#全站视口规则)，不切换到另一套导航。

- [PageShell](../../src/Platform.Web/ClientApp/src/app/layout/PageShell.tsx) 提供固定 `65px` 图标侧栏，以独立底色和留白区分主区，不加分隔线。品牌居上，一级导航项在可用空间内居中，底部依次为管理模式、语言、主题和账号工具。一级入口为 `40×40px`，悬停或键盘聚焦时提示名称。当前栏目使用主题选中底色，管理模式用中性反色单独标明。矮窗可滚动主导航区；放不下品牌和工具时，整栏也可滚动。
- 术语固定为：图标式侧边导航栏（侧栏）、主导航区、一级导航项、全局工具区、主内容区、二级导航标签栏。“管理”切换公共/后台导航模式，不叫侧栏展开/收起。
- [AppNavbar](../../src/Platform.Web/ClientApp/src/app/layout/AppNavbar.tsx) 按路由切换公共与后台模式，标明当前一级栏目。[公共导航](../../src/Platform.Web/ClientApp/src/app/navigation/publicNavigation.ts)按权限过滤；[后台导航](../../src/Platform.Web/ClientApp/src/app/navigation/adminNavigation.ts)按用户与组织、系统管理分组。标签不是操作工具栏，内容页面不是弹窗。
- 公共一级导航从上到下依次为市场计划、项目管理、汇报、往来单位。项目管理按权限显示。根地址 `/` 替换跳转至 `/reports`，品牌链接和未找到页面的返回链接直接进入汇报。已移除的地址统一显示未找到页面，不再作为管理模式的返回目标；无有效历史时返回汇报。
- [汇报页壳](../../src/Platform.Web/ClientApp/src/pages/Reports.tsx)的主标题为「汇报」，右上角依次是「日报」「周报」「服务工单」三个二级标签。`/reports` 默认选中「日报」，`/reports?section=weekly` 选中「周报」。浏览器标题由当前标签名和平台名称组成（如 `周报 - YIIXCRM`）。周报仍留空，不请求业务数据。[工单列表和详情](../business/service-tickets.md#工单与查询)均选中「服务工单」。
- [往来单位](../../src/Platform.Web/ClientApp/src/app/layout/PartnerWorkspace.tsx)使用办公楼图标，默认进入「客户」（`/customers`）。右上角依次为「客户」「渠道」（`/channels`）和「供应商」（`/suppliers`），渠道和供应商分别按[权限](../business/permissions.md)显示，只有客户可用时不显示单项标签。切换标签、刷新和后退按地址选中对应目录；客户详情保留自己的档案页头，侧栏仍选中「往来单位」。
- [日报工作区](../../src/Platform.Web/ClientApp/src/features/dailyReports/DailyReportsWorkspace.tsx)未登录时提供登录入口。登录后在工具栏切换「提交日报」和「查看日报」。左上角 `DateField` 是唯一选日入口，今天、昨天和历史日期都在日历内选择。日历标明已提交日期，提交时另标本人草稿。切换模式或填报人不改变日期。
- 「提交日报」只处理本人的填写和修改，不显示填报人列表。填写时展示实时跟进，可展开上一篇已提交日报的明日目标作为复盘参考，表单底部显示草稿保存状态和「确认提交」按钮，窗口高度足够时操作栏吸底。已提交时显示提交时间和可用操作，不重复展示填写表单。「查看日报」可切换填报人，只展示已提交的正文和跟进快照；当日未提交则显示空态，不展示输入框或编辑操作。见[日报规则](../business/daily-reports.md)。
- [市场计划](../../src/Platform.Web/ClientApp/src/pages/Marketing.tsx)的二级标签依次为「个人看板」（默认，`/marketing`）、「团队看板」（`/marketing?tab=team`）和「计划管理」（`/marketing?tab=weekly-monthly`）。两个看板之间切换保留所选维度和日期，进入计划管理时不带入看板筛选，见[市场计划](#市场计划)。
- 当前标签页记住最近访问子页及分组；退出、确认会话失效和重新登录清理记录，详见 [navigationHistory](../../src/Platform.Web/ClientApp/src/app/navigation/navigationHistory.ts)。不要在新模块自建另一份导航状态。
- 带侧栏的工作台只在侧栏顶部展示平台标志；浏览器标题、品牌链接的可访问名称仍使用平台名称。认证页保留完整图标和名称。业务主区不再重复品牌，不把模块图标放大作为第二个标志。后台平台配置中的名称输入和标志预览不属于页头。
- [WorkspacePage](../../src/Platform.Web/ClientApp/src/app/layout/WorkspacePage.tsx) 统一公共、后台及个人资料页面：标题行左侧显示当前一级栏目，右侧按需显示二级标签；无二级页面时仅保留同位置、同高度的标题，不造单项标签。标题为唯一一级标题，默认 24px。二级标签用 [IconTabs](../../src/Platform.Web/ClientApp/src/app/layout/IconTabs.tsx)，20px 图标配加粗文字。页头右侧的标签默认透明，悬停时使用字段底色，仅选中项保留主题底色，不加下划线或分隔线。选中项和面板随路由同步切换，空间不足时标签可换行。正文不再重复已选标签作为独立大标题，保留有业务含义的范围、分组和记录标题。
- [WithNavBar](../../src/Platform.Web/ClientApp/src/app/layout/WithNavbar.tsx) 统一主区可用宽度的 90%，上限 1520px。顶部留白 24px，标题行至少 40px，至正文 20px，正文区域间距默认 16px，底部留白 32px。局部容器变窄时调整内容排布，不触发全站宽度提示。长译文可增高标题行。详情页的 [DetailBackLink](components.md#按用途选型) 与记录标题间隔 12px，不独占一行或混入右侧操作。工单和市场计划保留所属模块标签，记录名作为下一级标题。全高错误提示自行控制垂直居中。
- 独立账号页用 [AccountView](../../src/Platform.Web/ClientApp/src/features/account/components/AccountView.tsx)，复用 Mantine UI 的 `AuthenticationTitle` 和 `ForgotPassword` 布局。默认容器宽 420px，完整品牌和标题置于表单上方，不加分隔线或水印。登录页不提供注册入口；`/account/register` 仍可直达，注册策略不变。登录主操作通栏，通行密钥为独立次操作。找回密码、返回登录和无效链接的重新申请均用有底色的按钮，保留原生链接语义。正常高度居中，矮屏首尾可滚动到达。

## 主页面、嵌入式详情与弹窗

按用户要完成的任务选容器，不按模块各定一套。主页面用于查询、筛选、统计与浏览；嵌入式详情是在当前主内容区切换到有独立地址的工作页面，不是在表格内展开一行。

| 场景 | 点击后的目的地 |
| --- | --- |
| 客户、项目、服务工单 | 整行链接直接打开嵌入式详情，保留侧栏和当前工作区，标题前提供返回入口 |
| 市场计划 | 制定与复盘是两个独立任务，从主页分别进入，不使用整行覆盖链接；各自用标题前的左箭头返回 |
| 项目报价单、报价审批 | 整行链接直达独立报价单详情，保留网站侧栏，隐藏项目标签和摘要，不经摘要弹窗 |
| 联系人、渠道、供应商、产品线、用户、角色、系统日志 | 整行打开记录弹窗，信息和可用操作在窗内展示 |
| 市场计划指标 | 有查看权限时打开明细弹窗，保留看板周期、用户组和成员列表页码 |

- 可点击记录只有一个详情入口，不加行内详情和操作列。树形表格首列可单独展开下级记录或新建下级，不触发详情链接。需要进入详情页的记录不先弹窗询问；编辑和删除从详情内发起。纯展示行和无权限的指标不提供虚假入口。
- 新增、编辑、确认和选择等短任务优先使用弹窗。需要切换类别、对照上下文或连续录入的计划、项目阶段、报价单保留工作区编辑。
- 弹窗原则上最多两层。后续步骤还可能要求放弃确认时，先替换当前层而不是不断叠加；同层返回恢复原记录和触发动作。目录已占第一层时，可在第二层切换详情、表单与确认。关闭或取消只退出当前步骤，写入锁、权限、失败重试和放弃保护不因层级调整而改变。
- 详情返回应恢复列表的筛选、页码和滚动位置。来源信息随站内导航传递，地址只含必要的业务参数。失权时撤销可见内容和操作，末页失效时纠正到有效页。

## 列表工作台

优先使用现有页面壳及 Mantine `Stack/Group/Grid/ScrollArea`。标题、正文和列表贴主表面，用对齐、留白、轻微中性色差分层；不反复加圆角方框。[WorkspaceToolbar](../../src/Platform.Web/ClientApp/src/shared/layout/WorkspaceToolbar.tsx) 在标题行下单独排列查询、筛选和刷新，任务区主操作靠右。工具栏标准高度为 40px，需要时允许换行。记录操作放在对应的详情页或弹窗内，分页和计数在表尾。

按[业务数据表格](components.md#业务数据表格)选型。长账号、邮箱等可截断；业务正文保留自己的排版。缺失、空结果、加载、失败分开表达。空态中性图形与文字居中，不用品牌色大卡片。计数写实际含义，如“共1项权限”，不要混淆树直属人数和右侧筛选总数。

修改单行只锁该行操作；失败后仅在可恢复时解锁重试。后台复核同一查询暂时失败，保留仍有权查看的结果，不回滚已确认的写入。冲突、失权和结果未知按[各业务的恢复规则](components.md#弹窗与提交状态)处理。

「往来单位」的客户列表中，名称或简称搜索、状态筛选、刷新、清空筛选与新增同排。输入防抖时撤下旧行及其操作，Enter 立即查询，Escape 清空搜索，清空筛选后焦点返回搜索框。无客户与无匹配分别提示，空结果不再附零条计数。客户列表按全称、状态、客户简称和联系人数量分列。全称加重、简称使用辅助色、联系人数量使用等宽数字；登记状态保留图标和文字。点击任意列直达客户详情，不经过中转弹窗。

[客户详情](../../src/Platform.Web/ClientApp/src/features/customers/components/CustomerDetails.tsx)将全称、登记状态和扩展信息放在同一个档案页头。返回入口在全称左侧，基础编辑和更多操作在右侧；删除客户从更多菜单进入确认。全称下方展示已填写的统一社会信用代码、所属行业、地址和备注，另用一条浅底摘要并排显示简称与有权限查看的关联渠道，长名称可折行，不具备渠道权限时简称占满可用宽度。两项分别用 `RowAction` 打开独立的 `RecordEditor`；[关联渠道](../business/customers.md#关联渠道)用可搜索、可清空的 `AppMultiSelect`，不改动新增客户表单。

- 档案下方复用 `IconTabs`，默认第一项为带四格图标的「客户概览」，后面依次为联系人、关联项目、服务工单和跟进记录。明细标签保留全量计数。面板的新增等操作与标签同排靠右，切换时不改变客户或丢失客户列表来源。
- [概览](../../src/Platform.Web/ClientApp/src/features/customers/components/CustomerOverview.tsx)默认全部时间，`WorkspaceToolbar` 内用 `SegmentedControl` 切换本年度、本季度、本月或自定义。自定义使用[双月范围选择器](components.md#日历外观)，本期快捷项截至今天；确认才应用，清空返回全部时间。上方使用[指标摘要](components.md#按用途选型)并排展示可进入明细的核心指标，金额列加宽；下方用 `DistributionRing`、`Progress` 和 `BusinessTable` 统计型表格展示项目分布、工单等级与状态，再展示联系人及近期跟进。项目结果与项目看板共用图例，工单等级直接复用工单徽标。不向未授权用户展示项目或金额占位。图表必须有对应文字和数字，不以颜色单独编码。统计口径见[客户业务](../business/customers.md#客户概览统计口径)。
- 进入指标明细时显示筛选范围，可返回原概览或查看该标签全部记录。直接切换明细标签不沿用其他标签的筛选。项目、工单详情返回原筛选和页码，不按已筛选的页数改写档案标签总数。
- 联系人列表通栏，姓名下显示称呼和性别，职务下用色底徽标区分在职和不在职，未填写不显示徽标。电话和邮箱用不同图标分组，逐项换行。列表只显示已填写的组，两组都未填时显示「—」；详情中各自为空时显示「—」。对我司态度和备注各占一列。整行打开联系人信息和操作，编辑时同层切换表单。性别和在职下拉可清空；电话、邮箱各用一组 `RepeatedTextInputs`，校验见[联系人通用规则](../business/customers.md#联系人通用规则)。
- 项目和工单整行进入原业务详情，原窗口内可从详情页头返回该客户的来源标签及页码。跟进记录按日期倒序展示，新增使用 `RecordEditor`，不将其他业务记录混入。客户档案和计划看板复用同一份[客户跟进字段](../../src/Platform.Web/ClientApp/src/features/customers/public/CustomerFollowUpFields.tsx)。档案内日期与跟进类型 `AppSelect` 同排，看板由外层提供日期与类型。未选类型时隐藏关联字段；「关键人突破」将客户联系人多选 `AppMultiSelect` 和「突破结果」单选 `Radio.Group` 并排，提供「已达成」「未达成」，不预选。「商机来源」分别用 `AppMultiSelect` 多选客户联系人和关联渠道，两者至少选一项。按已选渠道逐一显示以渠道全称标识的必填 `AppMultiSelect`，每个渠道可搜索、选择一位或多位该渠道联系人。清空后须重新选择或移除该渠道，不影响其他渠道的选择。历史与概览摘要在「关键人突破」旁显示本次结果，区分客户联系人和各渠道对应的联系人。字段和保存边界见[独立客户跟进](../business/customers.md#独立客户跟进)。

「往来单位」的[渠道列表](../business/channels.md)工具栏提供全称或合作厂商搜索、渠道类型筛选、刷新、清空筛选和新增。列表显示全称、类型、规模和主要合作厂商，整行打开详情弹窗，展示三项合作信息和编辑、删除、联系人入口。渠道详情、编辑和联系人同层切换，删除或放弃确认使用第二层。新增与编辑共用 `RecordEditor`，首行并排全称与类型，长文本按字段分行。

[供应商列表](../business/suppliers.md)与渠道共用目录、详情和编辑器。工具栏按供应商全称或供货范围搜索，不提供渠道类型筛选。列表依次显示全称、供货范围和地址，详情另显示企业电话、企业邮箱、网址和备注。详情内可编辑、删除或维护联系人。

[渠道联系人](../business/channels.md#渠道联系人)和[供应商联系人](../business/suppliers.md#供应商联系人)在宽弹窗中显示所属单位全称、刷新和新增操作，复用[客户联系人的列表、详情与表单](../../src/Platform.Web/ClientApp/src/features/customers/public/ContactRecords.tsx)。联系人详情与编辑表单替换当前窗口，取消编辑回到该联系人。关闭联系人列表回到原单位详情的「联系人」按钮，保留对应目录筛选和页码。

项目列表在最小桌面宽度下仍保持搜索与刷新同行；报价审批设置优先同时展示层级和审批人，避免编辑必须左右来回滚动。工单新增与清除筛选各保留一个入口，空态提供说明，不重复同一操作。

从客户、项目或计划列表进入详情，通过 [useListReturn](../../src/Platform.Web/ClientApp/src/app/navigation/useListReturn.ts) 在当前标签页内存保留原条目的页码、筛选或计划日历所选周期及滚动坐标。项目建档成功后主动记忆来源。浏览器后退和显式返回都使用原条目，数据载入后恢复滚动；末页消失时回到有效页。直接进入详情没有来源时返回默认列表，退出或重登清理来源。不要保存业务记录或根据外部传入地址任意跳转。

项目使用语义列表，审批、报价单列表与报价明细使用表格。窄容器内允许信息折行。审批收件箱的提交人和时间成组显示。报价按产品组折叠物料，依次展示采购单价、采购小计、销售单价和销售小计。校验错误不挤动同排其他输入框。

客户、联系人与工单共用 `RecordList`，前两者沿用共享行样式，[工单](#服务工单)保留专用网格行与跟进时间轴。普通计数与分页用 `ListFooter`，用户管理保留后台表格和 `appearance="compact"` 页脚。业务行内容、操作和请求保持独立，不引入管理全套请求和表单的万能工作台。

## 项目管理

[项目工作区](../../src/Platform.Web/ClientApp/src/features/projects/public/MarketWorkspace.tsx) 使用 `WorkspacePage` 和 `IconTabs`，项目管理、报价审批和审批设置共享同一内容宽度；审批资格未确认时不假选其他工作区。进入项目详情后，左侧依次为返回图标和项目名，右侧为项目内标签，不重复排列两层导航。项目编号放在下一行摘要中，刷新与编辑等操作靠右。返回目的地随项目列表、项目看板、报价审批、客户档案或计划来源变化。

- 重要项目在项目列表、项目看板、客户的关联项目和详情标题中共用 [ProjectName](../../src/Platform.Web/ClientApp/src/features/projects/components/ProjectName.tsx)，在名称前显示带「重要项目」说明的实心星标。星标不是操作入口，不占用普通项目的位置。已标记低风险的冲刺项目在详情和项目分析摘要中显示「冲刺 · 低风险」。
- [项目列表](../../src/Platform.Web/ClientApp/src/features/projects/public/Portfolio.tsx)：`WorkspaceToolbar` 提供团队范围、搜索、[组合筛选](../business/projects.md#项目列表筛选)、本月预签、高风险、只看星标、刷新和清空筛选，右侧为「项目看板」和「新建项目」。「只看星标」与其他快捷筛选同高，选中时显示实心星和按下状态。`DraggableModal` 内用 `AppMultiSelect` 选择负责销售、阶段、类型、状态和结果；时间字段用 `AppSelect`，「时间范围」用[双月范围选择器](components.md#日历外观)，确认或清空后仍需应用组合筛选，商机金额用 `SegmentedControl` 切换元或万元，两个 `TextInput` 分别填写上下限。通过 `FormActions` 应用后，工具栏下方显示匹配数和可按维度移除的 `Pill`。紧凑阶段条从总数到完结横向排列，按钮同时呈现阶段、计数和按下状态，可一次标亮多个阶段。项目整行是可键盘操作的详情链接。当前阶段、项目状态、项目类型分列显示，项目状态仅「高风险」使用浅红色文字徽标，预签时间放在负责销售与最近更新之间。列表的阶段筛选按业务阶段汇总，行内按实际路径显示分段进度和阶段序号 / 总步数，已完结只显示结果。
- [项目看板](../../src/Platform.Web/ClientApp/src/features/projects/components/GroupedBoard.tsx)：项目管理的默认视图，共用上方 `WorkspaceToolbar` 与筛选条件。
  - 上半部分依次为[季度预测与商机保有量](../../src/Platform.Web/ClientApp/src/features/projects/components/QuarterForecast.tsx)（左侧展示当季目标、当前完成、预测完成双段进度、重点保障与预测毛利及报价覆盖数，右侧用 `BusinessTable variant="metrics"` 并列对比本季与下季商机保有量及 10% 缺口，底部横排周/月新增、本季即创即签与下季预计签约）和四栏组合概览带（商机总额与进行中/合同金额、复用 `DistributionRing` 和共享图例的可点击项目结果分布、可交集筛选的预签月份前四条形对比、以业务当日为基准的 2×2 重点关注信号）。
  - 下半部分按 2:1:1 宽度比例依次排列冲刺、高风险、必签三栏，各栏顶部以细语义色条区分并展示全量计数与金额。冲刺宽栏采用三列横向条目（项目/客户、阶段进度或完结结果与低风险徽标、金额/销售与逾期高亮日期），高风险与必签窄栏采用双层紧凑条目；每栏独立滚动和紧凑翻页，被状态筛选排除时明确提示且不发请求。点击栏头展开按钮可隐藏上半汇总、通栏展示含项目类型与最近更新的完整列表，收起恢复原视图；从详情原路返回恢复筛选、展开栏、各栏页码与滚动位置。见[业务字段与交互](../business/projects.md#项目看板)。
- [建档弹窗](../../src/Platform.Web/ClientApp/src/features/projects/components/ProjectEntry.tsx)：列表新建、`/projects/new` 和编辑资料共用 `DraggableModal`。用 `AppSelect` 选择客户和负责销售，联系人和渠道使用可搜索、可逐项移除或清空的 `AppMultiSelect`，底部用 `FormActions`。联系人至少选一位，缺少资料时可另开客户页面补充。渠道选填，仅展示该客户的关联渠道，无渠道权限不显示该字段。更换客户清空两类选择，编辑时保留原顺序，失效项须先移除或重选。状态和类型用单选 `AppSelect`，预签时间用 `WorkDatePickerInput`，矮窗口内日历末行仍可选。末行用 `Switch` 设置「重要项目」，仅选中「冲刺」时在同一行显示「低风险」。见[建档与标记规则](../business/projects.md#建档联系人和阶段数据)。
  - 状态、类型、商机金额和预签时间均必填。新建时四项留空，编辑时[回显已保存值](../../src/Platform.Web/ClientApp/src/features/projects/model/workflow.test.ts)，无需重选。类型按[允许范围](../business/projects.md#项目类型与阶段路径)列出，只有一种时保留原值并禁用。漏填时就近提示并聚焦首错，字段及联动规则见[项目建档](../business/projects.md#建档联系人和阶段数据)。
- [项目基本信息](../../src/Platform.Web/ClientApp/src/features/projects/public/ProjectFile.tsx)在 `WorkspaceToolbar` 内使用一条浅色差摘要栏。标签配轮廓图标，字号 `14px`；值用 `16px` 半粗体，编号用 `15px` 等宽字，金额用 `18px` 主题色数字。中文摘要横排时，编号、状态、类型、金额和日期按内容留宽，客户、联系人和负责销售共享剩余空间。宽度不足时按字段整组换行，八项基本信息排为 4＋4 项；更窄的容器继续减少列数。长名称允许换行，不截断。多位联系人按选择顺序显示；有权限且项目关联了渠道时，渠道标签和全称同排，长名称可换行。五个详情标签（含报价单列表）共用完整摘要，进入独立报价单后隐藏摘要。
- [项目进展](../../src/Platform.Web/ClientApp/src/features/projects/components/ProjectJourney.tsx)：默认横向，可在左下角账号菜单的「个人配置」中切换项目进展布局。用 `SegmentedControl` 选择横向或纵向，保存后按登录账号生效，不在网址中指定。纵向布局在项目头摘要下方，左侧阶段节点以 `2px` 竖线沿圆心对齐连接。已完成阶段保留浅绿色圆底编号，右下角叠加绿色勾选角标；完结节点保留旗帜。当前阶段使用主题色实心数字圆和「当前」标记；切换查看只改变整行高亮，不改变节点状态。按[项目阶段路径](../business/projects.md#项目类型与阶段路径)从 1 连续编号，简化流程也不跳号。未到达的节点不可选。项目资料单独编辑，阶段输入不与资料表单混放。
  - [横向进展](../../src/Platform.Web/ClientApp/src/features/projects/components/HorizontalStages.tsx)在摘要下按路径从左至右排列节点，各列下方对齐该阶段的确认事项。标准流程六列、简化流程三列；窄容器只在阶段区横滚。下方共用原阶段资料、单据与操作，不在右侧重复清单。当前列显示草稿，历史列显示已保存的勾选，未来列禁用且不显示回退前的勾选。完结交付事项仅赢单可勾选。所有项目入口共用[同一账号的布局](../business/projects.md#项目进展布局)，在详情内切换布局不重置当前阶段草稿。
  - 可编辑阶段的每个字段独占中间编辑区一整行，不并排压缩。标签与只读标题共用 `16px` 字号和主题色短竖条，保留必填标记。正文用 `16px`，多行输入随内容增高。需求识别按[阶段字段顺序](../business/projects.md#建档联系人和阶段数据)展示七项资料。编辑标签和只读标题均保留完整的括号说明，窄容器内自然换行。
  - 右侧将确认清单和报价放在同一浅底栏内，留白分区，单据标题、状态徽标和操作对齐。确认清单展示已确认数、总数和进度条，编辑时分行勾选。简化流程尚无已保存报价明细时，需求识别只读。「引导采购」的短文本输入框从一行起随内容增高；报价状态和编制或查看入口与列表一致，自动引用已通过且未撤回的单据。报价生效时，「引导采购」和「制定投标策略」的右栏在单据下方分两行显示[毛利金额和毛利率](../business/projects.md#项目毛利)，数值右对齐。按[推进与审批条件](../business/projects.md#使用流程)提示下一步：标准流程为制定投标策略，简化流程为「进入项目完结」。修改后标题旁标记「未保存」。底部只列数量大于零的待办，信息齐全后提示保存、推进或报价审批状态。保存与推进始终分开。
  - 两条路径都先进入「项目完结」节点，在原工作区用 `Radio.Group`、`WorkDatePickerInput`、文本输入框和多行输入框填写结果及总结。仅赢单显示实际签约金额和三条交付确认事项。保存后可继续修改，`DraggableModal` 和 `FormActions` 仅用于最终核对与确认，终态仍在同一节点展示只读结果，不增加额外节点。
  - 历史阶段只读。只读字段用三级标题，正文与标题文字左对齐，保留换行、行高 `1.8`，字段间只用留白，不画横向分隔线。右侧确认清单只读时保留可读对比度。查看和回退操作放在阶段标题行右端、确认事项上方。查看历史时，眼睛图标的「查看当前阶段」或「查看完结结果」只切换视图；弯箭头图标的「将项目退回此阶段」另开确认窗，列明起止阶段。在当前阶段点「回退项目阶段」可用 `AppSelect` 选择以前的阶段，默认上一阶段。回退复用 `DraggableModal` 和 `FormActions`，明确说明资料保留及重新审批的影响，确认后才更改进度。权限和限制见[阶段回退](../business/projects.md#阶段回退)。
- [项目分析(C631S)](../../src/Platform.Web/ClientApp/src/features/projects/components/ProjectAnalysis.tsx)：位于「项目进展」右侧，`?view=analysis` 可直达。`WorkspaceToolbar` 提供刷新和编辑项目资料，下面显示得分、赢率分档、录入与达成计数。[分析概览](../../src/Platform.Web/ClientApp/src/features/projects/components/AnalysisOverview.tsx)用 Mantine `RingProgress` 按要素等分，中心和外部标签分别反映不同目标，箭头依次连接三环。项目摘要放在三环下，不在页首重复。三张 `BusinessTable` 按「分析维度、分析要素、信息录入、目标是否达成」展示 7、4、3 项；要素下直接显示引导问题，悬停或聚焦问号可查达成标准。直接用 `Textarea` 和 `Switch` 维护同一份草稿。完结或无编辑权限时只读，仍能查看存档。
  - [历史存档](../../src/Platform.Web/ClientApp/src/features/projects/components/AnalysisHistory.tsx)仅展示当前项目的存档时间和得分，点击后在 `DraggableModal` 中查看只读快照。底部 `FormActions` 区分取消、存档与普通保存；长表保留表头和操作区，避免遮住聚焦控件。切换详情标签、离开项目或取消修改通过 `useWorkspaceGuard` 保护草稿。见[项目分析业务规则](../business/projects.md#项目分析c631s)。
- [跟进记录](../../src/Platform.Web/ClientApp/src/features/projects/components/ProjectFollowUps.tsx)：项目内标签位于「项目分析(C631S)」之后。项目摘要下的 `WorkspaceToolbar` 左侧显示标题和总条数，右侧按权限提供唯一的「新增跟进」入口。`RecordList` 按[跟进顺序](../business/projects.md#跟进记录)排列为时间线，记录间保留竖向连线和留白，不画横向分隔线。左侧显示跟进日期和星期，首条标注「最新」。右侧将录入时间紧跟在录入人后，再按选择顺序列出客户联系人和每家渠道对应的联系人。未选项和无权查看的渠道不占位。「跟进内容」和「下一步计划」使用相同版式。标题分别配对话框和小旗帜图标，正文各自在对应标题下方另起一行，与标题文字左对齐。两段正文字号和行距一致，不给计划单独铺底色；未填写计划时不占位。两段长文都保留换行，窄容器将日期移至正文上方。跟进不与系统操作记录混排。
  - 新增使用 `DraggableModal`，包含跟进日期、跟进对象、跟进内容和下一步计划。项目详情和看板共用跟进对象字段，使用可搜索、可清空的 `AppMultiSelect`。客户联系人和渠道至少选择一类。选中渠道后，每家渠道分别展示带渠道全称的必填联系人多选框；取消渠道时移除对应字段和选择。打开时聚焦跟进内容，保存成功回到当前标签。
- [报价单列表](../../src/Platform.Web/ClientApp/src/features/projects/components/BidList.tsx)：项目内「报价单」标签（`?view=quote`）只显示列表，不默认打开末单。`WorkspaceToolbar` 放计数、`SearchInput` 和按权限显示的「新建报价」。`BusinessTable` 按创建倒序一行一单，标明已生效的报价，整行链接进入详情。返回恢复搜索、滚动和仍存在的原行焦点。删除后回到列表，不打开相邻单据。
- [独立报价单](../../src/Platform.Web/ClientApp/src/features/projects/components/BidDesk.tsx)：带 `quoteId` 时隐藏项目标题、标签和摘要，只保留网站侧栏。`DetailBackLink` 与单号、状态同排，项目内返回报价单列表，从审批收件箱进入则原路返回。`WorkspaceToolbar` 可快速定位到概览、产品明细、计价与折扣、配置说明和合同链，下方保留审批预览或轨迹。概览使用 `MetricLabel` 显示采购成本、含税报价、毛利金额和毛利率。
  - 有权限时，打开、新建或复制「编制中」报价即能录入。底栏显示即时金额和「保存报价」，保存后保持可编辑；有未保存内容时可撤销更改，离开前须确认，复制前须保存或放弃修改。仅符合条件时提供提交审批。删除、提交和撤回须确认，[审批限制](../business/projects.md#独立报价单)不因页面切换而改变。
  - 产品组用 `AppSelect` 选择分类，用 `BusinessTable` 编辑物料。可[导入合同清单](../business/projects.md#导入合同清单)，使用 `DraggableModal`、`FileInput`、`BusinessTable` 和 `FormActions` 预览采购明细，明确提示替换已有明细。[计价与分类汇总](../../src/Platform.Web/ClientApp/src/features/projects/components/QuotePricing.tsx)通过 `SegmentedControl` 切换按销售单价、按分类总价和按整单总价。三类原厂折扣率独立填写，仅作记录，不参与计价。
  - 页头「导出报价单」在 `DraggableModal` 中用 `BusinessTable` 预览[对外报价](../business/projects.md#导出对外报价单)。预览区是纸面效果，按模板的宋体、白底细框、列宽比例、行高、合并范围和金额格式展示，不用普通列表的斑马纹和行距。预览和下载共用九列清单，包含分组、计价物料、说明、备注和大小写合计，不加报价对象或日期。没有原始行记录时可用 `FileInput` 选择相符的原清单恢复版式。`FormActions` 提供取消和下载，关闭预览不清空当前编辑。
  - [合同链](../../src/Platform.Web/ClientApp/src/features/projects/components/ContractChain.tsx)用 `BusinessTable` 展示签约层级、渠道、角色分工、中标方、成交金额、毛利金额和毛利率。默认只有我司出货；「新增渠道」在末尾追加一行，`ConfirmRowAction` 确认后删除指定渠道。渠道列使用可搜索的 `AppSelect` 引用渠道档案，排除其他行已选渠道；失效项保留全称并提示重选。`AppMultiSelect` 多选分工，同组 `Radio` 单选中标方。三项金额与比率联动，修改我司行会重新分摊报价，见[签约与计价规则](../business/projects.md#合同链与利润分配)。
- [审批收件箱](../../src/Platform.Web/ClientApp/src/features/projects/public/ReviewInbox.tsx) 分待办和已办，点击整行直达指定报价单。地址携带审批来源、报价单 `quoteId` 和非默认的范围与页码；同一标签页返回时另恢复滚动位置及仍存在的原行焦点。本人决定和整单状态分列。报价预览显示匹配的路线名称和来源，审批轨迹显示该单提交时的路线和节点，撤回后仍可查看已处理节点及撤回信息。
- [审批设置](../../src/Platform.Web/ClientApp/src/features/projects/public/ApprovalFlow.tsx) 左侧用 `NavigationTree` 搜索和切换路线，标示全局默认；右侧编辑路线名称和竖向审批层级，层级名、审批人和调序操作同行。管理员从「用户指派」按用户查找，点击整行在弹窗中用 `AppSelect` 单选路线或恢复跟随默认，选择仅更新草稿。切换路线与指派时保留各自修改，页头统一保存或放弃，校验失败切到首错并定位字段。匹配及生效规则见[项目业务规则](../business/projects.md#审批路线与用户指派)。

## 市场计划

### 计划看板

- 两个[看板工具栏](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanBoard.tsx)左侧用 `SegmentedControl` 选择周度（默认）、月度、季度或年度，`PeriodTools` 显示对应日历，后接刷新按钮。团队在刷新前用 `AppSelect` 选组，单组只显示名称，换周期保留所选组。仅个人看板右侧提供「新增跟进」。
- 本人、全组和只读成员共用[单周期目标摘要](../../src/Platform.Web/ClientApp/src/features/marketing/components/BoardTargets.tsx)。业绩、毛利和商机金额在同一浅底栏内横排，突出完成值，弱化斜线后的目标值。中文共用末尾单位：业绩、商机用「万元」，实际毛利 / 预估毛利用「元」。亏损用负号和风险色，负达成率仍显示，进度条按零绘制。达成率配细进度条，零目标显示「—」且不画进度条。仅周度在摘要右侧用 `RingProgress` 对照任务执行率与已完成项数。各项共用同一中性表面，用留白区分，执行环不设独立背景；环和进度条统一使用当前品牌色与中性底轨，刻度随日夜主题变化。环与进度条按真实数据绘制，装饰弧线不表示趋势或时间进度。各指标整块打开明细，窄容器分行。区块标题 `18px`。以万元展示的金额、百分比按原值汇总、计算和排序后固定显示两位小数，毛利按元显示至多两位小数，数量仍为整数，不改变计划管理的金额精度。
- [个人看板](../../src/Platform.Web/ClientApp/src/features/marketing/components/BoardResults.tsx)的「我的目标」标题旁提供当期「计划制定」和「计划检视」入口；未建、待制定时用 `Empty` 提示状态并提供对应操作，不画假零。已制定时展示复盘状态和复盘日期或截止日。仅周度在统计下方横排「本周工作」的三类实际进度，整项可查看原始业务明细。目标为 1–24 项时按计划项数分段，更多时使用连续进度条，零目标不画条。实际商机按新增项目统计，不计入任务执行率。
- 个人、全组与只读成员在目标下方共用[计划完成统计](../../src/Platform.Web/ClientApp/src/features/marketing/components/BoardCompletion.tsx)。宽容器左侧突出完成率、总数及已完成、未完成、已说明、待说明四个计数，右侧按类别展示明细；不足 `72rem` 时摘要移至表格上方。商机工作、项目推进和关键人突破共用主题色，通过图标形状和名称区分，不为类别分配额外颜色。成员完成分布用同色实心、半实心、空心及弱化标记，始终保留名称与数值。待说明、逾期等状态保留语义色。按数量或 `BusinessTable` 的工作类别打开 `DraggableModal`，用 `SegmentedControl` 切换完成与说明状态、`AppSelect` 筛选未完成分类、`SearchInput` 搜索项目、客户或成员。明细按待说明、已说明、已完成排列并用 `ListFooter` 分页。见[统计口径](../business/marketing-plans.md#计划完成统计)。
- [团队看板](../../src/Platform.Web/ClientApp/src/features/marketing/components/BoardTeam.tsx)的全组目标旁显示计划覆盖与复盘状态，统计下方通栏展示 `BusinessTable` 成员表。表头上方按计划列完成分布，成员行用姓名首字辅助识别，完整姓名为只读明细入口，旁列复盘状态、完成项数与未完成数。当前排序列在百分比旁显示对比条，零目标不画条，超额只截断条长，不截断数字。表格只列其他成员，分页不影响汇总。周度按业绩达成率降序，商机金额旁显示商机数量，末列显示本周任务进度。其他周期按商机金额达成率降序，不混入周度任务或数量。见[统计与查看范围](../business/marketing-plans.md#计划看板与查看范围)。
- 整行打开成员只读看板，沿用当前周期，仅周度附本周工作明细，不提供新建、填写或编辑。本人、成员及全组合计的指标可打开[看板明细](../../src/Platform.Web/ClientApp/src/features/marketing/components/BoardDetails.tsx)，从成员弹窗打开第二层 `DraggableModal` 时隔离下层。商机数量与金额共用明细，业绩和毛利明细分别列赢单项目、完结日期及含税金额或实际毛利，项目推进看项目与跟进状态，关键人突破只展示客户、计划成员和进度，不展示联系人或描述。用 `SearchInput`、响应式表格和 `ListFooter`，工作任务明细另用 `SegmentedControl` 筛选执行状态，合计覆盖全部命中记录。搜索框内 Escape 先清空非空搜索，再逐层关闭并恢复原入口焦点。
- [新增跟进](../../src/Platform.Web/ClientApp/src/features/marketing/components/FollowUpWorkbench.tsx)用宽 `45rem` 的单栏 `DraggableModal`，不设左右分栏、周次标题、计划内外列表或历史摘要。首行客户 `AppSelect` 和日期 `WorkDatePickerInput` 按 7:3 排列，打开聚焦客户。选定客户后，下一行用等宽 `SegmentedControl` 选择商机来源、关键人突破或项目跟进。客户和关联项目都在[下拉内搜索及滚动加载](../../src/Platform.Web/ClientApp/src/features/marketing/components/FollowUpTargets.tsx)。
  - 项目跟进先显示关联项目，再复用项目详情的[跟进字段](../../src/Platform.Web/ClientApp/src/features/projects/public/ProjectFollowUpFields.tsx)；另外两项复用客户跟进字段。客户联系人和渠道并排，所选渠道的联系人各占一行。商机来源无渠道权限时显示通栏客户联系人；关键人突破并排显示联系人和突破结果。跟进内容和下一步计划始终通栏。底部 `FormActions` 吸附展示取消、保存并继续和保存。换客户、项目或离开时用 `useWorkspaceGuard` 保护输入。见[连续录入、保存与权限](../business/marketing-plans.md#看板快捷跟进)。

### 计划管理

- [计划管理主页](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanList.tsx)用 `WorkspaceToolbar` 放状态筛选、`RefreshButton` 和唯一的「新建计划」按钮。空态、状态筛选和日历视图均保留此按钮，直属下级列表不再提供新建入口。全部视图左侧是单列[计划目录](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanCalendar.tsx)：`YearField` 切换计划年度，未建年份不可选，年度、季度、月用 `NavLink` 各占一行。只列已建周期，季度和月按时间正序。选择季度时同步切换右侧并展开该季月份，其他季度收起；再点已选季度可单独开合，没有月份的季度不显示箭头。选月时保持所属季度展开，选择年度收起全部季度。仅选中行有浅底和侧边标记，本月所在季度收起时标注本季度。点击目录不进入详情。首次进入默认定位本周所在的月份并标明本周；未建本周则依次定位本月、本季度、今年。跨年周归入周一所在年和月。没有当期计划时默认显示已建的最新年度。层级不完整时提示重试，不生成占位行。
- [所选计划与直属下级](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanLedger.tsx)：右侧标题旁和直属下级 `BusinessTable` 的周期列分别提供「计划制定」和「计划完成」，前者直接编辑，后者进入复盘。两项任务独立，不用整行点击替用户选择。待制定时禁用「计划完成」，不显示假零。已制定计划沿用看板指标标题，完成金额和目标按基线对齐，达成率用同一品牌进度条，零目标不画条。季、月展示商机目标分解；周另列实际金额占月目标比例。按周期正序，不跨期相加。
- [新建计划](../../src/Platform.Web/ClientApp/src/features/marketing/components/NewEntry.tsx)：列表、看板或未建周期统一进入 `DraggableModal`。首行用 `SegmentedControl` 选择计划类型，年、季、月、周分别用 `YearField`、`QuarterField`、`MonthField` 和整周高亮的 `DateField` 选择周期。无计划时默认今年；目录选中上级时优先建议本期或首个未建的历史下级，可改选其他类型和周期。按[创建规则](../business/marketing-plans.md#创建和查看)禁选未来日期；看板仍可浏览未来周期，但未开始的周期不提供新建入口。看板与新建弹窗均只用日历选期，不设额外的上下期或回到当前周期按钮。只选择类型和周期，不填写目标或工作项。底部 `FormActions` 只有「取消」和「创建」。缺少上级或周期已建时提示原因并禁用「创建」，不提供定位或另建上级按钮。Escape 先收起选择器，取消后焦点回到新建按钮。创建成功直接进入制定页，返回时清除筛选并定位新计划，周计划定位到归属月的对应行。
- [计划制定与计划完成](../../src/Platform.Web/ClientApp/src/features/marketing/Plans.tsx)是两个独立工作区，不能互相切换。`WorkspaceToolbar` 左侧为唯一的返回入口 `DetailBackLink`、页面标题、计划类型和周期，右侧只有「保存」操作，有改动时在其旁提示「未保存」。保存后留在当前页面和类别，允许继续修改。`useListReturn` 恢复日历周期、筛选、对应的入口焦点和滚动位置；`useWorkspaceGuard` 保护未保存的输入。共享[工作类别分栏](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanGroup.tsx)，左侧纵向 `Tabs` 支持键盘切换，右侧只挂载当前类别，长列表在右侧滚动。
- [计划表单](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanEditor.tsx)直接在页面内填写。待制定条目打开空表，已有计划直接回填，历史计划同样允许编辑。[金额表单](../../src/Platform.Web/ClientApp/src/features/marketing/components/AmountFields.tsx)复用主题 `TextInput`，年、季、月并排手填业绩金额、预估毛利和商机金额，不提供新增商机或数量输入。季、月注明上级商机金额和只读占比。各周期业绩和商机以万元为单位，预估毛利必填正整数元，待制定时留空。周计划商机工作填写业绩目标和预估毛利，旁列由商机明细汇总的只读金额目标、实际数量、金额和占月目标比例。[共用草稿](../../src/Platform.Web/ClientApp/src/features/marketing/hooks/usePlanForm.tsx)保持各类别输入，切换不提交；保存时金额无效则切回首栏，聚焦首个出错字段。
- [计划明细](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanItems.tsx)复用 `BusinessTable`，点击新增或整行打开[明细表单](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanItemEditor.tsx)。`DraggableModal` 打开时隔离原表单，`AppSelect` 搜索客户或项目；选择客户后 `AppMultiSelect` 可多选联系人，选择项目后提示阶段在保存计划时记录，目标可选当前阶段或后续阶段。编辑保留原项目时显示首次保存时的阶段。商机必填商机名称和商机金额（非负整数万元），空值不可提交。三类都填写描述。确认只更新当前周期草稿，移除需二次确认，离开保护未确认的修改；关闭回到原入口。见[保存与边界](../business/marketing-plans.md#保存与边界)。

### 计划完成与复盘

- 计划管理用 `SegmentedControl` 筛选全部、待制定、待复盘（含逾期）、逾期、已复盘。非「全部」时按年、季、月、周分组，保留完整周期和复盘截止日期。清除筛选后恢复原日历周期。提醒不限制编辑。
- [计划完成](../../src/Platform.Web/ClientApp/src/features/marketing/components/PlanReview.tsx)只核对商机工作（仅周）、项目推进和关键人突破。类别摘要显示已完成数和计划数。无目标达成看板、完结总结、暂存或归档操作。项目名可进入跟进记录，从项目返回原复盘。
- [工作核对](../../src/Platform.Web/ClientApp/src/features/marketing/components/ReviewWork.tsx)用 `AppSelect` 为一项商机单选对应项目。不匹配时用 `Radio.Group` 选未完成原因，并填原因说明。项目推进和关键人突破自动判断，未完成只填原因说明。已完成项没有原因输入；保存时定位首个无效字段。规则见[计划完成](../business/marketing-plans.md#计划完成)。

## 组织树加列表

用户组与角色组用 [DepartmentTree](../../src/Platform.Web/ClientApp/src/features/admin/components/DepartmentTree.tsx) 适配共享侧栏树 `NavigationTree`。侧栏即时切换与表单暂选确认的区别见[组件选型](components.md#按用途选型)，工作台尺寸参考 [Users.module.css](../../src/Platform.Web/ClientApp/src/features/admin/Users.module.css)。

- 左栏250–290px；右栏 `minmax(0,1fr)`，高度基线 `max(520px, var(--app-workspace-body-height))`，可用高度由公共容器扣除顶部、标题行、正文间隔和底部留白。两栏用留白分开，不套两张阴影卡片。
- 树行至少36px，缩进12px；特殊筛选在树顶，选中用浅主题底和主题字。
- 仅树节点操作在悬停、焦点或选中时显示，无悬停设备始终可见。用户与角色表格的操作在记录弹窗内。
- 左右栏的主标题与搜索框分别对齐；右侧预留两行标题高度，避免切换时列表上下跳。搜索可伸缩，状态宽140px，刷新40×40px。当前用户检索防抖300ms、每页30条是模块现状，不强加给所有列表。
- 较窄桌面保留用户身份，其他字段可横滚；重置和删除确认使用能区分同名用户的账号信息。组织树长名称可查看完整路径，角色组区分直属与含下级的结果数。
- 权限目录是只读列表，权限名称与代码分别对齐，不加操作列；角色管理沿用组织工作台模式，权限摘要与继承说明分层展示。角色继承、分组、保护账号等规则见[权限业务](../business/permissions.md)。

## 服务工单

- 列表沿用[汇报页壳](#页面壳与导航)，不重复显示带图标的大标题。工具栏与列表直接铺在主表面，不套卡片。左侧依次为搜索、状态、产品线、更多筛选和刷新；有生效条件时可清空筛选。右侧以「新增服务工单」为主操作，其左侧的「产品线管理」保留包装盒轮廓图标，点击打开页内弹窗，不切换路由或重置筛选。
- 「更多筛选」展开问题等级和「日期」范围，使用[双月范围选择器](components.md#日历外观)，允许单独填写起始或截止日期。收起后列出已生效的高级条件，可逐项移除，焦点回到展开按钮；清空全部后聚焦搜索框。列表和筛选的「日期」均指工单开始日期，详情、编辑表单及跟进的日期含义不变。
- 宽列表依次展示客户、产品线、问题等级、日期、状态，整行进入工单详情。客户名称下方用次级文字展示工单编号。`TicketPriority` 等级徽标与说明首行对齐，P1 使用风险色，其余保留等级文字和中性底色。说明使用正文字号，过长时在列内换行，不横滚。用浅表头、隔行色差与悬停反馈区分记录，不画逐行线。单页只显示工单总数，多页再显示每页条数和分页。
- [产品线管理](../../src/Platform.Web/ClientApp/src/features/serviceTickets/components/ProductLinesModal.tsx)始终从目录打开。没有记录或删除最后一条时显示「暂无产品线」，仅点击「新增产品线」后打开新增表单。搜索、刷新和新增位于可滚动目录上方，有记录时在下方展示分页和计数。无匹配时可清除搜索；搜索框有文字时 Escape 先清除搜索，不关闭弹窗。
- 产品线目录占第一层并保留搜索、分页和滚动位置。点击整行打开详情，新增、编辑、删除确认或放弃确认相互替换，共用第二层，不另叠新窗口。第二层打开时目录暂停交互，继续编辑保留原草稿和错误；保存或取消后焦点返回相应入口。删除提交期间锁定确认窗口。
- 桌面列表容器较窄时，客户通栏，产品线、日期、状态同排，等级通栏。列表保留次级编号，单行等级说明与等级徽标居中，详情的多行说明按首行对齐。
- [工单详情](../../src/Platform.Web/ClientApp/src/features/serviceTickets/TicketDetails.tsx)页首提供返回列表、客户名称链接、可复制编号、状态与工单操作。有简称时另列全称，不在摘要中重复客户名。编号和状态共用 `lg` 徽标与 `md` 圆角，空间不足时一起折到标题下方。下方横排工单类型、产品线、问题等级、开始日期与联系人。摘要字段名与值均用 `md` 正文色，字重分别为 600 和 400；问题等级使用 `lg` 徽标，与说明首行居中对齐。等级说明占较宽一列，多电话纵向对齐。
- 详情按日期倒序通栏展示跟进记录：左侧沿时间轴排列日期、时段，右侧显示处理方式和正文，末尾标明录入与修改信息。窄容器内日期移至正文上方。多条记录时，吸顶标题行提供可搜索的日期定位，按日期跨页跳转并聚焦目标，不筛掉其他记录。长记录从日期开始读，单页不重复显示计数。页面不再展示今日状态、工单级录入和修改信息或处理历史侧栏。
- 处理中工单在跟进记录标题行右端提供「新增工作记录」，新增与编辑复用同一表单弹窗。仅「创建并开始跟进」成功时直接打开一次新增弹窗。保存成功关闭并定位到记录。已完结时隐藏新增和行操作，在摘要下通栏展示当前只读结论、操作人和时间。
- 冲突按字段对比本人输入和最新记录，使用名称、单位和本地化枚举，不直接堆叠内部编号。
- 新建和编辑复用[共享表单弹窗](components.md#弹窗与提交状态)。依次显示客户、联系人、工单类型和开始时间；选定故障处理后才显示产品线和问题类型，字段按两列排布，组间以留白区分。编辑跟进、完结和重新打开沿用表单外观；比较、删除和放弃修改使用紧凑外观。
- 版本冲突和提交结果未知分别提供提示与[恢复动作](../business/service-tickets.md#并发恢复和草稿)，不当成普通失败处理。字段、权限与日期见[工单业务文档](../business/service-tickets.md)。

## 其他页面

个人资料表单与标题左对齐、最大宽度 600px；容器宽度达到 `64rem` 时账号安全区域并列在右，否则按顺序纵排。邮箱与修改入口相邻，安全操作独立于资料提交。通行密钥列表整行打开该设备的详情，重命名和移除从详情弹窗发起。系统日志在可用工作区高度内滚动，保留吸顶表头及独立的游标翻页；时间弱化为等宽文本，级别和任务状态分开标识，点击整行在弹窗中查看日志全文。系统设置按网格与分组组织，帮助文字贴字段，保存操作在表单末尾靠右，不遮盖输入。
