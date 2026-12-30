# 客户业务

[模块地图](../architecture.md) · [列表页面模式](../design/patterns.md)

## 当前规则

- 入口「往来单位 → 客户」（`/customers`）。新增客户填写客户名称（全称）和状态（登记状态），状态默认为正常；整行直达 `/customers?customer={id}`，在客户详情发起基础信息编辑，仍走 `/base`，不通过整条覆盖修改简称。客户简称、关联渠道、联系人属于扩展信息，分别从详情维护，独立保存。
- 基础信息还可填写统一社会信用代码（`creditCode`，最多 64 字）、所属行业（`industry`，200 字）、地址（`address`，500 字）和备注（`notes`，2000 字）。`POST /api/customers`、`PUT /api/customers/{id}` 和 `PUT /api/customers/{id}/base` 均去除这些字段的首尾空白，空白、`null` 或省略按空值保存。详情在 `customer` 内返回这四项，页头只展示已填写的项，列表不增加列。
- 客户、详情和联系人表单以本次打开时的值为准；未改动或改回原值直接关闭，有修改时按 Escape、点取消、关闭弹窗或通过站内导航（含浏览器后退）离开当前客户页面须确认；刷新或关闭标签页使用浏览器离开提示。继续编辑保留输入，放弃只清除当前表单的修改，不撤销其他模块已保存的数据。
- 详情或联系人刷新暂时失败时，保留当前客户已有数据和编辑内容，允许局部重试；首次加载失败不展示空结果。读取返回 401、403 或 404 时清除该资源的旧数据并关闭对应编辑器；后续临时错误不恢复旧数据或编辑入口，直到重新读取成功。切换客户不沿用上一位客户的资料、联系人或表单。
- 标准连字符格式的客户 GUID 统一用小写作为详情及联系人读写缓存键，其他编号保持原样。编辑成功后先按编号回写已确认的字段，再后台刷新；详情的基础信息和简称只回写各自字段。刷新失败或旧请求迟到不回滚已确认值。若保存前轮询已发现当前编辑范围的数据变化，保留输入并提示重新核对，不用旧表单覆盖。此检查只针对前端已知变化，不是服务端版本锁。
- 接口要求有效登录，写请求要求防伪令牌。客户资料不按记录所有者区分；关联渠道和项目分别遵守对应的模块权限。
- 客户名称必填、去首尾空格，数据库唯一。简称可空，清空并保存等于移除独立简称记录。列表首列与详情主标题始终使用客户名称，不由简称替代。列表和详情均显示状态，包括正常；状态取值由请求模型校验，不用占位文案提交。登记信息尚待核实时可选「未核实」（`unverified`），不等同于正常或异常。工单和项目的客户候选显示规则不变。
- `GET /api/customers` 的 `search` 按客户名称或简称做不区分大小写的字面子串匹配，`status` 只接受有效登记状态，省略表示全部。两项取交集，先筛选再计数和分页；`contactCount` 只统计该客户的联系人数量，不按电话计数。列表按创建时间倒序，新增成功回到未筛选首页；联系人按创建时间正序，新增后转到末页。
- 一个客户可有多个平级联系人，每位联系人只归属一个客户。联系人查询和修改同时限定客户编号，不能跨客户访问。新增资料不改变项目、工单的联系人候选规则。客户模块写入使用事务/客户行锁协调并发删除。
- 从客户详情发起删除并确认，使用该客户的写入令牌。成功或服务端已找不到该客户时，清理对应详情和联系人缓存，按编号回写各列表并返回原范围。失败保留信息，禁止重复提交。删除客户级联删除简称、联系人及独立客户跟进。被项目或服务工单引用的客户、被服务工单引用的联系人禁止删除并返回冲突。不要只根据前端列表决定是否可删。
- 客户和联系人列表当前每页30条。全称重复由数据库约束兜底，并发重复返回冲突；记录已删除返回未找到。
- 换页只保留展示区域及工具位置，不沿用上一页客户、联系人、总数或操作。删除确认后按编号移除旧记录，依据最新总数校正越界页；编辑未结束时不强行跳页。简称与基础资料的窗口退场保持本次编辑模式，下一次打开再绑定新表单。

### 联系人通用规则

