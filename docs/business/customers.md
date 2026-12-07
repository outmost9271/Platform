# 客户业务

[模块地图](../architecture.md) · [列表页面模式](../design/patterns.md)

## 当前规则

- 入口 `/customers`；客户详情分基础资料、简称和联系人模块，独立保存，不将一个模块的取消理解成撤销其他模块已保存的数据。
- 接口要求有效登录，写请求要求防伪令牌；目前不是按角色或记录所有者细分授权。
- 全称必填、去首尾空格，数据库唯一；简称可空，清空等于移除独立简称记录。注册状态取值由请求模型校验，不用占位文案提交。
- 联系人归属单个客户，可有多个平级联系人；姓名必填，电话1至10项，每项格式有效且去首尾空格后不重复。称谓、岗位、备注按模型长度限制。
- 联系人查询和修改同时限定客户编号，不能跨客户访问。客户模块写入使用事务/客户行锁协调并发删除。
- 没有服务工单引用时，删除客户级联删除简称及联系人；被工单引用的客户或联系人禁止删除并返回冲突。不要只根据前端列表决定是否可删。
- 客户和联系人列表当前每页30条。全称重复由数据库约束兜底，并发重复返回冲突；记录已删除返回未找到。

## 修改时一起核对

客户全称/简称的回显还用于工单客户候选；联系人变更影响工单选择与详情展示。新增、清空、重复、跨客户、并发和删除引用保护都需验证。产品线是独立目录，不挂在客户实体上。

## 实现与验证入口

- [CustomersController](../../src/Platform.Web/Controllers/CustomersController.cs)、[CustomerModulesController](../../src/Platform.Web/Controllers/CustomerModulesController.cs)。
- [Customer](../../src/Platform.Web/Models/Data/Customer.cs)、[CustomerModules](../../src/Platform.Web/Models/Data/CustomerModules.cs)、[请求模型](../../src/Platform.Web/Models/Request/Customers)、[数据库约束](../../src/Platform.Web/Models/AppDbContext.cs)。
- [Customers 页面](../../src/Platform.Web/ClientApp/src/pages/Customers.tsx)、[详情及接口封装](../../src/Platform.Web/ClientApp/src/components/customers)。
- [CustomersTests](../../src/Platform.IntegrationTests/Tests/Api/CustomersTests.cs)、[CustomerModulesTests](../../src/Platform.IntegrationTests/Tests/Api/CustomerModulesTests.cs)；浏览器入口见[设计验收](../design/verification.md)。
