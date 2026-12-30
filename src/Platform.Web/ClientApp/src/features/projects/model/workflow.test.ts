import { describe, expect, it } from 'vitest'
import {
  changeOutcome, chooseCustomer, chooseProjectStatus, identityFields, initialIdentity, projectChoices, projectContactChoices,
  projectEstimate, projectInput, projectQuotes, projectSteps, stageCommand, stageDraft, stageGaps, stageRollback, validSignedAmount,
} from './workflow'
import { convertFilterAmounts, emptyFilters, filterErrors, projectPeriods, projectQuery, selectStage } from './projectFilters'
import type { ProjectDetail, ProjectMetadata, ProjectQuote } from '../api/projectApi'

const first = { number: 1, name: '需求识别', fields: ['问题', '动因', '方法', '价值', '阻碍'], tasks: ['资金来源清楚'] }
const procurement = { number: 4, name: '引导采购', fields: ['采购方式'], tasks: ['赢单策略/引导采购方式'] }
const closing = { number: 6, name: '项目完结', fields: ['项目结果', '完结日期', '实际签约金额', '项目总结'],
  tasks: ['确认供货回款细节', '完成合同链签约', '完成发货确认订单'] }
const meta: ProjectMetadata = {
  stageLayout: 'horizontal',
  requestToken: '', userId: 'me', isAdmin: false, canApprove: false, canReadChannels: true,
  users: [{ id: 'me', name: '我' }, { id: 'other', name: '同事' }],
  stages: [first, { number: 2, name: '价值认可', fields: ['客户反馈'], tasks: [] }, { number: 3, name: '推动立项', fields: [], tasks: [] },
    procurement, { number: 5, name: '制定投标策略', fields: [], tasks: [] }, closing],
}
const project: ProjectDetail = {
  id: 'p', version: 3, name: '项目', code: 'P', stage: 1, result: 'open', customerId: 'client', customerName: '客户',
  contacts: [{ id: 'second', name: '李工' }, { id: 'first', name: '周工' }], contactsUnknown: false,
  channels: [{ id: 'west', fullName: '西岭科技' }, { id: 'east', fullName: '东海信息' }],
  ownerId: 'me', ownerName: '我', opportunityAmount: 123, estimatedGrossProfit: 24.6, isImportant: false, isLowRisk: false,
  projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01',
  stagePath: [1, 4, 6], allowedProjectTypes: ['initialContact', 'other', 'under100k', 'renewal'],
  createdAt: 0, updatedAt: 0, completedDate: null, stageReady: false, canComplete: false,
  content: { requirement: '', budget: '', stages: {}, quotes: [], followUps: [], events: [], completedBy: null },
}

const standard: ProjectDetail = { ...project, projectType: 'initialContact', stagePath: [1, 2, 3, 4, 5, 6], allowedProjectTypes: ['initialContact', 'other'] }

const draftQuote: ProjectQuote = {
  id: 'draft', code: 'BJ0002', projectName: '', status: 'draft', note: '', total: 120, costTotal: 80, pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 0.8, cloud: 1, service: 1 } }, partners: [], companyRoles: [], winningTier: 0,
  lines: [{ groupKey: 1, category: 'gateway', amount: 120, product: '网络设备', name: '交换机', specification: '', quantity: 1, unit: '台', unitPrice: 120,
    costPrice: 80, taxRate: '13%', remark: '' }],
  submittedAt: null, submittedBy: null, submittedByName: '', withdrawnAt: null, withdrawnBy: null, withdrawnByName: '',
  customerName: '', approvalRouteId: null, approvalRouteName: null, steps: [],
}
const approvedQuote: ProjectQuote = {
  ...draftQuote, id: 'submitted', code: 'BJ0001', status: 'approved', submittedAt: 1, submittedBy: project.ownerId,
  submittedByName: project.ownerName, projectName: project.name, customerName: project.customerName,
  approvalRouteId: 'route', approvalRouteName: '标准路线', steps: ['初审', '终审'].map(label => ({
    label, userId: label, userName: label, status: 'approved' as const, decidedAt: 2, opinion: '',
  })),
}

