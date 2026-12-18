import { describe, expect, it } from 'vitest'
import { chooseCustomer, initialIdentity, projectInput, projectQuery, stageCommand, stageDraft, stageGaps, stageRollback } from './workflow'
import type { ProjectDetail, ProjectMetadata, SalesLead } from '../api/projectApi'

const first = { number: 1, name: '需求识别', fields: [], tasks: ['预算已确认'] }
const meta: ProjectMetadata = { requestToken: '', userId: 'me', isAdmin: false, canApprove: false, stages: [first], users: [] }
const lead: SalesLead = {
  id: 'lead', name: '线索', code: 'L', customerId: 'client', customerName: '客户', ownerId: 'other', ownerName: '销售',
  requirement: '线索需求', budget: '未定', expectedDate: '2027-01-01', projectId: null,
}
const project: ProjectDetail = {
  id: 'p', version: 3, name: '项目', code: 'P', stage: 1, result: 'open', customerId: 'client', customerName: '客户',
  contactId: 'contact', contactName: '联系人', ownerId: 'me', ownerName: '我', opportunityAmount: 123.4,
  projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01',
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
    expect(projectInput(blank)).toEqual({ name: '', ownerId: 'me', customerId: '', contactId: '', opportunityAmount: 0, ...unset })
    expect(projectInput({ ...conversion, opportunityAmount: '0.01' }))
      .toEqual({ name: '线索', ownerId: 'me', customerId: 'client', contactId: '', opportunityAmount: 0.01, ...unset })
    expect(initialIdentity({ ...meta, isAdmin: true }, lead).ownerId).toBe('other')
  })
  it('项目资料可回显、修改或清空；不根据金额推断项目类型', () => {
    const draft = initialIdentity(meta, project)
    expect(draft).toMatchObject({ projectStatus: 'sprint', projectType: 'renewal', expectedSigningDate: '2027-04-01' })
    const changed = { projectStatus: 'highRisk', projectType: 'initialContact', expectedSigningDate: '2027-05-01' } as const
    expect(projectInput({ ...draft, ...changed })).toMatchObject(changed)
    expect(projectInput({ ...draft, ...unset })).toMatchObject(unset)
  })
  it('编辑时回显到分，清空明确传零，最大金额按原值提交', () => {
    const draft = initialIdentity(meta, project)
    expect(draft.opportunityAmount).toBe('123.40')
    expect(projectInput(draft)?.opportunityAmount).toBe(123.4)
    expect(projectInput({ ...draft, opportunityAmount: '' })?.opportunityAmount).toBe(0)
    expect(projectInput({ ...draft, opportunityAmount: ' 9999999999.99 ' })?.opportunityAmount).toBe(9999999999.99)
  })
  it('在数字转换前拒绝负数、超限、超过分的精度与非十进制写法', () => {
    const draft = initialIdentity(meta)
    for (const opportunityAmount of ['-0.01', '10000000000', '0.001', '1.230', '9999999999.990001', '1e2', '0x10', '.', 'NaN']) {
      expect(projectInput({ ...draft, opportunityAmount })).toBeNull()
    }
  })
  it('只有切换客户才清空已选联系人', () => {
    const input = initialIdentity(meta, project)
    expect(chooseCustomer(input, 'client')).toBe(input)
    expect(chooseCustomer(input, 'other')).toMatchObject({ contactId: '', opportunityAmount: '123.40' })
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
  it('只有负责人和管理员能退回未完结项目，目标只含早于实际进度的阶段', () => {
    const second = { ...first, number: 2, name: '价值认可' }
    const stages = [first, second, { ...first, number: 3 }, { ...first, number: 4 }]
    const actor = { ...meta, stages }
    const third = { ...project, stage: 3 }
    expect(stageRollback(project, actor)).toBeNull()
    expect(stageRollback({ ...project, stage: 6, result: 'won' }, actor)).toBeNull()
    expect(stageRollback({ ...third, ownerId: 'other' }, actor)).toBeNull()
    expect(stageRollback(third, actor)?.targets).toEqual([first, second])
    expect(stageRollback({ ...third, ownerId: 'other' }, { ...actor, isAdmin: true })?.targets).toEqual([first, second])
  })
  it('回退受审批中报价保护，仅最新报价已通过时提示重新审批', () => {
    const quote = { revision: 1, status: 'approved' as const, lines: [], note: '', total: 0, steps: [],
      submittedAt: null, submittedBy: null, customerName: '' }
    const fifth = { ...project, stage: 5, content: { ...project.content, quotes: [quote] } }
    expect(stageRollback(fifth, meta)).toMatchObject({ pending: false, needsApproval: true })
    const withRevision = (status: 'draft' | 'pending') => ({ ...fifth, content: { ...project.content,
      quotes: [quote, { ...quote, revision: 2, status }] } })
    expect(stageRollback(withRevision('draft'), meta)).toMatchObject({ pending: false, needsApproval: false })
    expect(stageRollback(withRevision('pending'), meta)).toMatchObject({ pending: true, needsApproval: false })
  })
  it('项目筛选保留页码及团队范围，正确编码搜索条件', () => {
    expect(Object.fromEntries(new URLSearchParams(projectQuery(2, 'A & B', true, 6, 'won'))))
      .toEqual({ page: '2', search: 'A & B', mine: 'true', stage: '6', result: 'won' })
  })
})
