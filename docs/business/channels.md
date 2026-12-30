# 渠道管理

[模块地图](../architecture.md) · [业务权限](permissions.md) · [列表工作台](../design/patterns.md#列表工作台)

- 「往来单位 → 渠道」（`/channels`）是独立渠道目录，管理员或具有 `channels.access` 的用户可查看和维护全部渠道。服务端逐次鉴权，所有写入同时要求防伪令牌。
- 点击渠道整行打开详情弹窗，可查看合作信息、编辑、删除或管理联系人。带 `channelId` 的旧链接也只进入普通目录，不自动打开记录。
- 渠道不作为独立跟进对象，不提供跟进记录的读写接口。在[客户跟进](customers.md#独立客户跟进)中将关联渠道选为商机来源时，每个渠道须指定一位或多位该渠道的联系人，记录归属客户。
- 必填渠道全称（最多 200 字）和渠道类型。全称去首尾空白后唯一，数据库约束兜底；新增或编辑重名返回 409。
- 渠道类型只接受核心（`Core`）、高价值（`HighValue`）、普通（`Standard`）、未分类（`Unspecified`，对应来源类型为空）、无价值（`NoValue`）、其他（`Other`，历史类型）。手工新增不预选，必须显式选择；未分类是有效类型，不等同于省略、空字符串、`null` 或筛选全部。
- 选填文本：渠道规模（2000 字）、主要合作厂商（1000 字）、合作诉求、合作结合点、合作认可（各 2000 字）。去除首尾空白，清空后保存为 `null`，保留中间换行。
- `GET /api/channels` 按全称或主要合作厂商做不区分大小写的字面子串搜索（`search`），与类型（`channelType`）取交集，再按创建时间倒序分页。界面每页 30 条，新增成功回到未筛选首页。
- `POST /api/channels` 新增，`PUT /api/channels/{id}` 整条更新七个字段。编辑中如列表已发现原记录变化，保留输入并提示重新核对；此检查不是服务端版本锁。放弃未保存修改需要确认。`DELETE /api/channels/{id}` 经用户确认后永久删除。编辑或删除不存在的记录返回 404。
- `GET /api/channels/options` 沿用渠道权限，返回全部渠道的 `id` 和 `fullName`，供[客户关联渠道](customers.md#关联渠道)和[标准报价的合同链](projects.md#合同链与利润分配)选择。更名后按新全称回显；删除渠道会解除其与所有客户的关联，客户资料不受影响。

## 渠道联系人

- 一个渠道可有零位或多位平级联系人，与客户联系人独立存储。字段、校验和保存均遵循[联系人通用规则](customers.md#联系人通用规则)，没有渠道专属字段。
- `GET /api/channels/{channelId}/contacts?page=1` 按创建时间正序、编号排序，每页 30 位。`POST` 同一路径新增，`PUT` 和 `DELETE` 在路径末尾追加 `/{contactId}`，分别用于编辑和确认删除。读取和写入均需渠道权限，写入还需防伪令牌。联系人归属由渠道路径确定，禁止跨渠道修改或删除。
- 删除渠道会一并删除其联系人，删除单个联系人不影响渠道和其他联系人。客户关联渠道并不会合并两侧的联系人。客户跟进中的商机来源和[项目跟进](projects.md#跟进记录)都可选择对应渠道的联系人。渠道联系人不能替代项目建档或工单中的客户联系人。
- [渠道联系人接口](../../src/Platform.Web/Features/Channels/ChannelContactsController.cs)与[集成测试](../../src/Platform.IntegrationTests/Tests/Api/ChannelsTests.Contacts.cs)覆盖渠道归属、校验和独立存储。[渠道联系人入口](../../src/Platform.Web/ClientApp/src/features/partners/PartnerContacts.tsx)复用[联系人列表、详情与编辑](../../src/Platform.Web/ClientApp/src/features/customers/public/ContactRecords.tsx)。编辑中检测到已知变化时保留输入并提示核对；保存失败允许重试，放弃修改需确认。

## 实现与验证入口

- [渠道目录](../../src/Platform.Web/ClientApp/src/features/partners/PartnerDirectory.tsx)、[详情弹窗](../../src/Platform.Web/ClientApp/src/features/partners/PartnerList.tsx)、[渠道候选](../../src/Platform.Web/ClientApp/src/features/partners/public/channelOptions.ts)。
- [接口](../../src/Platform.Web/Features/Channels/ChannelsController.cs)、[请求模型](../../src/Platform.Web/Features/Channels/Models/ChannelModels.cs)、[渠道数据约束](../../src/Platform.Web/Infrastructure/Database/Schemas/ChannelSchema.cs)。
- [集成测试](../../src/Platform.IntegrationTests/Tests/Api/ChannelsTests.cs)、[目录与联系人分页测试](../../src/Platform.Web/ClientApp/src/features/partners/partners.test.ts)、[浏览器交互](../../src/Platform.Web/ClientApp/tests/e2e/channels.spec.ts)。
