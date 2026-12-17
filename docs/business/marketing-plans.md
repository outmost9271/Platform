# 市场周月计划

[模块地图](../architecture.md) · [界面与交互](../design/patterns.md#市场工作) · [项目](projects.md) · [渠道](channels.md)

## 创建和查看

- 「市场工作 → 周与月计划」对应 `/projects/plans`。「市场计划」的[计划看板](../../src/Platform.Web/ClientApp/src/pages/Marketing.tsx)按周或月查看执行情况，个人视角可从空白周期新建；「周与月计划」对应 `/marketing?tab=weekly-monthly`，两处使用同一份个人计划。
- 两个「周与月计划」入口默认展示个人计划列表。新建周计划或月计划只选择周期，创建后生成一条「待填写」记录。点击条目再填商机目标、项目、渠道和其他工作。离开或清空未保存的内容不会删除已建条目。首次保存后为「已填写」，不代表任务已完成。待填写的目标显示为缺省，不按已填零目标展示或比较。
- 按北京时间计算自然周（周一至周日，可跨年、跨月）和自然月（首日至末日）。允许提前计划、回看和编辑其他周期。同一账号每周和每月各一份，重复新建只能定位已有计划。周月互不覆盖，也不把月目标拆分成周目标。`kind=week|month` 和 `date=YYYY-MM-DD` 可定位周期内任一天；仅给日期时按周定位。访问未建周期不自动写入。
- 登录后须有 `projects.access`，管理员同样只管理自己的计划。选取、查看渠道另需 `channels.access`；失去该权限时不返回渠道明细，编辑其他任务保留已选渠道。权限由服务端逐次校验；计划不授予对应记录的写权限。

## 计划看板与查看范围

看板一次只统计一个自然周或自然月，默认个人本周。个人和组长视角可按下述范围核对指标的关联记录；自定义视角仍只看汇总和成员指标。看板不授予他人计划的读写接口权限，不能代填、代改或代勾选。

- 个人视角只统计本人。组长视角按组织架构中的用户组负责人确定，可选择自己负责的组，包含该组所有启用的直属成员，不递归包含下级组；负责人只有主属该组时才计为该组成员。管理员可以选择任意用户组。
- 自定义视角从有权查看的人员中选择 1 至 100 人。普通成员仅本人，组长可选本人和所负责各组的启用直属成员，管理员可选所有启用账号（含未分组）。用户组不是角色组。按当前人员归属校验，即使查看历史周期也不沿用旧授权。无渠道权限的查看者看不到渠道数据，渠道不计入其执行率。
- 成员明细保留未创建和待填写人员，区分两种状态，均不把他们当作零目标或零执行率。汇总只计已填写计划；相同项目或渠道列入多份计划时，按各计划的安排分别统计。无已填计划时不显示假零。
- **任务执行率** = 已完成的项目推进、渠道跟进和其他工作项数之和 ÷ 对应计划项数之和。商机数量和金额是结果指标，分别显示达成率，不与工作项数相加。各指标完成率为实际值 ÷ 目标值；团队先汇总实际与目标，再求比例，不平均成员百分比。目标为零显示「—」，超额显示实际百分比，进度条上限为 100%。
- [看板接口](../../src/Platform.Web/Features/MarketingPlans/MarketingPlansController.cs) `GET /api/marketing-plans/board/scope` 提供当前可选组与人员；`GET /api/marketing-plans/board` 接收 `kind`、`date`、`scope=personal|team|custom`。组长视角传 `groupId`，自定义传以逗号分隔的 `ids`。[服务端](../../src/Platform.Web/Features/MarketingPlans/MarketingBoardService.cs)在同一快照中重新校验整个请求范围并批量统计，不能靠前端筛选实现隔离；汇总接口只返回成员身份、计划状态和指标数值。
- `GET /api/marketing-plans/board/details` 按 `kind`、`date` 和指标类别 `dimension` 读取关联记录。`scope=personal` 限本人，不接受人员或组编号；`scope=team` 必须指定有权查看的 `groupId`，可用 `memberId` 限定到该组的一个启用直属成员。每次重新核对权限和当前归属，不能将越权成员查询降级为全组查询。未创建、待填写的计划不提供明细。
- 商机数量和金额共用 `opportunities`，列出本期新建且由相应成员负责的项目、客户、新建日期及当前商机金额。`projects` 列出计划选中的项目、客户、计划成员及本期跟进状态，只按项目数统计；`channels` 按查看者渠道权限返回选中渠道名称、删除状态和最近跟进日期；`tasks` 只展示任务标题与完成状态。`execution` 合并后三种可见工作项。同一项目或渠道在多份计划中分别计入，不额外披露联系人、跟进正文或完整项目内容。
- 回归：[看板权限与统计](../../src/Platform.IntegrationTests/Tests/Api/MarketingPlansTests.Board.cs)、[关联明细与范围校验](../../src/Platform.IntegrationTests/Tests/Api/MarketingPlansTests.BoardDetails.cs)、[汇总和比例](../../src/Platform.Web/ClientApp/src/features/marketing/model/board.test.ts)、[切换视角与周期](../../src/Platform.Web/ClientApp/tests/e2e/marketing-board.spec.ts)。

## 四个任务维度

| 维度 | 目标 | 实际完成 |
| --- | --- | --- |
| 商机工作 | 手填商机数量、商机金额，两者必填，可明确填 0 | 本人负责、在周期内创建的每个项目计一次，包含线索转入和已经完结的项目。合计这些项目当前的商机金额，不使用预算、报价或线索金额。 |
| 项目推进 | 从可查看的未完结项目中选择，按去重后的项目数设定目标 | 选中项目在周期内有至少一条跟进记录即完成，每个项目只计一次。计划只保存项目编号，已选项目完结后仍可保留。 |
| 渠道工作 | 从渠道目录选择，目标为渠道数 | 按渠道跟进日期判断，每个选中渠道在周期内跟进一次即完成，不累计跟进次数。渠道永久删除后保留计划中的名称、标明已删除，不再显示跟进入口；关联跟进已删除，不计完成，可编辑移除目标。 |
| 其他工作 | 自行添加待办事项 | 在计划明细中打开任务弹窗后勾选，允许取消勾选。只统计已保存的完成状态。 |

自动统计按整个周期，不从建立计划的时间开始。项目按创建时间换算为北京时间判断归属，跟进按填写的业务日期判断，不看录入时间或录入人。相同记录可以同时计入覆盖该日的周计划和月计划。新增跟进或修改项目信息后重新读取计划即可核对变化；不把自动业绩保存为可手填的累计值。完成值允许超过目标，进度条最多填满，目标为零时不计算比例。

## 保存与边界

- [计划接口](../../src/Platform.Web/Features/MarketingPlans/MarketingPlansController.cs) `GET /api/marketing-plans?kind=week&date=2026-12-14` 读取计划与防伪令牌；`GET /api/marketing-plans/options` 根据 `type=project|channel`、`search`、`offset` 分页读取候选，每页 30 项。项目按名称或编号、渠道按全称搜索。
- `GET /api/marketing-plans/entries` 返回本人全部条目摘要与防伪令牌，按周期首日倒序，同日起始的周计划在月计划之前；不包含业务明细。`POST /api/marketing-plans/entries` 只收 `kind`、`date`，返回创建的条目。版本 0 表示待填写，数值 0 仅为占位；首次填写用 `PUT /api/marketing-plans/{id}` 带版本 0，成功后进入版本 1。已填写的两个目标允许同时为 0。
- 保留 `POST /api/marketing-plans` 一次性创建完整计划的接口，填写和编辑通过 `PUT /api/marketing-plans/{id}` 带版本更新。填报内容只包含周期、商机目标、项目和渠道编号以及其他任务，所有写入均须防伪令牌。商机数量为 0–999999 的整数，金额单位元，0–9999999999.99，最多两位小数。项目、渠道分别最多 100 个，不重复计数；其他工作最多 50 项，内容去首尾空白后为 1–200 字。
- [计划实体](../../src/Platform.Web/Features/MarketingPlans/Models/MarketingPlan.cs)按用户、类型、周期首日唯一，[增量结构](../../src/Platform.Web/Infrastructure/Database/Schemas/MarketingPlanSchema.cs)保留已有数据。旧计划的项目目标按编号读取，忽略多余字段；再次保存时每项只写 `id`，不批量重写历史计划。并发重复创建、版本过期返回 409，不自动覆盖。保存失败保留输入；冲突后可放弃修改，重新读取最新计划再编辑。
- 回归：[真实数据库中的周期、权限、统计及并发](../../src/Platform.IntegrationTests/Tests/Api/MarketingPlansTests.cs)、[前端周期、金额与提交边界](../../src/Platform.Web/ClientApp/src/features/marketing/model/plans.test.ts)、[跨入口与跟进联动](../../src/Platform.Web/ClientApp/tests/e2e/marketing-plans.spec.ts)。
