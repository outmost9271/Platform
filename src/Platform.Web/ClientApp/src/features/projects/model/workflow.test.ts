import { describe, expect, it } from 'vitest'
import { chooseCustomer, initialIdentity, projectInput, projectQuery, projectSteps, stageCommand, stageDraft, stageGaps, stageRollback } from './workflow'
import type { ProjectDetail, ProjectMetadata, SalesLead } from '../api/projectApi'

const first = { number: 1, name: '需求识别', fields: [], tasks: ['预算已确认'] }
const procurement = { number: 4, name: '引导采购', fields: ['采购方式'], tasks: ['采购方式已明确'] }
const meta: ProjectMetadata = {
  requestToken: '', userId: 'me', isAdmin: false, canApprove: false, users: [],
  stages: [first, { ...first, number: 2, name: '价值认可' }, { ...first, number: 3, name: '推动立项' },
    procurement, { ...first, number: 5, name: '制定投标策略' }],
}
const lead: SalesLead = {
  id: 'lead', name: '线索', code: 'L', customerId: 'client', customerName: '客户', ownerId: 'other', ownerName: '销售',
  requirement: '线索需求', budget: '未定', expectedDate: '2027-01-01', projectId: null,
}
const project: ProjectDetail = {
  id: 'p', version: 3, name: '项目', code: 'P', stage: 1, result: 'open', customerId: 'client', customerName: '客户',
  contactId: 'contact', contactName: '联系人', ownerId: 'me', ownerName: '我', opportunityAmount: 123,
  projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01',
  stagePath: [1, 4], allowedProjectTypes: ['initialContact', 'under100k', 'renewal'],
  createdAt: 0, updatedAt: 0, completedDate: null, leadId: null, leadCode: null, stageReady: false, canComplete: false,
  content: { requirement: '', budget: '', stages: {}, quotes: [], followUps: [], events: [], completionNote: '' },
}

