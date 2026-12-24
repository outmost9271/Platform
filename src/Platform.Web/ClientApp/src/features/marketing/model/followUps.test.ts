import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { affectedByFollowUp, ProjectFollowUpUnavailableError, ProjectFollowUpVersionError, readFollowUp, saveFollowUp } from '../api/followUpRecords'
import { boardQuery, detailQuery, planUrl } from '../api/marketingPlansApi'
import { changeFollowUpType, followUpDraft, hasFollowUpChanges, moreTargets, onlyProject, outsidePeriod, targetChoices, targetsUrl } from './followUps'
import { periodFor } from './plans'

const week = periodFor('week', '2027-01-02')
const draft = { ...followUpDraft(), date: '2027-01-02', content: ' 现场沟通 ', nextPlan: ' 确认配置 ',
  contactIds: ['c'], followUpType: 'keyContactBreakthrough' as const, breakthroughAchieved: false }
const customer = {
  customerId: 'customer', contacts: [{ id: 'c', name: '刘经理', position: '经理' }],
  channels: [
    { id: 'a', fullName: '渠道甲', contacts: [{ id: 'a1', name: '张经理', position: null }, { id: 'a2', name: '李经理', position: null }] },
    { id: 'b', fullName: '渠道乙', contacts: [{ id: 'b1', name: '陈经理', position: null }] },
  ],
}
const context = { customer }
const project = {
  version: 4, contacts: [...customer.contacts, { id: 'd', name: '赵工', position: null }], channels: customer.channels,
}
const projectDraft = {
  date: draft.date, content: draft.content, nextPlan: draft.nextPlan, contactIds: ['d', 'c'],
  channels: [{ channelId: 'a', contactIds: ['a2', 'a1'] }, { channelId: 'b', contactIds: ['b1'] }],
}
const projectContext = { project }
const headers = { headers: { 'X-CSRF-TOKEN': 'test-token' } }

afterEach(() => { vi.restoreAllMocks() })