describe('项目建档与阶段边界', () => {
  it('新建项目只预填当前负责销售，状态、类型、预签时间和金额留空', () => {
    const blank = initialIdentity(meta)
    expect(blank).toEqual({
      name: '', customerId: '', contacts: [], contactsUnknown: false, channels: [], ownerId: 'me',
      projectStatus: null, projectType: null, expectedSigningDate: null, opportunityAmount: '', estimate: { basis: 'profit', value: '' },
      isImportant: false, isLowRisk: false,
    })
    expect(projectInput(blank, true)).toBeNull()
  })
  it('新建项目须选择真实联系人或明确选择未知，客户没有联系人时不自动代选', () => {
    const selection = { projectStatus: 'committed', projectType: 'under100k', expectedSigningDate: '2027-02-01' } as const
    const draft = { ...initialIdentity(meta), name: '新项目', customerId: 'client', opportunityAmount: '1',
      estimate: { basis: 'margin', value: '15' } as const, ...selection }
    const choices = projectContactChoices([], draft, '已失效', '未知')
    expect(choices.value).toEqual([])
    expect(choices.data.map(item => item.label)).toEqual(['未知'])
    expect(projectInput(draft, true)).toBeNull()
    const unknown = { ...draft, ...choices.select([choices.data[0].value]) }
    expect(identityFields(unknown, true)).not.toEqual(identityFields(draft, true))
    expect(projectInput(unknown, true)).toMatchObject({ contactIds: [], contactsUnknown: true, channelIds: [] })
    expect(projectInput({ ...draft, contacts: [project.contacts[0]] }, true))
      .toEqual({ name: '新项目', ownerId: 'me', customerId: 'client', contactIds: ['second'], contactsUnknown: false, channelIds: [],
        opportunityAmount: 1, estimatedGrossProfit: 0.15, isImportant: false, isLowRisk: false, ...selection })
  })
  it('联系人与未知互相替换，按编号识别同名真人，不提交混选或控件占位值', () => {
    const draft = initialIdentity(meta, project)
    const namesake = { id: 'real', name: '未知' }
    const people = [...project.contacts, namesake]
    const choices = projectContactChoices(people, draft, '已失效', '未知')
    const unknownValue = choices.data.find(item => item.label === '未知')!.value
    expect(choices.data.find(item => item.value === namesake.id)?.label).toBe('未知 (2)')
    const unknown = choices.select([...choices.value, unknownValue])
    expect(unknown).toEqual({ contacts: [], contactsUnknown: true })
    expect(projectInput({ ...draft, contactsUnknown: true }, true)).toBeNull()
    expect(projectInput({ ...draft, contacts: [{ id: unknownValue, name: '未知' }] }, true)).toBeNull()
    const edit = initialIdentity(meta, { ...project, ...unknown })
    expect(projectInput(edit, false)).toMatchObject({ contactIds: [], contactsUnknown: true })
    const pending = projectContactChoices(undefined, edit, 'Unavailable', 'Unknown')
    expect(pending.data).toEqual([{ value: unknownValue, label: 'Unknown' }])
    const loaded = projectContactChoices(people, edit, '已失效', '未知')
    expect(loaded.value).toEqual([unknownValue])
    expect(loaded.invalid).toBe(false)
    expect(loaded.select(loaded.value)).toEqual(unknown)
    const selected = loaded.select([...loaded.value, namesake.id])
    expect(projectInput({ ...edit, ...selected }, true)).toMatchObject({ contactIds: ['real'], contactsUnknown: false })
    expect(projectInput({ ...edit, ...loaded.select([]) }, true)).toBeNull()
    expect(projectChoices(people, [], '').data.map(item => item.value)).toEqual(['second', 'first', 'real'])
  })
  it('联系人全部失效时仍保留快照，显式选择未知后才移除', () => {
    const choices = projectContactChoices([], project, '已失效', '未知')
    expect(choices.invalid).toBe(true)
    expect(choices.data.map(item => item.label)).toEqual(['李工 (已失效)', '周工 (已失效)', '未知'])
    const selected = choices.select([...choices.value, choices.data[2].value])
    expect(selected).toEqual({ contacts: [], contactsUnknown: true })
    expect(projectContactChoices([], selected, '已失效', '未知').invalid).toBe(false)
  })
  it('冲刺项目回显两个标记，切换状态只清除低风险，切回冲刺不恢复', () => {
    const draft = initialIdentity(meta, { ...project, isImportant: true, isLowRisk: true })
    expect(projectInput(draft, true)).toMatchObject({ isImportant: true, isLowRisk: true })
    expect(projectInput({ ...draft, isImportant: false }, true)).toMatchObject({ isImportant: false, isLowRisk: true })
    for (const status of ['committed', 'highRisk'] as const) {
      const changed = chooseProjectStatus(draft, status)
      expect(projectInput(changed, true)).toMatchObject({ projectStatus: status, isImportant: true, isLowRisk: false })
      expect(chooseProjectStatus(changed, 'sprint').isLowRisk).toBe(false)
    }
  })
  it('管理员编辑他人的项目时保留原负责销售', () => {
    const draft = initialIdentity({ ...meta, isAdmin: true }, { ...project, ownerId: 'other' })
    expect(draft.ownerId).toBe('other')
  })
  it('原销售停用后管理员必须重新选择，不默认转给本人', () => {
    const draft = initialIdentity({ ...meta, isAdmin: true }, { ...project, ownerId: 'former' })
    expect(draft.ownerId).toBe('')
    expect(projectInput(draft, true)).toBeNull()
    expect(projectInput({ ...draft, ownerId: 'other' }, true)?.ownerId).toBe('other')
  })
  it('项目资料可回显和修改，不根据金额推断项目类型', () => {
    const draft = initialIdentity(meta, project)
    expect(draft).toMatchObject({ projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01' })
    const changed = { projectStatus: 'highRisk', projectType: 'initialContact', expectedSigningDate: '2027-05-01' } as const
    expect(projectInput({ ...draft, ...changed }, true)).toMatchObject(changed)
  })
  it('项目资料中的必填项清空后均不可提交', () => {
    const draft = initialIdentity(meta, project)
    for (const field of ['name', 'ownerId', 'customerId'] as const) {
      expect(projectInput({ ...draft, [field]: '' }, true)).toBeNull()
    }
    expect(projectInput({ ...draft, contacts: [] }, true)).toBeNull()
    expect(projectInput({ ...draft, projectStatus: null }, true)).toBeNull()
    expect(projectInput({ ...draft, projectType: null }, true)).toBeNull()
    expect(projectInput({ ...draft, expectedSigningDate: null }, true)).toBeNull()
    expect(projectInput({ ...draft, expectedSigningDate: '' }, true)).toBeNull()
  })
  it('编辑时回显到分，整数不补零，始终按原金额提交数值', () => {
    for (const value of [0.01, 1.5, 123, 123.09, 9999999999.99]) {
      const draft = initialIdentity(meta, { ...project, opportunityAmount: value, estimatedGrossProfit: 0.01 })
      expect(draft.opportunityAmount).toBe(String(value))
      expect(projectInput(draft, true)?.opportunityAmount).toBe(value)
    }
    const draft = initialIdentity(meta, { ...project, estimatedGrossProfit: 0.1 })
    expect(projectInput({ ...draft, opportunityAmount: ' 1.00 ' }, true)?.opportunityAmount).toBe(1)
  })
  it('商机金额必填，拒绝零、负数、三位及以上小数、超限及非十进制写法', () => {
    const draft = initialIdentity(meta, project)
    for (const opportunityAmount of ['', '  ', '0', '000', '-1', '10000000000', '0.009', '1.000', '1.239', '9999999999.990001', '1e2', '0x10', '.', '1.', '.1', 'NaN']) {
      expect(projectInput({ ...draft, opportunityAmount }, true)).toBeNull()
    }
  })
  it('手填毛利和毛利率均以最后修改的一项为准，不用显示率覆盖原金额', () => {
    const draft = initialIdentity(meta, { ...project, opportunityAmount: 30000, estimatedGrossProfit: 1000.01 })
    expect(projectEstimate(30000, draft.estimate)).toMatchObject({ profit: '1000.01', margin: '3.33' })
    expect(projectEstimate(40000, draft.estimate)).toMatchObject({ profit: '1000.01', margin: '2.5' })
    expect(projectInput(draft, true)?.estimatedGrossProfit).toBe(1000.01)
    const estimate = { basis: 'margin', value: '12.5' } as const
    expect(projectEstimate(null, estimate)).toMatchObject({ profit: '', margin: '12.5', estimatedGrossProfit: null })
    expect(projectEstimate(10.04, estimate).profit).toBe('1.26')
    expect(projectInput({ ...draft, estimate, opportunityAmount: '100' }, true)?.estimatedGrossProfit).toBe(12.5)
    expect(projectEstimate(9999999999.99, { basis: 'margin', value: '100' }).estimatedGrossProfit).toBe(9999999999.99)
    expect(projectEstimate(200, { basis: 'profit', value: '2.01' }).margin).toBe('1.01')
  })
  it('毛利率可带百分号，粘贴金额与手输金额按同一数值计算和提交', () => {
    const draft = initialIdentity(meta, project)
    for (const value of ['15', '15%', '15 ％', '１５％', '１５．００%']) {
      const estimate = { basis: 'margin', value } as const
      expect(projectEstimate(120000, estimate)).toMatchObject({ profit: '18000', issue: null })
      expect(projectInput({ ...draft, opportunityAmount: '￥１２０，０００．００', estimate }, true))
        .toMatchObject({ opportunityAmount: 120000, estimatedGrossProfit: 18000 })
    }
    expect(projectInput({ ...draft, opportunityAmount: '¥120,000.00', estimate: { basis: 'profit', value: '18,000 元' } }, true))
      .toMatchObject({ opportunityAmount: 120000, estimatedGrossProfit: 18000 })
    for (const opportunityAmount of ['12,50', '12,00,000', '5万元', '15%', '12,000.123']) {
      expect(projectInput({ ...draft, opportunityAmount }, true)).toBeNull()
    }
    for (const value of ['12%%', '1%5', '12元', '1,000', '%']) {
      expect(projectEstimate(120000, { basis: 'margin', value }).issue).toBe('margin')
    }
    expect(projectEstimate(120000, { basis: 'profit', value: '12%' }).issue).toBe('profit')
  })
  it('预估毛利必填，非法金额、毛利率和折算不足一分的结果均不提交', () => {
    const draft = initialIdentity(meta, { ...project, opportunityAmount: 100 })
    for (const basis of ['profit', 'margin'] as const) {
      for (const value of ['', ' ', '0', '100.01', '-1', '1.000', '0.001', '1e1', '1.']) {
        expect(projectInput({ ...draft, estimate: { basis, value } }, true)).toBeNull()
      }
    }
    const estimate = { basis: 'margin', value: '49.99' } as const
    expect(projectInput({ ...draft, opportunityAmount: '0.01', estimate }, true)).toBeNull()
    expect(projectEstimate(0.01, estimate).issue).toBe('rounding')
    expect(projectEstimate(0.01, { basis: 'margin', value: '50' }).estimatedGrossProfit).toBe(0.01)
  })
  it('编辑回显多位联系人和多家渠道，只按选择顺序提交编号，渠道可显式清空', () => {
    const draft = initialIdentity(meta, project)
    expect(draft).toMatchObject({ contacts: project.contacts, channels: project.channels })
    expect(projectInput(draft, true)).toEqual({
      name: project.name, customerId: 'client', contactIds: ['second', 'first'], contactsUnknown: false, channelIds: ['west', 'east'], ownerId: 'me',
      opportunityAmount: 123, estimatedGrossProfit: 24.6, projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01',
      isImportant: false, isLowRisk: false,
    })
    expect(projectInput({ ...draft, channels: [] }, true)?.channelIds).toEqual([])
  })
  it('无渠道权限、详情未授权或编辑中失权时不能用空数组覆盖关联', () => {
    const hidden = initialIdentity({ ...meta, canReadChannels: false }, project)
    expect(hidden.channels).toBeNull()
    expect(chooseCustomer(hidden, 'other').channels).toBeNull()
    expect(projectInput(hidden, false)).not.toHaveProperty('channelIds')
    expect(projectInput(initialIdentity(meta, { ...project, channels: null }), true)).not.toHaveProperty('channelIds')
    expect(projectInput(initialIdentity(meta, project), false)).not.toHaveProperty('channelIds')
  })
  it('只有切换或清空客户才清空已选联系人和渠道', () => {
    for (const input of [initialIdentity(meta, project), initialIdentity(meta, { ...project, contacts: [], contactsUnknown: true })]) {
      expect(chooseCustomer(input, 'client')).toBe(input)
      for (const id of ['other', '']) {
        expect(chooseCustomer(input, id)).toMatchObject({ customerId: id, contacts: [], contactsUnknown: false, channels: [], opportunityAmount: '123' })
      }
    }
  })
  it('只在候选加载成功后标明失效项，保留快照名供移除，当前姓名和职务优先并区分同名', () => {
    const pending = projectChoices(undefined, project.contacts, '已失效')
    expect(pending.invalid).toBe(false)
    expect(pending.data.map(({ label }) => label)).toEqual(['李工', '周工'])
    const people = [{ id: 'first', name: '周宁', position: '经理' }, { id: 'third', name: '周宁', position: '经理' }]
    const refreshed = projectChoices(people, project.contacts, '已失效')
    expect(refreshed.invalid).toBe(true)
    expect(refreshed.data.map(({ label }) => label)).toEqual(['周宁 · 经理', '周宁 · 经理 (2)', '李工 (已失效)'])
    const valid = projectChoices(people, refreshed.select(['third', 'first']), '已失效')
    expect(valid.invalid).toBe(false)
    expect(valid.value).toEqual(['third', 'first'])
    expect(valid.data.map(({ value }) => value)).toEqual(['first', 'third'])
    expect(projectChoices([], project.channels!, '已失效').invalid).toBe(true)
    expect(projectChoices([], [], '已失效').invalid).toBe(false)
  })
  it('需求识别同时统计原有两项和问因方值碍，保留部分填写并按阶段字段提交', () => {
    const empty = stageDraft(project, first)
    expect(stageGaps(first, empty)).toEqual({ fields: 7, tasks: 1,
      missingFields: ['客户需求', '预算或资金情况', ...first.fields], missingTasks: first.tasks })
    const saved = { fields: { 问题: '机房空间不足', 动因: '  ' }, completedTasks: first.tasks }
    const current = { ...standard, content: { ...standard.content, requirement: '新建机房', budget: '待评估', stages: { 1: saved } } }
    const draft = stageDraft(current, first)
    expect(draft.fields).toEqual({ 问题: '机房空间不足', 动因: '  ', 方法: '', 价值: '', 阻碍: '' })
    expect(stageGaps(first, draft)).toEqual({ fields: 4, tasks: 0, missingFields: ['动因', '方法', '价值', '阻碍'], missingTasks: [] })
    const fields = { ...draft.fields, 动因: '新设备即将到货', 方法: '扩建', 价值: '满足扩容', 阻碍: '选址' }
    const ready = { ...draft, fields }
    expect(stageGaps(first, ready)).toEqual({ fields: 0, tasks: 0, missingFields: [], missingTasks: [] })
    expect(stageCommand(current, ready)).toEqual({
      version: 3, stage: 1, fields, completedTasks: first.tasks, requirement: '新建机房', budget: '待评估',
    })
    const next = { ...current, stage: 2 }
    expect(stageCommand(next, stageDraft(next, meta.stages[1]))).toEqual({
      version: 3, stage: 2, fields: { 客户反馈: '' }, completedTasks: [],
    })
  })
  it('简化流程第二步复用引导采购字段和保存编号，只可退回需求识别', () => {
    const current = { ...project, stage: 4, content: { ...project.content, stages: {
      4: { fields: { 采购方式: '公开招标' }, completedTasks: procurement.tasks },
    } } }
    const steps = projectSteps(current, meta).map(step => step.stage)
    expect(steps).toEqual([first, procurement, closing])
    const draft = stageDraft(current, steps[1])
    expect(stageCommand(current, draft)).toEqual({
      version: 3, stage: 4, fields: { 采购方式: '公开招标' }, completedTasks: procurement.tasks,
    })
    expect(stageRollback(current, meta)?.targets).toEqual([first])
    const closed = { ...current, stage: 7, result: 'won' as const, completedDate: '2026-12-01' }
    expect(projectSteps(closed, meta).map(step => step.stage)).toEqual(steps)
    expect(stageRollback({ ...current, stage: 6 }, meta)?.targets).toEqual([first, procurement])
  })
  it('两条流程提前完结只允许回退至来源及之前，保留原编号且不把来源和跳过阶段算作完成', () => {
    for (const base of [standard, project]) {
      for (const [index, earlyClosingFrom] of base.stagePath.slice(0, -1).entries()) {
        const current = { ...base, stage: 6, content: { ...base.content, earlyClosingFrom } }
        const visited = base.stagePath.slice(0, index + 1)
        expect(stageRollback(current, meta)?.targets.map(stage => stage.number)).toEqual(visited)
        const steps = projectSteps(current, meta)
        expect(steps.map(step => step.stage.number)).toEqual([...visited, 6])
        expect(steps.at(-1)).toMatchObject({ current: true, done: false, ordinal: base.stagePath.length })
        expect(steps.filter(step => step.done).map(step => step.stage.number)).toEqual(visited.slice(0, -1))
        const closed = { ...current, stage: 7, result: 'invalid' as const, completedDate: '2026-12-01' }
        expect(stageRollback(closed, meta)).toBeNull()
        expect(projectSteps(closed, meta).filter(step => step.done).map(step => step.stage.number)).toEqual([...visited.slice(0, -1), 6])
      }
    }
  })
  it('提前完结忽略正常完结的赢单草稿，只保留总结；不修改原数据或清除可用的输单与无效结果', () => {
    const fields = { 项目结果: 'won', 完结日期: '2026-12-10', 实际签约金额: '100', 项目总结: '已核对' }
    const content = { ...standard.content, stages: { 6: { fields, completedTasks: closing.tasks } } }
    const current = { ...standard, stage: 6, content: { ...content, earlyClosingFrom: 1 } }
    const draft = stageDraft(current, closing)
    expect(draft.fields).toEqual({ 项目结果: '', 完结日期: '', 实际签约金额: '', 项目总结: '已核对' })
    expect(draft.completedTasks).toEqual([])
    expect(stageGaps(closing, draft)).toMatchObject({ missingFields: ['项目结果', '完结日期'], tasks: 0 })
    expect(stageDraft({ ...current, content }, closing)).toMatchObject({
      fields: { 项目结果: 'won', 完结日期: '2026-12-10', 实际签约金额: '100' }, completedTasks: closing.tasks,
    })
    for (const result of ['lost', 'invalid']) {
      const changed = changeOutcome(draft, result, '2026-12-11')
      const saved = { ...current, content: { ...current.content, stages: { 6: changed } } }
      expect(stageDraft(saved, closing)).toEqual(changed)
      expect(changed.fields.完结日期).toBe('2026-12-11')
      expect(stageGaps(closing, changed)).toMatchObject({ fields: 0, tasks: 0 })
    }
  })
  it('完结前不预填结果或日期，完结后按已确认的结果和日期只读回显', () => {
    const current = { ...standard, stage: 6 }
    expect(stageDraft(current, closing).fields).toMatchObject({ 项目结果: '', 完结日期: '' })
    for (const result of ['won', 'lost', 'invalid'] as const) {
      const closed = { ...current, stage: 7, result, completedDate: '2026-12-01' }
      expect(stageDraft(closed, closing).fields).toMatchObject({ 项目结果: result, 完结日期: closed.completedDate })
      expect(stageRollback(closed, meta)).toBeNull()
    }
  })
  it('项目完结可暂存，只有赢单填写签约金额并确认交付，切换结果不带出金额和勾选', () => {
    const current = { ...standard, stage: 6 }
    const draft = stageDraft(current, closing)
    const won = changeOutcome(draft, 'won', '2026-12-10', 120.5)
    expect(won.fields.实际签约金额).toBe('120.5')
    expect(stageGaps(closing, won)).toEqual({ fields: 1, tasks: 3, missingFields: ['项目总结'], missingTasks: closing.tasks })
    const ready = { ...won, completedTasks: closing.tasks, fields: { ...won.fields, 项目总结: '达成预期，分批供货' } }
    expect(stageGaps(closing, ready)).toEqual({ fields: 0, tasks: 0, missingFields: [], missingTasks: [] })
    for (const result of ['lost', 'invalid']) {
      const changed = changeOutcome(ready, result, '2026-12-11')
      expect(stageGaps(closing, changed)).toEqual({ fields: 0, tasks: 0, missingFields: [], missingTasks: [] })
      expect(stageCommand(current, changed)).toEqual({ version: current.version, stage: 6, completedTasks: [],
        fields: { 项目结果: result, 实际签约金额: '', 完结日期: '2026-12-10', 项目总结: '达成预期，分批供货' } })
    }
    expect(validSignedAmount('12.01')).toBe(true)
    for (const value of ['0', '1e3', '0.005', '-1', '1000000000000.01']) expect(validSignedAmount(value)).toBe(false)
  })
  it.each(['initialContact', 'other'] as const)('%s 按标准路径展示，不因金额较低而跳过阶段', projectType => {
    const current = { ...standard, projectType, stage: 4, opportunityAmount: 0.01, estimatedGrossProfit: 0.01 }
    expect(projectInput(initialIdentity(meta, current), true)?.projectType).toBe(projectType)
    expect(projectSteps(current, meta).map(step => step.stage)).toEqual(meta.stages)
    expect(stageRollback(current, meta)?.targets).toEqual(meta.stages.slice(0, 3))
  })
  it('只有负责人和管理员能退回未完结项目，目标只含早于实际进度的阶段', () => {
    const actor = meta
    const second = meta.stages[1]
    const third = { ...standard, stage: 3 }
    expect(stageRollback(project, actor)).toBeNull()
    expect(stageRollback({ ...project, stage: 7, result: 'won', completedDate: '2026-12-01' }, actor)).toBeNull()
    expect(stageRollback({ ...third, ownerId: 'other' }, actor)).toBeNull()
    expect(stageRollback(third, actor)?.targets).toEqual([first, second])
    expect(stageRollback({ ...third, ownerId: 'other' }, { ...actor, isAdmin: true })?.targets).toEqual([first, second])
  })
  it('报价展示取最近一张有明细的单据，不限状态，忽略空单和说明', () => {
    const empty = { ...draftQuote, id: 'empty', code: 'BJ0003', note: '待填写', lines: [], total: 0, costTotal: 0 }
    expect(projectQuotes([]).latestSaved).toBeUndefined()
    expect(projectQuotes([empty]).latestSaved).toBeUndefined()
    for (const status of ['draft', 'pending', 'approved', 'withdrawn', 'rejected'] as const) {
      const saved = { ...approvedQuote, status }
      const quotes = projectQuotes([saved, empty])
      expect(quotes.latestSaved).toBe(saved)
      expect(quotes.pending).toBe(status === 'pending' ? saved : undefined)
    }
    const { latestSaved, approved } = projectQuotes([approvedQuote, draftQuote, empty])
    expect(latestSaved).toBe(draftQuote)
    expect(approved).toBe(approvedQuote)
  })
  it('仅认唯一逐级通过且未撤回的生效报价，不能用其他单据的明细补齐空单', () => {
    for (const status of ['pending', 'approved'] as const) {
      const other = { ...draftQuote, status, steps: approvedQuote.steps }
      expect(projectQuotes([approvedQuote, other]).approved).toBeUndefined()
      expect(projectQuotes([other, approvedQuote]).approved).toBeUndefined()
    }
    for (const invalid of [
      { ...approvedQuote, withdrawnAt: 3 }, { ...approvedQuote, status: 'withdrawn' as const },
      { ...approvedQuote, lines: [] }, { ...approvedQuote, total: 0 }, { ...approvedQuote, steps: [] },
      { ...approvedQuote, steps: [approvedQuote.steps[0], { ...approvedQuote.steps[1], status: 'pending' as const }] },
    ]) expect(projectQuotes([invalid, draftQuote]).approved).toBeUndefined()
  })
  it('回退时按整组单据识别审批锁和仍生效的已通过报价，不受新建草稿影响', () => {
    const withQuote = (status: 'pending' | 'approved' | 'withdrawn') => ({ ...standard, stage: status === 'approved' ? 5 : 4,
      content: { ...standard.content, quotes: [{ ...approvedQuote, status }, draftQuote] } })
    expect(stageRollback(withQuote('approved'), meta)).toMatchObject({ pending: false, approved: true })
    expect(stageRollback(withQuote('pending'), meta)).toMatchObject({ pending: true, approved: false })
    expect(stageRollback(withQuote('withdrawn'), meta)).toMatchObject({ pending: false, approved: false })
  })
})

describe('项目组合筛选', () => {
  const filters = { ...emptyFilters, ownerId: ['u2', 'u1'], stage: ['4', '6'], projectStatus: ['highRisk', 'sprint'],
    projectType: ['renewal'], result: ['open', 'won'], from: '2026-12-01', to: '2026-12-31', minAmount: '10', maxAmount: '50000' }
  const text = (zh: string) => zh
  it('对多选参数按值排序并重复编码，保留页码、日期字段与金额边界', () => {
    expect(projectQuery(1, '', emptyFilters)).toBe('page=1')
    const params = new URLSearchParams(projectQuery(2, 'A & B', filters))
    expect(params.getAll('ownerId')).toEqual(['u1', 'u2'])
    expect(params.getAll('stage')).toEqual(['4', '6'])
    expect(params.getAll('projectStatus')).toEqual(['highRisk', 'sprint'])
    expect(params.getAll('result')).toEqual(['open', 'won'])
    expect(Object.fromEntries(params)).toMatchObject({ page: '2', search: 'A & B', projectType: 'renewal',
      dateField: 'expectedSigningDate', from: filters.from, to: filters.to, minAmount: '10', maxAmount: '50000' })
    expect(projectQuery(2, 'A & B', { ...filters, ownerId: ['u1', 'u2'] })).toBe(params.toString())
    expect(filters.ownerId).toEqual(['u2', 'u1'])
    expect(projectQuery(1, '', { ...emptyFilters, mine: true, ownerId: ['other'] })).toBe('page=1&mine=true')
  })
  it('按完整自然周月季年筛选，处理跨年和闰月', () => {
    expect(projectPeriods('2026-12-31')).toMatchObject({ week: { from: '2026-12-28', to: '2027-01-03' },
      nextMonth: { from: '2027-01-01', to: '2027-01-31' }, quarter: { from: '2026-10-01', to: '2026-12-31' },
      year: { from: '2026-01-01', to: '2026-12-31' } })
    expect(projectPeriods('2028-02-27').month).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })
  it('按元或万元输入均按分筛选，切换单位不丢失边界或修正非法输入', () => {
    const yuan = { ...emptyFilters, projectType: ['other'], minAmount: '0.01', maxAmount: '9999999999.99' }
    const wan = { ...yuan, amountUnit: 'wan' as const, minAmount: '0.000001', maxAmount: '999999.999999' }
    expect(filterErrors(yuan, text)).toEqual({})
    expect(filterErrors(wan, text)).toEqual({})
    expect({ ...yuan, ...convertFilterAmounts(yuan, 'wan') }).toEqual(wan)
    expect({ ...wan, ...convertFilterAmounts(wan, 'yuan') }).toEqual(yuan)
    expect(projectQuery(1, '', wan)).toBe('page=1&projectType=other&minAmount=0.01&maxAmount=9999999999.99')
    expect(projectQuery(null, '', { ...wan, minAmount: '', maxAmount: '0.012809' })).toBe('projectType=other&maxAmount=128.09')
    expect(convertFilterAmounts({ ...yuan, minAmount: '1.001' }, 'wan')).toBeNull()
    for (const value of ['0.0000009', '1.2345670', '1000000']) {
      const invalid = { ...wan, maxAmount: value }
      expect(filterErrors(invalid, text).maxAmount).toBeTruthy()
      expect(convertFilterAmounts(invalid, 'yuan')).toBeNull()
    }
  })
  it('日期必须成对且有序，金额可只给一端，阶段与结果不能全不匹配', () => {
    expect(filterErrors({ ...filters, minAmount: '', to: filters.from }, text)).toEqual({})
    expect(filterErrors({ ...filters, from: '' }, text).from).toBeTruthy()
    expect(filterErrors({ ...filters, to: '2026-11-30' }, text).to).toBeTruthy()
    expect(filterErrors({ ...filters, maxAmount: '9' }, text).maxAmount).toBeTruthy()
    expect(filterErrors({ ...filters, minAmount: '1.2' }, text)).toEqual({})
    expect(filterErrors({ ...filters, minAmount: '1.230' }, text).minAmount).toBeTruthy()
    expect(filterErrors({ ...filters, maxAmount: '10000000000' }, text).maxAmount).toBeTruthy()
    expect(filterErrors({ ...filters, stage: ['2'], result: ['lost'] }, text).result).toBeTruthy()
  })
  it('切换阶段保留其他筛选维度，项目总数只清除阶段和结果', () => {
    expect(selectStage(filters, 2)).toEqual({ ...filters, stage: ['2'], result: ['open'] })
    expect(selectStage(filters, 6).stage).toEqual(['4'])
    expect(selectStage(emptyFilters, 6)).toMatchObject({ stage: ['6'] })
    expect(selectStage({ ...filters, stage: [] }, 6).result).toEqual(['open'])
    expect(selectStage(filters, 7).result).toEqual(['won'])
    expect(selectStage(filters, 0)).toEqual({ ...filters, stage: [], result: [] })
  })
})
