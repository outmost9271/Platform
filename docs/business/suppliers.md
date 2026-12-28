# 供应商管理

[模块地图](../architecture.md) · [业务权限](permissions.md) · [列表工作台](../design/patterns.md#列表工作台)

「往来单位 → 供应商」（`/suppliers`）是独立的供货单位目录，不与客户、渠道合并，也不作为项目或报价中的渠道候选。管理员或拥有 `suppliers.access` 的用户可以查看和维护全部供应商及其联系人。服务端逐次鉴权，写入还须携带对应列表返回的防伪令牌。

## 供应商档案

- 供应商全称（`fullName`，最多 200 字）必填，去除首尾空白后在供应商目录中唯一，重名返回 `409`。供货范围（`supplyScope`，1000 字）、企业电话（`phone`，100 字）、企业邮箱（`email`，254 字）、网址（`website`，500 字）、地址（`address`，500 字）、备注（`notes`，2000 字）选填，去除首尾空白，清空存为 `null`。企业联系方式在档案详情展示，与联系人资料分别维护。
- `GET /api/suppliers` 按全称或供货范围搜索（`search`，不区分大小写的字面子串），按创建时间倒序分页。界面每页 30 家。整行打开详情，编辑和联系人列表在同一层切换。
- `POST /api/suppliers` 新增，成功后返回未筛选首页。`PUT /api/suppliers/{id}` 整条更新档案，省略的选填字段会清空，不改变建档顺序。列表刷新发现原记录变化时，编辑器保留输入并要求重新核对；这不是服务端版本锁。放弃未保存的修改须确认。
- `DELETE /api/suppliers/{id}` 确认后永久删除供应商和所属联系人，不影响其他单位。编辑或删除不存在的记录返回 `404`。

## 供应商联系人

每家供应商可维护零位或多位联系人，遵循[联系人通用规则](customers.md#联系人通用规则)。`GET /api/suppliers/{supplierId}/contacts` 按建档先后分页（`page`，每页 30 位）；同路径 `POST` 新增，追加 `/{contactId}` 后使用 `PUT` 编辑或 `DELETE` 删除。归属由路径确定，不允许跨供应商读写，不与客户、渠道共用联系人记录。

## 实现与回归

- [目录](../../src/Platform.Web/ClientApp/src/features/partners/PartnerDirectory.tsx)、[档案编辑](../../src/Platform.Web/ClientApp/src/features/partners/PartnerEditor.tsx)、[联系人](../../src/Platform.Web/ClientApp/src/features/partners/PartnerContacts.tsx)与渠道共用交互，按目录隔离接口、表单和缓存。
- [服务端](../../src/Platform.Web/Features/Suppliers/)、[目录和联系人单元测试](../../src/Platform.Web/ClientApp/src/features/partners/partners.test.ts)、[接口集成测试](../../src/Platform.IntegrationTests/Tests/Api/SuppliersTests.cs)、[浏览器交互](../../src/Platform.Web/ClientApp/tests/e2e/suppliers.spec.ts)。
