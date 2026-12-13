# 客户业务

[模块地图](../architecture.md) · [列表页面模式](../design/patterns.md)

## 当前规则

- 入口 `/customers`；客户详情分基础资料、简称和联系人模块，独立保存。客户、详情和联系人表单以本次打开时的值为准；未改动或改回原值直接关闭，有修改时按 Escape、点取消、关闭弹窗或通过站内导航（含浏览器后退）离开当前客户页面须确认；刷新或关闭标签页使用浏览器离开提示。继续编辑保留输入，放弃只清除当前表单的修改，不撤销其他模块已保存的数据。
- 详情或联系人刷新暂时失败时，保留当前客户已有数据和编辑内容，允许局部重试；首次加载失败不展示空结果。读取返回 401、403 或 404 时清除该资源的旧数据并关闭对应编辑器；后续临时错误不恢复旧数据或编辑入口，直到重新读取成功。切换客户不沿用上一位客户的资料、联系人或表单。
- 标准连字符格式的客户 GUID 统一用小写作为详情及联系人读写缓存键，其他编号保持原样。编辑成功后先按编号回写已确认的字段，再后台刷新；详情的基础信息和简称只回写各自字段。刷新失败或旧请求迟到不回滚已确认值。若保存前轮询已发现当前编辑范围的数据变化，保留输入并提示重新核对，不用旧表单覆盖。此检查只针对前端已知变化，不是服务端版本锁。
- 接口要求有效登录，写请求要求防伪令牌；目前不是按角色或记录所有者细分授权。
- 全称必填、去首尾空格，数据库唯一；简称可空，清空并保存等于移除独立简称记录。客户列表的详情链接与详情标题均优先使用简称，有简称时另列全称，无简称时只显示全称。详情页头的全称与登记状态一起编辑，简称独立设置。列表省略正常状态，详情始终显示登记状态；状态取值由请求模型校验，不用占位文案提交。
- 联系人归属单个客户，可有多个平级联系人。姓名必填，称呼、职务、备注按模型长度限制。列表完整展示每位联系人的全部电话、称呼、职务和备注，编辑与删除只作用于对应联系人。
- 每位联系人须填写 1 至 10 个电话，每项格式有效且去首尾空格后不重复。提交时逐项提示错误，聚焦首个错误字段；重复项指向第一次出现的电话序号。校验失败后，修改、添加或移除电话均按当前顺序重新校验。
- 联系人查询和修改同时限定客户编号，不能跨客户访问。客户模块写入使用事务/客户行锁协调并发删除。
- 没有服务工单引用时，删除客户级联删除简称及联系人；被工单引用的客户或联系人禁止删除并返回冲突。不要只根据前端列表决定是否可删。
- 客户和联系人列表当前每页30条。全称重复由数据库约束兜底，并发重复返回冲突；记录已删除返回未找到。

- 换页只保留展示区域及工具位置，不沿用上一页客户、联系人、总数或操作。删除确认后按编号移除旧记录，依据最新总数校正越界页；编辑未结束时不强行跳页。简称与基础资料的窗口退场保持本次编辑模式，下一次打开再绑定新表单。

## 修改时一起核对

客户全称/简称的回显还用于工单客户候选；联系人变更影响工单选择与详情展示。新增、清空、重复、跨客户、并发和删除引用保护都需验证。产品线是独立目录，不挂在客户实体上。

## 实现与验证入口

- [CustomersController](../../src/Platform.Web/Controllers/CustomersController.cs)、[CustomerModulesController](../../src/Platform.Web/Controllers/CustomerModulesController.cs)。
- [Customer](../../src/Platform.Web/Models/Data/Customer.cs)、[CustomerModules](../../src/Platform.Web/Models/Data/CustomerModules.cs)、[请求模型](../../src/Platform.Web/Models/Request/Customers)、[数据库约束](../../src/Platform.Web/Models/AppDbContext.cs)。
- [Customers 页面](../../src/Platform.Web/ClientApp/src/pages/Customers.tsx)、[详情及接口封装](../../src/Platform.Web/ClientApp/src/components/customers)。
- [CustomersTests](../../src/Platform.IntegrationTests/Tests/Api/CustomersTests.cs)、[CustomerModulesTests](../../src/Platform.IntegrationTests/Tests/Api/CustomerModulesTests.cs)；浏览器入口见[设计验收](../design/verification.md)。
