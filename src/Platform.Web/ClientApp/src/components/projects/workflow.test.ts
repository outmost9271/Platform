import { describe, expect, it } from 'vitest'
import { chooseCustomer, initialIdentity, projectQuery, stageCommand, stageDraft, stageGaps } from './workflow'
import type { ProjectDetail, ProjectMetadata, SalesLead } from './projectApi'

const first = { number: 1, name: '需求识别', fields: [], tasks: ['预算已确认'] }
const meta: ProjectMetadata = { requestToken: '', userId: 'me', isAdmin: false, canApprove: false, stages: [first], users: [] }
const lead: SalesLead = {
  id: 'lead', name: '线索', code: 'L', customerId: 'client', customerName: '客户', ownerId: 'other', ownerName: '销售',
  requirement: '线索需求', budget: '未定', expectedDate: '2027-01-01', projectId: null,
}
const project: ProjectDetail = {
  id: 'p', version: 3, name: '项目', code: 'P', stage: 1, result: 'open', customerId: 'client', customerName: '客户',
  contactId: 'contact', contactName: '联系人', ownerId: 'me', ownerName: '我', expectedDate: null,
  createdAt: 0, updatedAt: 0, completedDate: null, leadId: null, leadCode: null, stageReady: false, canComplete: false,
  content: { requirement: '', budget: '', stages: {}, quotes: [], followUps: [], events: [], completionNote: '' },
}

describe('四项建档与阶段边界', () => {
  it('直接建档和线索转换均不把需求、资金、时间夹带到创建请求', () => {
    expect(initialIdentity(meta)).toEqual({ name: '', ownerId: 'me', customerId: '', contactId: '' })
    expect(initialIdentity(meta, lead)).toEqual({ name: '线索', ownerId: 'me', customerId: 'client', contactId: '' })
    expect(initialIdentity({ ...meta, isAdmin: true }, lead).ownerId).toBe('other')
  })
  it('只有切换客户才清空已选联系人', () => {
    const input = initialIdentity(meta, project)
    expect(chooseCustomer(input, 'client')).toBe(input)
    expect(chooseCustomer(input, 'other').contactId).toBe('')
    expect(chooseCustomer(input, '').contactId).toBe('')
  })
  it('确认事项不能代替需求填写；仅第一阶段原子提交需求、预算和时间', () => {
    const draft = { ...stageDraft(project, first), completedTasks: first.tasks, requirement: ' ' }
    expect(stageGaps(first, draft)).toEqual({ fields: 3, tasks: 0 })
    const ready = { ...draft, requirement: '新建机房', budget: '待评估', expectedDate: '2027-01-01' }
    expect(stageGaps(first, ready)).toEqual({ fields: 0, tasks: 0 })
    expect(stageCommand(project, ready)).toEqual({ ...ready, version: 3, stage: 1 })
    expect(stageCommand({ ...project, stage: 2 }, ready)).toEqual({ stage: 2, version: 3, fields: {}, completedTasks: first.tasks })
  })
  it('项目筛选保留页码及团队范围，正确编码搜索条件', () => {
    expect(Object.fromEntries(new URLSearchParams(projectQuery(2, 'A & B', true, 6, 'won'))))
      .toEqual({ page: '2', search: 'A & B', mine: 'true', stage: '6', result: 'won' })
  })
})