describe('项目建档与阶段边界', () => {
  const unset = { projectStatus: null, projectType: null, expectedSigningDate: null }
  it('新建与线索转换的项目状态、类型、预签时间和金额初始为空，不把线索日期当成预签时间', () => {
    const blank = initialIdentity(meta)
    const conversion = initialIdentity(meta, { ...lead, budget: '888.88' })
    expect(blank.opportunityAmount).toBe('')
    expect(conversion.opportunityAmount).toBe('')
    expect(projectInput(blank)).toBeNull()
    expect(projectInput(conversion)).toBeNull()
    expect(blank).toMatchObject(unset)
    expect(conversion).toMatchObject(unset)
    expect(projectInput({ ...conversion, opportunityAmount: '1' })).toBeNull()
    const selection = { projectStatus: 'committed', projectType: 'under100k', expectedSigningDate: '2027-02-01' } as const
    expect(projectInput({ ...conversion, ...selection, opportunityAmount: '1' }))
      .toEqual({ name: '线索', ownerId: 'me', customerId: 'client', contactId: '', opportunityAmount: 1, ...selection })
    expect(initialIdentity({ ...meta, isAdmin: true }, lead).ownerId).toBe('other')
  })
  it('项目资料可回显和修改，不根据金额推断项目类型', () => {
    const draft = initialIdentity(meta, project)
    expect(draft).toMatchObject({ projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01' })
    const changed = { projectStatus: 'highRisk', projectType: 'initialContact', expectedSigningDate: '2027-05-01' } as const
    expect(projectInput({ ...draft, ...changed })).toMatchObject(changed)
  })
  it('项目状态、类型和预签时间缺任一项均不可提交，历史资料也需补齐', () => {
    const draft = initialIdentity(meta, project)
    expect(projectInput({ ...draft, projectStatus: null })).toBeNull()
    expect(projectInput({ ...draft, projectType: null })).toBeNull()
    expect(projectInput({ ...draft, expectedSigningDate: null })).toBeNull()
    expect(projectInput({ ...draft, expectedSigningDate: '' })).toBeNull()
    const legacy = initialIdentity(meta, { ...project, ...unset })
    expect(legacy).toMatchObject(unset)
    expect(projectInput(legacy)).toBeNull()
  })
  it('编辑时回显整元，最大值原样提交；历史零值或小数不舍入，修改资料前需更正', () => {
    const draft = initialIdentity(meta, project)
    expect(draft.opportunityAmount).toBe('123')
    expect(projectInput(draft)?.opportunityAmount).toBe(123)
    expect(projectInput({ ...draft, opportunityAmount: ' 9999999999 ' })?.opportunityAmount).toBe(9999999999)
    for (const opportunityAmount of [0, 123.45]) {
      const legacy = initialIdentity(meta, { ...project, opportunityAmount })
      expect(legacy.opportunityAmount).toBe(String(opportunityAmount))
      expect(projectInput(legacy)).toBeNull()
    }
  })
  it('商机金额必填，拒绝零、负数、非整数、超限及非十进制写法', () => {
    const draft = initialIdentity(meta, project)
    for (const opportunityAmount of ['', '  ', '0', '000', '-1', '10000000000', '0.01', '1.0', '1.5', '9999999999.000001', '1e2', '0x10', '.', 'NaN']) {
      expect(projectInput({ ...draft, opportunityAmount })).toBeNull()
    }
  })
  it('只有切换客户才清空已选联系人', () => {
    const input = initialIdentity(meta, project)
    expect(chooseCustomer(input, 'client')).toBe(input)
    expect(chooseCustomer(input, 'other')).toMatchObject({ contactId: '', opportunityAmount: '123' })
    expect(chooseCustomer(input, '').contactId).toBe('')
  })
  it('第一阶段仅提交需求、预算和确认事项，推进不要求日期', () => {
    const draft = { ...stageDraft({ ...project, ...unset }, first), completedTasks: first.tasks, requirement: ' ' }
    expect(stageGaps(first, draft)).toEqual({ fields: 2, tasks: 0 })
    const ready = { ...draft, requirement: '新建机房', budget: '待评估' }
    expect(stageGaps(first, ready)).toEqual({ fields: 0, tasks: 0 })
    expect(stageCommand(project, ready)).toEqual({
      version: 3, stage: 1, fields: {}, completedTasks: first.tasks, requirement: '新建机房', budget: '待评估',
    })
    expect(stageCommand({ ...project, stage: 2 }, ready)).toEqual({ stage: 2, version: 3, fields: {}, completedTasks: first.tasks })
  })
  it('简化流程第二步复用引导采购字段和保存编号，只可退回需求识别', () => {
    const current = { ...project, stage: 4, content: { ...project.content, stages: {
      4: { fields: { 采购方式: '公开招标' }, completedTasks: procurement.tasks },
    } } }
    const steps = projectSteps(current, meta)
    expect(steps).toEqual([first, procurement])
    const draft = stageDraft(current, steps[1])
    expect(stageCommand(current, draft)).toEqual({
      version: 3, stage: 4, fields: { 采购方式: '公开招标' }, completedTasks: procurement.tasks,
    })
    expect(stageRollback(current, meta)?.targets).toEqual([first])
    expect(projectSteps({ ...current, stage: 6, result: 'won' }, meta)).toEqual(steps)
  })
  it('已有项目沿用服务端保存的路径，不能根据类型或金额重算历史', () => {
    const legacy = { ...project, stage: 4, stagePath: [1, 2, 3, 4, 5] }
    expect(projectSteps(legacy, meta)).toEqual(meta.stages)
    expect(stageRollback(legacy, meta)?.targets).toEqual(meta.stages.slice(0, 3))
  })
  it('只有负责人和管理员能退回未完结项目，目标只含早于实际进度的阶段', () => {
    const actor = meta
    const second = meta.stages[1]
    const third = { ...project, stage: 3, stagePath: [1, 2, 3, 4, 5] }
    expect(stageRollback(project, actor)).toBeNull()
    expect(stageRollback({ ...project, stage: 6, result: 'won' }, actor)).toBeNull()
    expect(stageRollback({ ...third, ownerId: 'other' }, actor)).toBeNull()
    expect(stageRollback(third, actor)?.targets).toEqual([first, second])
    expect(stageRollback({ ...third, ownerId: 'other' }, { ...actor, isAdmin: true })?.targets).toEqual([first, second])
  })
  it('回退受审批中报价保护，仅最新报价已通过时提示重新审批', () => {
    const quote = { revision: 1, status: 'approved' as const, lines: [], note: '', total: 0, steps: [],
      submittedAt: null, submittedBy: null, customerName: '' }
    const fifth = { ...project, stage: 5, stagePath: [1, 2, 3, 4, 5], content: { ...project.content, quotes: [quote] } }
    expect(stageRollback(fifth, meta)).toMatchObject({ pending: false, needsApproval: true })
    const withRevision = (status: 'draft' | 'pending') => ({ ...project, stage: 4, content: { ...project.content,
      quotes: [quote, { ...quote, revision: 2, status }] } })
    expect(stageRollback(withRevision('draft'), meta)).toMatchObject({ pending: false, needsApproval: false })
    expect(stageRollback(withRevision('pending'), meta)).toMatchObject({ pending: true, needsApproval: false })
  })
  it('项目筛选保留页码及团队范围，正确编码搜索条件', () => {
    expect(Object.fromEntries(new URLSearchParams(projectQuery(2, 'A & B', true, 6, 'won'))))
      .toEqual({ page: '2', search: 'A & B', mine: 'true', stage: '6', result: 'won' })
  })
})
