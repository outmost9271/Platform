# 服务工单与产品线业务

[模块地图](../architecture.md) · [部署与数据边界](../deployment.md)

> 本文描述当前实现。已决策、待实施的服务工单重设计见[设计开发总方案](../design/service-ticket-redesign.md)及[目标业务规则](service-ticket-redesign.md)。新增编号与标题、完结历史、日期下界、并发版本及幂等回执尚未上线，不将目标方案混同为现有能力。

## 产品线

- 产品线独立维护名称和描述，入口 `/product-lines`，不是某个客户的子表。
- 名称必填，去首尾空格后数据库唯一；描述可空，保存为空字符串。长度以请求模型为准。
- 被故障工单引用的产品线不能直接删除；并发重复返回冲突、记录消失返回未找到。

## 工单与跟进

- 入口 `/reports?section=service-tickets`，与日报周报共享模块导航，但数据独立；报告跟进仍是占位内容，未自动关联工单。
- 客户、产品线、工单接口当前要求有效登录；写入要求防伪令牌，尚未按业务角色、负责人或记录范围细分权限。
- 当前仅支持 `fault` 工单，要求已有客户、非默认处理开始日期、故障等级和已有产品线。联系人可不选；选择时必须属于所选客户。
- 新建工单和跟进记录默认选中北京时间（UTC+8）当天，可以补录更早日期；未来日期在日历中禁用，写入接口也会校验。当天已有跟进时仍显示默认日期并提示重复，需选择尚未记录的过往日期。
- 故障等级使用 `FaultHandlingCatalog.Levels` 的9项固定值，不由前端显示文案生成业务值。
- 客户/联系人/产品线候选默认至多30项；可补取当前已选项以回显，联系人补取仍校验客户归属。保存时后端重新验证，数据库外键处理查询后发生的并发删除。
- 每个工单每天只允许一条跟进。当天需要补充内容时编辑原记录；编辑日期可以保留原日期或改为未占用日期。永久删除跟进后，可在同一日期重新提交一条。数据库唯一索引处理并发冲突；不同工单同一天可各有记录。
- 跟进正文必填、去首尾空格，最长4000字符；日期非默认；时段为 `morning/afternoon/evening` 中1至3个不重复值，保存时按固定顺序排列。
- `remote` 不填交通工时；`on_site` 必填1至24的整数交通工时。这是跟进属性，不回填到工单主表。
- 作者编号和显示名由服务端当前用户确定，不接收前端冒充作者。
- 工单和跟进列表当前每页30条；跟进按业务日期倒序，日历日期接口返回全量已记录日期，不仅是当前分页。

## 生命周期

- 新建工单进入处理中。处理中可编辑建单字段、新增或编辑跟进，也可完结工单。编辑跟进复用新增校验，不改变原作者和录入时间。
- 完结要求填写「工单详情」（去首尾空白后非空，最多4000字符）；详情页显示完结时间和工单详情，列表显示已完结。完结后不允许编辑工单或改动跟进；重新打开工单后回到处理中并清空本次完结时间和详情，不影响跟进历史。
- 工单可在任意状态确认后永久删除，并级联删除故障信息和跟进，不删除客户、联系人或产品线。工单在处理中时，也可确认后永久删除单条跟进，不影响其余跟进。
- 仍沿用登录与防伪校验，未引入负责人或角色分工。修改工单与跟进时按工单串行检查状态，避免状态变更与跟进写入互相绕过。

## 数据修改

工单结构和逻辑约束变更遵守专项重建规则：仅重建 `ServiceTickets`、`FaultHandlingTickets`、`ServiceTicketFollowUps`；保留客户、联系人、产品线、日报周报等数据。普通界面调整和仅限制新写入日期、不改变表结构的校验更新保留现有记录。操作方式见[部署指南](../deployment.md)。

## 实现与验证入口

- [ServiceTicketsController](../../src/Platform.Web/Controllers/ServiceTicketsController.cs)、[ProductLinesController](../../src/Platform.Web/Controllers/ProductLinesController.cs)。
- [请求与响应模型及等级目录](../../src/Platform.Web/Models/Request/ServiceTickets/TicketModels.cs)、[实体](../../src/Platform.Web/Models/Data/ServiceTickets.cs)、[约束](../../src/Platform.Web/Models/AppDbContext.cs)、[工单建表逻辑](../../src/Platform.Web/Utils/ServiceTicketSchema.cs)。
- [工单前端](../../src/Platform.Web/ClientApp/src/components/serviceTickets)、[产品线前端](../../src/Platform.Web/ClientApp/src/components/productLines)。
- [ServiceTicketsTests](../../src/Platform.IntegrationTests/Tests/Api/ServiceTicketsTests.cs)、[工单浏览器测试](../../src/Platform.Web/ClientApp/tests/e2e/service-tickets.spec.ts)、[产品线浏览器测试](../../src/Platform.Web/ClientApp/tests/e2e/product-lines.spec.ts)。
