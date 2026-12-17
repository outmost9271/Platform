# 客户业务

[模块地图](../architecture.md) · [列表页面模式](../design/patterns.md)

## 当前规则

- 入口 `/customers`。**基础信息只有客户名称（全称）和状态（登记状态）**。新增客户只提交这两项，状态默认为正常；整行直达 `/customers?customer={id}`，在客户详情发起基础信息编辑，仍走 `/base`，不通过整条覆盖修改简称。客户简称、联系人属于扩展信息，分别从详情维护，独立保存。
- 客户、详情和联系人表单以本次打开时的值为准；未改动或改回原值直接关闭，有修改时按 Escape、点取消、关闭弹窗或通过站内导航（含浏览器后退）离开当前客户页面须确认；刷新或关闭标签页使用浏览器离开提示。继续编辑保留输入，放弃只清除当前表单的修改，不撤销其他模块已保存的数据。
- 详情或联系人刷新暂时失败时，保留当前客户已有数据和编辑内容，允许局部重试；首次加载失败不展示空结果。读取返回 401、403 或 404 时清除该资源的旧数据并关闭对应编辑器；后续临时错误不恢复旧数据或编辑入口，直到重新读取成功。切换客户不沿用上一位客户的资料、联系人或表单。
- 标准连字符格式的客户 GUID 统一用小写作为详情及联系人读写缓存键，其他编号保持原样。编辑成功后先按编号回写已确认的字段，再后台刷新；详情的基础信息和简称只回写各自字段。刷新失败或旧请求迟到不回滚已确认值。若保存前轮询已发现当前编辑范围的数据变化，保留输入并提示重新核对，不用旧表单覆盖。此检查只针对前端已知变化，不是服务端版本锁。
- 接口要求有效登录，写请求要求防伪令牌；目前不是按角色或记录所有者细分授权。
- 客户名称必填、去首尾空格，数据库唯一。简称可空，清空并保存等于移除独立简称记录。列表首列与详情主标题始终使用客户名称，不由简称替代。列表和详情均显示状态，包括正常；状态取值由请求模型校验，不用占位文案提交。工单和项目的客户候选显示规则不变。
- `GET /api/customers` 的 `search` 按客户名称或简称做不区分大小写的字面子串匹配，`status` 只接受有效登记状态，省略表示全部。两项取交集，先筛选再计数和分页；`contactCount` 只统计该客户的联系人数量，不按电话计数。列表按创建时间倒序，新增成功回到未筛选首页；联系人按创建时间正序，新增后转到末页。
- 联系人归属单个客户，可有多个平级联系人。姓名必填；称呼、职务、性别（男／女）、是否在职（是／否）、邮箱、对我司态度及备注选填。性别和是否在职不预选，可清空；未填写不等于不在职。对我司态度和备注各为不超过 1000 个字符的独立文本。列表完整展示已填写的内容。
- 每位联系人须填写 1 至 10 个电话，每项格式有效且去首尾空格后不重复。邮箱可不填，填写时为 1 至 10 个有效地址，单个最长 254 个字符。同一联系人内按去首尾空白、忽略大小写判重，保留原始大小写和顺序。表单提交时跳过空白邮箱，全部清空后提交空数组。不同联系人可共用邮箱。
- 电话和邮箱分别计数，提交时逐项提示错误并聚焦首个错误字段；重复项指向第一次出现的序号。校验失败后，修改、添加或移除均按当前顺序重新校验。新增资料不改变项目、工单的联系人候选规则。
- 编辑请求省略新增的四个字段时保留原值，传 `null` 清空，邮箱也可用 `[]` 清空。旧库中仍存在的非空 `Email` 由[联系人结构补齐](../../src/Platform.Web/Infrastructure/Database/Schemas/CustomerContactSchema.cs)迁入 `Emails`，不重复添加；更早版本已删除的数据不会被恢复。
- 联系人查询和修改同时限定客户编号，不能跨客户访问。客户模块写入使用事务/客户行锁协调并发删除。
- 从客户详情发起删除并确认，使用该客户的写入令牌。成功或服务端已找不到该客户时，清理对应详情和联系人缓存，按编号回写各列表并返回原范围。失败保留信息，禁止重复提交。删除客户级联删除简称、联系人及独立客户跟进。被项目、线索或服务工单引用的客户、被服务工单引用的联系人禁止删除并返回冲突。不要只根据前端列表决定是否可删。
- 客户和联系人列表当前每页30条。全称重复由数据库约束兜底，并发重复返回冲突；记录已删除返回未找到。