客户、渠道和供应商联系人共用[请求校验与写入规则](../../src/Platform.Web/Features/Customers/Models/CustomerModuleModels.cs)和[数据库约束](../../src/Platform.Web/Infrastructure/Database/Schemas/CustomerContactSchema.cs)。

- 姓名必填；称呼、职务、性别（男／女）、是否在职（是／否）、邮箱、对我司态度及备注选填。性别和是否在职不预选，可清空；未填写不等于不在职。对我司态度和备注各为不超过 1000 个字符的独立文本。列表完整展示已填写的内容。
- 电话选填，最多 10 个。新增和编辑必须提交 `phones` 数组，不能省略或传 `null`；无电话或清空电话时提交 `[]`，读取时也返回 `[]`。表单保留一个空输入框表示无电话；添加多行后每行都须填写。数组内每项须是有效号码，不能为 `null`、空白或去首尾空白后重复。
- 邮箱可不填，填写时为 1 至 10 个有效地址，单个最长 254 个字符。同一联系人内按去首尾空白、忽略大小写判重，保留原始大小写和顺序。表单提交时跳过空白邮箱，全部清空后提交空数组。不同联系人可共用邮箱。
- 电话和邮箱分别计数，提交时逐项提示错误并聚焦首个错误字段；重复项指向第一次出现的序号。校验失败后，修改、添加或移除均按当前顺序重新校验。
- 编辑联系人时整条替换。除 `phones` 外，选填字段省略或传 `null` 都会清空原值，邮箱也可传 `[]` 清空，读取时无邮箱返回空数组。

## 关联渠道

