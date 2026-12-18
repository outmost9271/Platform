# 渠道管理

[模块地图](../architecture.md) · [业务权限](permissions.md) · [列表工作台](../design/patterns.md#列表工作台)

- `/channels` 是独立渠道目录，管理员或具有 `channels.access` 的用户可查看和维护全部渠道。服务端逐次鉴权，所有写入（包括追加跟进）同时要求防伪令牌。
- 必填渠道全称（最多 200 字）和渠道类型。类型只接受核心（`Core`）、高价值（`HighValue`）、普通（`Standard`），新增时不预选。全称去首尾空白后唯一，数据库约束兜底；新增或编辑重名返回 409。
- 选填文本：渠道规模（200 字）、主要合作厂商（1000 字）、合作诉求、合作结合点、合作认可（各 2000 字）。去除首尾空白，清空后保存为 `null`，保留中间换行。
- `GET /api/channels` 按全称或主要合作厂商做不区分大小写的字面子串搜索（`search`），与类型（`channelType`）取交集，再按创建时间倒序分页。界面每页 30 条，新增成功回到未筛选首页。
- `POST /api/channels` 新增，`PUT /api/channels/{id}` 整条更新七个字段。编辑中如列表已发现原记录变化，保留输入并提示重新核对；此检查不是服务端版本锁。放弃未保存修改需要确认。`DELETE /api/channels/{id}` 经用户确认后永久删除。编辑或删除不存在的记录返回 404。
- `GET /api/channels/options` 沿用渠道权限，返回全部渠道的 `id` 和 `fullName`，供[客户关联渠道](customers.md#关联渠道)使用。更名后按新全称回显；删除渠道会解除其与所有客户的关联，客户资料不受影响。

## 渠道联系人

- 一个渠道可有零位或多位平级联系人，与[客户联系人](customers.md#当前规则)独立存储，字段和校验共用同一套规则：姓名和 1 至 10 个电话必填；称呼、职务、性别、是否在职、邮箱（最多 10 个）、对我司态度及备注选填。性别和在职状态均可清空，电话和邮箱分别校验、去重。编辑时整条替换，省略选填字段会清空该字段。没有渠道专属字段。
- `GET /api/channels/{channelId}/contacts?page=1` 按创建时间正序、编号排序，每页 30 位。`POST` 同一路径新增，`PUT` 和 `DELETE` 在路径末尾追加 `/{contactId}`，分别用于编辑和确认删除。读取和写入均需渠道权限，写入还需防伪令牌。联系人归属由渠道路径确定，禁止跨渠道修改或删除。
- 删除渠道会一并删除其联系人，删除单个联系人不影响渠道、其他联系人或跟进。客户关联渠道并不会合并两侧的联系人，客户跟进、项目和工单仍只可使用本客户的联系人。
- [渠道联系人接口](../../src/Platform.Web/Features/Channels/ChannelContactsController.cs)与[集成测试](../../src/Platform.IntegrationTests/Tests/Api/ChannelsTests.Contacts.cs)覆盖渠道归属、校验和独立存储。[渠道联系人入口](../../src/Platform.Web/ClientApp/src/features/channels/ChannelContacts.tsx)复用[联系人列表、详情与编辑](../../src/Platform.Web/ClientApp/src/features/customers/public/ContactRecords.tsx)。编辑中检测到已知变化时保留输入并提示核对；保存失败允许重试，放弃修改需确认。

## 渠道跟进

- 点击渠道整行，在详情弹窗中查看合作信息、编辑、删除或打开「联系人」「跟进记录」。跟进历史、编辑和新增跟进替换当前弹窗。关闭跟进后回到原记录，保留目录筛选、页码和滚动位置。也可通过 `/channels?channelId={guid}` 直接打开跟进，直达时不预先读取目录，登录后仍返回指定渠道。读取失败可重试，不视为暂无跟进。
- 点击「新增跟进」时日期默认为中国标准时间当天，可另选日期。保存成功后回到该渠道记录，失败时保留输入。未保存的修改在关闭表单、离开页面或切换渠道前需要确认放弃。
- 跟进沿用 `channels.access`，不要求项目权限。`GET /api/channels/{id}/follow-ups` 按渠道编号直接返回编号、全称、跟进记录和防伪令牌，不依赖目录分页或筛选。无记录时返回空数组，渠道不存在时读取或追加返回 404。
- `POST /api/channels/{id}/follow-ups` 只接收跟进日期 `date` 和正文 `content`，成功返回 201 和新记录。日期必填，排除数据库映射为无穷的两个日期极值。正文必填，最多 4000 字，不能全为空白或含空字符；去除首尾空白，保留中间换行。服务端记录录入时间、当前用户编号和姓名快照（缺少姓名时用用户名），账号变动不改写历史。
- [跟进记录](../../src/Platform.Web/Features/Channels/Models/ChannelFollowUp.cs)独立存表，只追加，同一天可多次录入，按跟进日期、录入时间倒序排列。并发追加互不覆盖，不更改渠道资料或列表顺序；编辑渠道不替换历史，永久删除渠道时数据库外键级联删除其全部跟进。

实现与验证：[页面](../../src/Platform.Web/ClientApp/src/features/channels/ChannelWorkspace.tsx)、[跟进弹窗](../../src/Platform.Web/ClientApp/src/features/channels/ChannelFollowUps.tsx)、[接口](../../src/Platform.Web/Features/Channels/ChannelsController.cs)、[请求模型](../../src/Platform.Web/Features/Channels/Models/ChannelModels.cs)、[渠道与跟进数据约束](../../src/Platform.Web/Infrastructure/Database/Schemas/ChannelSchema.cs)、[集成测试](../../src/Platform.IntegrationTests/Tests/Api/ChannelsTests.cs)、[列表与跟进回填测试](../../src/Platform.Web/ClientApp/src/features/channels/channels.test.ts)、[浏览器交互](../../src/Platform.Web/ClientApp/tests/e2e/channels.spec.ts)。