- 换页只保留展示区域及工具位置，不沿用上一页客户、联系人、总数或操作。删除确认后按编号移除旧记录，依据最新总数校正越界页；编辑未结束时不强行跳页。简称与基础资料的窗口退场保持本次编辑模式，下一次打开再绑定新表单。

## 客户档案与关联数据

- `/customers?customer={id}` 默认显示联系人。`tab=projects`、`tab=tickets`、`tab=follow-ups` 分别查看关联项目、服务工单和客户独立跟进。客户详情的 `counts` 提供各标签总数。没有 `projects.access` 的普通账号不显示项目标签，服务端也不提供项目总数；其余标签沿用客户与工单的登录权限。
- 项目和工单通过各自列表的 `customerId` 按客户编号精确筛选，在计数和分页前限定范围，不使用全称或简称模糊匹配。档案只读，修改仍由原业务模块负责。详情返回路径只从客户编号、已知标签和页码构造，不采纳外部返回地址。

## 独立客户跟进

- 只记录客户层面的沟通，不从项目、工单或渠道汇总，不联动其状态。`GET /api/customers/{customerId}/follow-ups?page=1` 每页 30 条，按跟进日期、录入时间和编号倒序。同一天可追加多次；日期默认北京时间当天。
- `POST /api/customers/{customerId}/follow-ups` 要求登录和防伪令牌。`date` 必填，`content` 为必填非空正文，`nextPlan` 为可选下一步计划，文本各限 4000 字，去首尾空白，保留内部换行。`method` 可空或为电话（`phone`）、微信（`wechat`）、拜访（`visit`）、其他（`other`）。跟进人和录入时间由服务端记录。
- `contactId` 可空。`GET /api/customers/{customerId}/follow-up-contacts` 提供本客户全部联系人候选，不受联系人列表当前页限制。保存时重新校验归属，留存当时的姓名；删除或更名联系人不抹去历史。跟进仅追加，不覆盖旧记录。未保存内容按客户编辑的离开确认规则保护。

## 修改时一起核对

客户全称/简称的回显还用于工单客户候选；联系人变更影响工单选择与详情展示。新增、清空、重复、跨客户、并发和删除引用保护都需验证。产品线是独立目录，不挂在客户实体上。

## 实现与验证入口

- [客户跟进接口](../../src/Platform.Web/Features/Customers/CustomerFollowUpsController.cs)、[跟进结构补齐](../../src/Platform.Web/Infrastructure/Database/Schemas/CustomerFollowUpSchema.cs)、[独立跟进验收](../../src/Platform.IntegrationTests/Tests/Api/CustomerFollowUpsTests.cs)。
- [CustomersController](../../src/Platform.Web/Features/Customers/CustomersController.cs)、[CustomerModulesController](../../src/Platform.Web/Features/Customers/CustomerModulesController.cs)。
- [Customer](../../src/Platform.Web/Features/Customers/Models/Customer.cs)、[CustomerModules](../../src/Platform.Web/Features/Customers/Models/CustomerModules.cs)、[请求模型](../../src/Platform.Web/Features/Customers/Models)、[数据库约束](../../src/Platform.Web/Infrastructure/Database/AppDbContext.cs)。
- [Customers 页面](../../src/Platform.Web/ClientApp/src/features/customers/Customers.tsx)、[详情及接口封装](../../src/Platform.Web/ClientApp/src/features/customers)、[客户和联系人缓存隔离测试](../../src/Platform.Web/ClientApp/src/features/customers/hooks/useCustomerCache.test.tsx)。
- [CustomersTests](../../src/Platform.IntegrationTests/Tests/Api/CustomersTests.cs)、[CustomerModulesTests](../../src/Platform.IntegrationTests/Tests/Api/CustomerModulesTests.cs)；浏览器入口见[设计验收](../design/verification.md)。