describe('计划看板快捷跟进', () => {
  it('客户和跟进日期提示按所选周期，未完结项目按客户编号和当前账号范围查询', () => {
    expect(targetsUrl({ period: week })).toBe('/api/marketing-plans/follow-up-targets?page=1&type=customer&date=2026-12-28')
    expect(targetsUrl({ period: periodFor('quarter', week.start) })).toContain('date=2026-10-01&kind=quarter')
    expect(targetsUrl({ period: week }, ' 甲&乙 ', 2)).toContain('page=2&search=%E7%94%B2%26%E4%B9%99')
    const scope = { customerId: 'c&1', admin: false }
    expect(targetsUrl(scope, ' P1 ', 2)).toBe('/api/sales-projects?page=2&search=P1&customerId=c%261&result=open&mine=true')
    expect(targetsUrl({ ...scope, admin: true })).toBe('/api/sales-projects?page=1&customerId=c%261&result=open')
    expect(outsidePeriod('2026-12-28', week)).toBe(false)
    expect(outsidePeriod('2027-01-03', week)).toBe(false)
    expect(outsidePeriod('2027-01-04', week)).toBe(true)
    expect(outsidePeriod('2026-12-01', periodFor('month', week.start))).toBe(false)
    expect(outsidePeriod('2027-01-01', periodFor('year', week.start))).toBe(true)
  })

  it('下拉追加时按编号去重并保留同名客户，项目只有全量唯一才代选', () => {
    const a = { id: 'a', name: '客户' }
    const b = { id: 'b', name: '客户' }
    const first = { page: 1, planned: [a], items: [b], total: 30 }
    expect(targetChoices([first, { ...first, page: 2, items: [b, { ...b, id: 'c' }] }])).toEqual([a, b, { ...b, id: 'c' }])
    expect(moreTargets({ period: week }, first)).toBe(false)
    expect(moreTargets({ period: week }, { ...first, total: 31 })).toBe(true)
    expect(moreTargets({ customerId: 'a', admin: true }, first)).toBe(true)
    expect(onlyProject()).toBeUndefined()
    expect(onlyProject({ page: 1, total: 0, items: [] })).toBeUndefined()
    expect(onlyProject({ page: 1, total: 2, items: [a] })).toBeUndefined()
    expect(onlyProject({ page: 1, total: 1, items: [a] })).toEqual(a)
  })

  it('切换类型只保留公共输入，不跨对象带入客户、项目或渠道的联系人', () => {
    const { date, content, nextPlan } = draft
    const common = { date, content, nextPlan, breakthroughAchieved: null, contactIds: [], channelIds: [], channelContacts: {} }
    const source = { ...draft, channelIds: ['a'], channelContacts: { a: ['a1'] } }
    expect(changeFollowUpType('project', source)).toEqual({ ...common, followUpType: null })
    expect(changeFollowUpType('opportunitySource', projectDraft)).toEqual({ ...common, followUpType: 'opportunitySource' })
    expect(changeFollowUpType('keyContactBreakthrough', source)).toEqual({ ...common, followUpType: 'keyContactBreakthrough' })
    expect(changeFollowUpType('', { date, content: '', nextPlan: '' })).toEqual({ ...followUpDraft(), date })
  })

  it('保留的业务日期不是新修改；单改跟进类型、关联对象、内容或计划也要保护草稿', () => {
    const initial = { ...followUpDraft(), date: draft.date }
    expect(hasFollowUpChanges(initial, draft.date)).toBe(false)
    expect(hasFollowUpChanges({ ...initial, channelIds: ['a'] }, draft.date)).toBe(true)
    expect(hasFollowUpChanges({ ...initial, channelContacts: { a: ['a2', 'a1'] } }, draft.date)).toBe(true)
    for (const field of ['contactIds', 'followUpType', 'breakthroughAchieved', 'content', 'nextPlan'] as const) {
      expect(hasFollowUpChanges({ ...initial, [field]: draft[field] }, draft.date)).toBe(true)
    }
    expect(hasFollowUpChanges(initial, '2027-01-01')).toBe(true)
  })

  it('客户跟进只写客户，项目跟进按选择顺序提交版本、多位客户联系人及各渠道联系人', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    await saveFollowUp('customer', 'customer', draft, context, 'test-token')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/customers/customer/follow-ups', {
      date: draft.date, content: '现场沟通', contactIds: ['c'], followUpType: 'keyContactBreakthrough', breakthroughAchieved: false, nextPlan: '确认配置',
    }, headers)
    await saveFollowUp('project', 'p', projectDraft, projectContext, 'test-token')
    expect(post).toHaveBeenLastCalledWith('/api/sales-projects/p/follow-ups', {
      version: 4, date: draft.date, content: '现场沟通', nextPlan: '确认配置', contactIds: ['d', 'c'],
      channels: [{ channelId: 'a', contactIds: ['a2', 'a1'] }, { channelId: 'b', contactIds: ['b1'] }],
    }, headers)
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('商机来源只允许本客户有权选择的渠道及其联系人，多渠道多人也只追加一条客户跟进', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    const source = { ...draft, followUpType: 'opportunitySource' as const, channelIds: ['b', 'a'], channelContacts: { b: ['b1'], a: ['a2', 'a1'] } }
    for (const channels of [null, [], customer.channels.slice(1)]) {
      await expect(saveFollowUp('customer', 'customer', source, { ...context, customer: { ...customer, channels } }, 'test-token')).rejects.toThrow()
    }
    for (const a of [[], ['c'], ['a1', 'other'], ['a1', 'b1'], ['a1', 'a1']]) {
      const invalid = { ...source, channelContacts: { ...source.channelContacts, a } }
      await expect(saveFollowUp('customer', 'customer', invalid, context, 'test-token')).rejects.toThrow()
    }
    await expect(saveFollowUp('customer', 'other', source, context, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('customer', 'customer', source, {}, 'test-token')).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    await saveFollowUp('customer', 'customer', source, context, 'test-token')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/customers/customer/follow-ups', {
      date: draft.date, content: '现场沟通', followUpType: 'opportunitySource', contactIds: ['c'],
      channels: [{ channelId: 'b', contactIds: ['b1'] }, { channelId: 'a', contactIds: ['a2', 'a1'] }], nextPlan: '确认配置',
    }, headers)
  })

  it('拒绝失效联系人和缺失版本或令牌；并发冲突直接交给表单，不自动重放', async () => {
    const conflict = { response: { status: 409 } }
    const post = vi.spyOn(axios, 'post').mockRejectedValue(conflict)
    await expect(saveFollowUp('customer', 'customer', draft, { ...context, customer: { ...customer, contacts: [] } }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('customer', 'customer', draft, context, '')).rejects.toThrow()
    await expect(saveFollowUp('customer', 'customer', projectDraft, context, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', draft, projectContext, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', projectDraft, context, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', projectDraft, { project: { ...project, version: 0 } }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', projectDraft, { project: { ...project, channels: null } }, 'test-token')).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    await expect(saveFollowUp('project', 'p', projectDraft, projectContext, 'test-token')).rejects.toBe(conflict)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('项目完结阶段仍可跟进，只用有效候选，任一读取撤销渠道权限时不展示渠道', async () => {
    const file = { id: 'p', customerId: 'customer', stage: 6, result: 'open', ownerId: 'me', version: 4,
      contacts: [{ id: 'old', name: '已失效' }], channels: [{ id: 'a', fullName: '渠道甲' }] }
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: project })
    expect(await readFollowUp('customer', 'p', 'me', false, true)).toEqual({ project })
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/api/sales-projects/p', '/api/sales-projects/p/follow-up-options'])
    for (const denied of ['board', 'file', 'options']) {
      get.mockResolvedValueOnce({ data: denied === 'file' ? { ...file, channels: null } : file })
        .mockResolvedValueOnce({ data: denied === 'options' ? { ...project, channels: null } : project })
      const hidden = await readFollowUp('customer', 'p', 'admin', true, denied !== 'board')
      expect(hidden.project?.version).toBe(4)
      expect(hidden.project?.channels).toBeNull()
    }
  })

  it('非负责人、已完结、项目错配、候选失败或版本不一致时不开放录入', async () => {
    const file = { id: 'p', customerId: 'customer', stage: 1, result: 'open', ownerId: 'me', version: 4, channels: [] }
    const read = () => readFollowUp(file.customerId, file.id, 'me', false, true)
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: file })
    await expect(readFollowUp('different-customer', 'p', 'admin', true, true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    get.mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: { ...file, stage: 7, result: 'invalid' } })
    await expect(readFollowUp(file.customerId, file.id, 'other', false, true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    await expect(readFollowUp(file.customerId, file.id, 'admin', true, true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    expect(get).toHaveBeenCalledTimes(3)
    get.mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: { ...project, version: 3 } })
    await expect(read()).rejects.toThrow()
    get.mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: { ...project, version: 5 } })
    await expect(read()).rejects.toBeInstanceOf(ProjectFollowUpVersionError)
    get.mockResolvedValueOnce({ data: file }).mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } })
    await expect(read()).rejects.toMatchObject({ staleVersion: 4 })
    get.mockResolvedValueOnce({ data: file }).mockRejectedValueOnce(new Error('Failed to read options'))
    await expect(read()).rejects.toThrow('Failed to read options')
    get.mockResolvedValueOnce({ data: file })
    await expect(readFollowUp(file.customerId, 'other', 'me', false, true)).rejects.toThrow('Invalid project follow-up response')
  })

  it('客户只读本客户关联渠道和全量联系人，不读历史；保存不影响其他客户或项目列表', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: customer })
    expect(await readFollowUp('customer', undefined, 'me', false, true)).toEqual({ customer })
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/api/customers/customer/follow-up-contacts'])
    for (const data of [{ ...customer, customerId: 'other' }, { ...customer, channels: [{ id: 'a' }] }, customer.contacts]) {
      get.mockResolvedValueOnce({ data })
      await expect(readFollowUp('customer', undefined, 'me', false, true)).rejects.toThrow()
    }
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/follow-up-contacts')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/other/follow-up-contacts')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/contacts?page=1')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/follow-ups?page=2&from=2026-01-01')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/overview')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/other/overview')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/sales-projects?page=1')).toBe(false)
  })

  it('看板或候选撤销渠道权限时不沿用渠道或配对，仍可只提交客户联系人', async () => {
    const get = vi.spyOn(axios, 'get')
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    for (const denied of ['board', 'options']) {
      get.mockResolvedValueOnce({ data: denied === 'options' ? { ...customer, channels: null } : customer })
      const result = await readFollowUp('customer', undefined, 'me', false, denied !== 'board')
      expect(result.customer?.channels).toBeNull()
      await saveFollowUp('customer', 'customer', { ...draft, followUpType: 'opportunitySource' }, result, 'test-token')
      expect(post).toHaveBeenLastCalledWith('/api/customers/customer/follow-ups', {
        date: draft.date, content: '现场沟通', followUpType: 'opportunitySource', contactIds: ['c'], channels: [], nextPlan: '确认配置',
      }, headers)
    }
  })

  it('客户跟进和项目跟进都使各周期计划和看板明细失效，保留当前看板供刷新', () => {
    const key = (url: string) => [url, 'me', true]
    for (const kind of ['customer', 'project'] as const) {
      expect(affectedByFollowUp(kind, 'id', key(planUrl(week)))).toBe(true)
      expect(affectedByFollowUp(kind, 'id', key(detailQuery(week, { scope: 'personal' }, 'breakthroughs')))).toBe(true)
      expect(affectedByFollowUp(kind, 'id', key(detailQuery(week, { scope: 'team', groupId: 'g' }, 'execution')))).toBe(true)
      expect(affectedByFollowUp(kind, 'id', key(boardQuery(week)))).toBe(false)
      for (const period of ['year', 'quarter', 'month'] as const) {
        expect(affectedByFollowUp(kind, 'id', key(planUrl(periodFor(period, week.start))))).toBe(true)
      }
    }
  })
})
