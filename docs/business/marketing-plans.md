# 市场周月计划

[模块地图](../architecture.md) · [界面与交互](../design/patterns.md#市场工作) · [项目](projects.md) · [渠道](channels.md)

## 创建和查看

- 「市场工作 → 周与月计划」对应 `/projects/plans`。「市场计划」的[计划看板](../../src/Platform.Web/ClientApp/src/pages/Marketing.tsx)汇总本周和本月，可从空白周期新建；「周与月计划」对应 `/marketing?tab=weekly-monthly`，两处使用同一份个人计划。
- 先选周计划或月计划，再用日历、月份或前后翻选择周期。按北京时间计算自然周（周一至周日，可跨年、跨月）和自然月（首日至末日）。允许提前计划、回看和编辑其他周期。同一账号每周和每月各一份，周月互不覆盖，也不把月目标拆分成周目标。`kind=week|month` 和 `date=YYYY-MM-DD` 可定位周期内任一天，未指定时默认本周。
- 登录后须有 `projects.access`，管理员同样只管理自己的计划。选取、查看渠道另需 `channels.access`；失去该权限时不返回渠道明细，编辑其他任务保留已选渠道。权限由服务端逐次校验；计划不授予对应记录的写权限。

## 四个任务维度

| 维度 | 目标 | 实际完成 |
| --- | --- | --- |
| 商机工作 | 手填商机数量、商机金额，两者必填，可明确填 0 | 本人负责、在周期内创建的每个项目计一次，包含线索转入和已经完结的项目。合计这些项目当前的商机金额，不使用预算、报价或线索金额。 |
| 项目推进 | 从可查看的未完结项目中选择，目标为项目数和选入时的商机金额合计 | 选中项目有至少一条跟进日期在周期内的记录即完成，计一次数量和该项目的计划金额。以后修改项目金额不改写已保存的推进目标，修改计划时仍保留原选项的金额。 |
| 渠道工作 | 从渠道目录选择，目标为渠道数 | 按渠道跟进日期判断，每个选中渠道在周期内跟进一次即完成，不累计跟进次数。渠道永久删除后保留计划中的名称、标明已删除，不再显示跟进入口；关联跟进已删除，不计完成，可编辑移除目标。 |
| 其他工作 | 自行添加待办事项 | 在计划明细中逐项勾选，允许取消勾选。只统计已保存的完成状态。 |

自动统计按整个周期，不从建立计划的时间开始。项目按创建时间换算为北京时间判断归属，跟进按填写的业务日期判断，不看录入时间或录入人。相同记录可以同时计入覆盖该日的周计划和月计划。新增跟进或修改项目信息后重新读取计划即可核对变化；不把自动业绩保存为可手填的累计值。完成值允许超过目标，进度条最多填满，目标为零时不计算比例。

## 保存与边界

- [计划接口](../../src/Platform.Web/Controllers/MarketingPlansController.cs) `GET /api/marketing-plans?kind=week&date=2026-12-14` 读取计划与防伪令牌；`GET /api/marketing-plans/options` 根据 `type=project|channel`、`search`、`offset` 分页读取候选，每页 30 项。项目按名称或编号、渠道按全称搜索。
- `POST /api/marketing-plans` 创建，`PUT /api/marketing-plans/{id}` 带版本更新。只提交周期、商机目标、项目和渠道编号以及其他任务，所有写入均须防伪令牌。商机数量为 0–999999 的整数，金额单位元，0–9999999999.99，最多两位小数。项目、渠道分别最多 100 个，不重复计数；其他工作最多 50 项，内容去首尾空白后为 1–200 字。
- [计划实体](../../src/Platform.Web/Models/Data/MarketingPlan.cs)按用户、类型、周期首日唯一，[增量结构](../../src/Platform.Web/Utils/MarketingPlanSchema.cs)保留已有数据。并发重复创建、版本过期返回 409，不自动覆盖。保存失败保留输入；冲突后可放弃修改，重新读取最新计划再编辑。
- 回归：[真实数据库中的周期、权限、统计及并发](../../src/Platform.IntegrationTests/Tests/Api/MarketingPlansTests.cs)、[前端周期、金额与提交边界](../../src/Platform.Web/ClientApp/src/components/marketing/plans.test.ts)、[跨入口与跟进联动](../../src/Platform.Web/ClientApp/tests/e2e/marketing-plans.spec.ts)。