- 客户可不关联渠道，也可关联一个或多个已有[渠道](channels.md)，同一渠道可关联多个客户。新客户默认无关联。只有管理员或具有 `channels.access` 的用户能查看和设置关联；客户详情顶层 `channels` 对有权限的用户返回渠道编号和当前全称的数组（未关联为 `[]`），无权限不提供渠道信息或数量。
- 打开[设置关联渠道](../../src/Platform.Web/ClientApp/src/features/customers/components/CustomerChannels.tsx)时从 `GET /api/channels/options` 读取全部候选，不受渠道列表分页或筛选限制。按全称搜索，可逐个取消或清空。保存通过 `PUT /api/customers/{customerId}/channels` 单独提交 `channelIds` 数组，空数组请求解除全部关联，不删除渠道。省略、重复或不存在的编号不写入，失败不部分替换。
- **解除关联前检查全局引用**：服务端只检查本次准备移除的渠道。其他客户关联、项目（含已完结项目）、[项目跟进历史](projects.md#跟进记录)、[客户跟进的商机来源](#独立客户跟进)、渠道联系人，任一处引用都会阻止移除，不按操作者的可见范围过滤。若有多个客户关联同一渠道，各客户均不能单独解除。保留已有渠道或新增关联不受此限制。
- 保存时在同一事务中锁定客户和涉及的渠道，再检查引用。任一项被引用，整批返回 `409`，响应 `data` 仅列出被阻止移除的渠道编号与全称，不提供引用方详情。弹窗保留当前选择，重新选回这些渠道后可保存其他改动。
- 按编号集合判断是否修改，选择顺序和渠道更名不影响关联。编辑中已知的关联变化阻止旧表单覆盖，候选失效时不静默移除。保存成功仅回写当前客户的渠道。删除客户或渠道时级联清理对应关联，不删除另一侧的业务记录。删除渠道不改写已保存的客户跟进或项目跟进。

## 客户档案与关联数据

- `/customers?customer={id}` 默认显示全部时间的客户概览。`tab=contacts`、`tab=projects`、`tab=tickets`、`tab=follow-ups` 分别查看联系人、关联项目、服务工单和客户独立跟进。客户详情的 `counts` 提供各标签全部时间的总数，不随概览筛选或明细分页变化。没有 `projects.access` 的普通账号不显示项目标签，服务端也不提供项目总数；其余标签沿用客户与工单的登录权限。
- 项目和工单通过各自列表的 `customerId` 按客户编号精确筛选，在计数和分页前限定范围，不使用全称或简称模糊匹配。档案只读，修改仍由原业务模块负责。从项目或工单详情返回时，按客户编号、来源标签和有效页码重建路径，按白名单恢复该标签的筛选条件和概览周期（含有效的自定义区间），不采纳外部返回地址。

## 客户概览统计口径

- `GET /api/customers/{customerId}/overview` 统计当前客户的全部匹配记录，不依赖客户端已打开的列表或当前页。默认省略起止日期；指定日期时 `from`、`to` 成对使用 `YYYY-MM-DD`，含两端，按北京时间计算。本年度、本季度、本月以及自定义中的本周从本期第一天统计到今天；自定义中的上一期、下一期取完整自然周期，允许同日区间。联系人和项目按建档时间，工单按开始日期，客户跟进按跟进日期。统计的是这批记录的**当前状态**，不是历史时点快照。
- 联系人按在职、不在职、未明确拆分。完整度统计同时有电话和邮箱的人数占比，不按号码数量计数。
- 项目仅在有项目读取权限时返回。商机总金额为各项目[商机金额](projects.md#建档联系人和阶段数据)之和，不代表实际成交额或回款。按进行中、赢单、输单、无效分别汇总数量和金额。总额、分组小计与关联项目明细均以元显示，保留到分。赢单率 = 赢单数 ÷（赢单数 + 输单数），进行中和无效不参与计算。
- 阶段分布及关联项目筛选按[项目阶段](projects.md#项目类型与阶段路径)区分六个可编辑阶段和「已完结」。第 6 阶段「项目完结」（`stage=6`）保存结果草稿后仍在进行中（`open`），[确认完结](projects.md#阶段确认与项目结果)后才进入「已完结」（`stage=7`），结果为赢单 `won`、输单 `lost` 或无效 `invalid`。迁入的历史终态即使日期待核，也按已有结果分组，不据此认定当期业绩。从概览进入明细和从项目返回时保留相应的阶段及结果筛选。
- 工单按 P1–P4 分级，每级统计处理中和已闭环数量；闭环率 = 已完结数 ÷ 工单数。最高问题等级取有记录的最高级别。最长未闭环天数取今天与最早一张仍在处理的工单开始日之差，当天为 0 天。近 30 天新增按含今天的 30 个自然日与所选区间的交集统计。
- 客户跟进仅含独立客户跟进，不汇总项目或工单。展示匹配区间内最近三条及下一步计划，本月跟进统计本月初至今天与所选区间的交集。没有分母的比率和无法计算的时长显示「—」，不以零替代。
- 从概览进入明细时将已选区间与点击指标一起应用到原列表。联系人、项目和客户跟进使用 `from`、`to`，工单映射为 `startFrom`、`startTo`；联系人另支持 `employment`（在职、不在职、未明确、资料齐全），项目可按阶段和结果筛选，工单可按问题等级和状态筛选。返回概览保留原周期；从目录重新打开客户默认全部时间。

## 独立客户跟进

- 只记录客户层面的沟通，不汇总项目或工单跟进，不联动其状态。`GET /api/customers/{customerId}/follow-ups?page=1` 每页 30 条，按跟进日期、录入时间和编号倒序。同一天可追加多次；日期默认北京时间当天。
- `POST /api/customers/{customerId}/follow-ups` 要求登录和防伪令牌。`date` 必填，`content` 为必填非空正文，`nextPlan` 为可选下一步计划，文本各限 4000 字，去首尾空白，保留内部换行。跟进人和录入时间由服务端记录。`followUpType` 必填，只接受下列两种类型。
- **商机来源**（`opportunitySource`）：可以只选本客户联系人、只选[已关联渠道](#关联渠道)，也可以两者同时选。`contactIds` 是客户联系人编号数组，`channels` 是 `{ channelId, contactIds }` 数组。两类均可多选，至少选一类；未选的一类可省略或传空数组，不能传 `null`。每个渠道只能出现一次，渠道内的 `contactIds` 必须包含一位或多位该渠道的联系人，不能重复，也不能用客户联系人或另一渠道的联系人代替。渠道未建联系人时需先补充或移除该渠道。渠道本身不单独跟进，商机来源不计入关键人突破。
- **关键人突破**（`keyContactBreakthrough`）：`contactIds` 必须包含至少一位本客户已有联系人的编号，可以多选，不接收 `channels`。每次跟进必填一个「突破结果」`breakthroughAchieved`，`true` 表示已达成，`false` 表示未达成，不能省略或传 `null`，多人共用本次结果。商机来源不提交此字段。新增响应、跟进记录和概览摘要均返回本次结果，商机来源为 `null`。结果只记录本次沟通成效，[各周期计划的关键人突破](marketing-plans.md#计划填写与统计)仍按客户、联系人编号和跟进日期统计覆盖情况。
- `GET /api/customers/{customerId}/follow-up-contacts` 返回 `customerId`、本客户全部 `contacts` 和已关联的 `channels`，每个渠道含编号、全称及其全部 `contacts`。候选联系人只含编号、姓名和职务，不受列表分页限制。选择和查看渠道及其联系人需要 `channels.access` 或管理员身份。无权限时 `channels` 返回 `null`，商机来源必须选择客户联系人；提交非空渠道数组返回 `403`。
- 切换类型清除原选择及突破结果，不改变日期、正文和下一步计划；移除渠道时同步清除对应联系人。服务端保存前复核权限、归属、关联和重复项，无效时整条拒绝。跟进仅追加，未保存内容按客户编辑的离开确认规则保护。
- 按选择顺序保存客户联系人、渠道和各渠道联系人的编号及名称快照，更名或删除不改写历史。跟进中的渠道快照也计入[解除关联前的引用检查](#关联渠道)。新增响应、跟进列表和概览统一回显 `contacts`（客户联系人）和 `channels`（每个渠道一项，含 `id`、`fullName` 和按选择顺序排列的 `contacts: [{ id, name }]`）；未选时为空数组，无渠道权限时 `channels` 始终为 `null`。

## 修改时一起核对

客户全称/简称的回显还用于工单客户候选；联系人变更影响工单选择与详情展示。新增、清空、重复、跨客户、并发和删除引用保护都需验证。产品线是独立目录，不挂在客户实体上。

## 实现与验证入口

- [渠道关联实体](../../src/Platform.Web/Features/Customers/Models/CustomerModules.cs)、[关联与权限测试](../../src/Platform.IntegrationTests/Tests/Api/CustomerModulesTests.Channels.cs)、[多选与失效候选测试](../../src/Platform.Web/ClientApp/src/features/customers/model/customerChannels.test.ts)。
- [客户概览聚合查询](../../src/Platform.Web/Features/Customers/CustomerOverviewQuery.cs)、[范围与明细查询](../../src/Platform.Web/Features/Customers/CustomerRecordQueries.cs)、[统计与授权测试](../../src/Platform.IntegrationTests/Tests/Api/CustomerModulesTests.Overview.cs)。
- [客户跟进接口](../../src/Platform.Web/Features/Customers/CustomerFollowUpsController.cs)、[跟进数据约束](../../src/Platform.Web/Infrastructure/Database/Schemas/CustomerFollowUpSchema.cs)、[独立跟进验收](../../src/Platform.IntegrationTests/Tests/Api/CustomerFollowUpsTests.cs)。
- [CustomersController](../../src/Platform.Web/Features/Customers/CustomersController.cs)、[CustomerModulesController](../../src/Platform.Web/Features/Customers/CustomerModulesController.cs)。
- [Customer](../../src/Platform.Web/Features/Customers/Models/Customer.cs)、[CustomerModules](../../src/Platform.Web/Features/Customers/Models/CustomerModules.cs)、[请求模型](../../src/Platform.Web/Features/Customers/Models)、[数据库约束](../../src/Platform.Web/Infrastructure/Database/AppDbContext.cs)。
- [Customers 页面](../../src/Platform.Web/ClientApp/src/features/customers/Customers.tsx)、[详情及接口封装](../../src/Platform.Web/ClientApp/src/features/customers)、[客户和联系人缓存隔离测试](../../src/Platform.Web/ClientApp/src/features/customers/hooks/useCustomerCache.test.tsx)。
- [CustomersTests](../../src/Platform.IntegrationTests/Tests/Api/CustomersTests.cs)、[CustomerModulesTests](../../src/Platform.IntegrationTests/Tests/Api/CustomerModulesTests.cs)；浏览器入口见[设计验收](../design/verification.md)。
