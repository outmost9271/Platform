import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { affectedByFollowUp, ProjectFollowUpUnavailableError, ProjectFollowUpVersionError, readFollowUp, saveFollowUp } from '../api/followUpRecords'
import { boardQuery, detailQuery, planUrl } from '../api/marketingPlansApi'
import { followUpDraft, hasFollowUpChanges, nextFollowUp, outsideWeek, targetsUrl, type FollowUpTarget } from './followUps'
import { periodFor } from './plans'

const week = periodFor('week', '2027-01-02')
const target = (id: string, completed = false): FollowUpTarget => ({ id, name: id, lastDate: null, code: null, customerName: null, completed })
const draft = { ...followUpDraft(), date: '2027-01-02', content: ' 现场沟通 ', nextPlan: ' 确认配置 ', contactIds: ['c'], followUpType: 'keyContactBreakthrough' as const }
const customer = {
  customerId: 'customer', contacts: [{ id: 'c', name: '刘经理', position: '经理' }],
  channels: [
    { id: 'a', fullName: '渠道甲', contacts: [{ id: 'a1', name: '张经理', position: null }, { id: 'a2', name: '李经理', position: null }] },
    { id: 'b', fullName: '渠道乙', contacts: [{ id: 'b1', name: '陈经理', position: null }] },
  ],
}
const historyChannels = [
  { id: 'b', fullName: '渠道乙', contacts: [{ id: 'b1', name: '陈经理' }] },
  { id: 'a', fullName: '渠道甲', contacts: [{ id: 'a2', name: '李经理' }, { id: 'a1', name: '张经理' }] },
]
const context = { history: [], customer }
const project = {
  version: 4, contacts: [...customer.contacts, { id: 'd', name: '赵工', position: null }], channels: customer.channels,
}
const projectDraft = {
  date: draft.date, content: draft.content, nextPlan: draft.nextPlan, contactIds: ['d', 'c'],
  channels: [{ channelId: 'a', contactIds: ['a2', 'a1'] }, { channelId: 'b', contactIds: ['b1'] }],
}
const projectContext = { project, history: [] }
const headers = { headers: { 'X-CSRF-TOKEN': 'test-token' } }

afterEach(() => { vi.restoreAllMocks() })

describe('计划看板快捷跟进', () => {
  it('只传所选周的周一、类别、分页与搜索，不附带看板组或成员', () => {
    expect(targetsUrl('project', week, ' 甲&乙 ', 2)).toBe('/api/marketing-plans/follow-up-targets?type=project&date=2026-12-28&page=2&search=%E7%94%B2%26%E4%B9%99')
    expect(targetsUrl('customer', week)).toBe('/api/marketing-plans/follow-up-targets?type=customer&date=2026-12-28&page=1')
    expect(outsideWeek('2026-12-28', week)).toBe(false)
    expect(outsideWeek('2027-01-03', week)).toBe(false)
    expect(outsideWeek('2027-01-04', week)).toBe(true)
  })

  it('保存并继续跳过已跟进及本次已提交的对象，客户和无待办时不代选', () => {
    const planned = [target('done', true), target('saved'), target('next')]
    const saved = new Set(['saved'])
    expect(nextFollowUp('project', planned, saved)?.id).toBe('next')
    expect(nextFollowUp('customer', planned, saved)).toBeUndefined()
    saved.add('next')
    expect(nextFollowUp('project', planned, saved)).toBeUndefined()
    expect(nextFollowUp('project', [], saved)).toBeUndefined()
  })

  it('保留的业务日期不是新修改；单改跟进类型、关联对象、内容或计划也要保护草稿', () => {
    const initial = { ...followUpDraft(), date: draft.date }
    expect(hasFollowUpChanges(initial, draft.date)).toBe(false)
    expect(hasFollowUpChanges({ ...initial, channelIds: ['a'] }, draft.date)).toBe(true)
    expect(hasFollowUpChanges({ ...initial, channelContacts: { a: ['a2', 'a1'] } }, draft.date)).toBe(true)
    for (const field of ['contactIds', 'followUpType', 'content', 'nextPlan'] as const) {
      expect(hasFollowUpChanges({ ...initial, [field]: draft[field] }, draft.date)).toBe(true)
    }
    expect(hasFollowUpChanges(initial, '2027-01-01')).toBe(true)
  })

  it('客户跟进只写客户，项目跟进按选择顺序提交版本、多位客户联系人及各渠道联系人', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    await saveFollowUp('customer', 'customer', draft, context, 'test-token')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/customers/customer/follow-ups', {
      date: draft.date, content: '现场沟通', contactIds: ['c'], followUpType: 'keyContactBreakthrough', nextPlan: '确认配置',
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
    await expect(saveFollowUp('customer', 'customer', source, { history: [] }, 'test-token')).rejects.toThrow()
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
    await expect(saveFollowUp('project', 'p', projectDraft, { history: [], project: { ...project, version: 0 } }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', projectDraft, { history: [], project: { ...project, channels: null } }, 'test-token')).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    await expect(saveFollowUp('project', 'p', projectDraft, projectContext, 'test-token')).rejects.toBe(conflict)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('只用跟进候选作为选项，最近三条按日期、录入时间倒序并保留原名称；权限收回后同时隐藏渠道候选和历史', async () => {
    const people = { contacts: [{ id: 'c', name: '客户原名' }], channels: [{ id: 'a', fullName: '渠道原名', contacts: [{ id: 'a1', name: '张先生' }] }] }
    const items = [1, 3, 2, 4].map((n) => ({
      ...people, id: String(n), userName: '录入人', content: `记录 ${n}`, nextPlan: '', date: n === 4 ? '2026-12-31' : draft.date, createdAt: n,
    }))
    const file = { id: 'p', stage: 1, ownerId: 'me', version: 4, content: { followUps: items },
      contacts: [{ id: 'old', name: '已失效' }], channels: [{ id: 'a', fullName: '渠道甲' }] }
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: project })
    const record = await readFollowUp('project', 'p', 'me', false, true)
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/api/sales-projects/p', '/api/sales-projects/p/follow-up-options'])
    expect(record.project).toEqual(project)
    expect(record.history.map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(record.history[0].project).toEqual(people)
    for (const canUseChannels of [true, false]) {
      get.mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: canUseChannels ? { ...project, channels: null } : project })
      const hidden = await readFollowUp('project', 'p', 'admin', true, canUseChannels)
      expect(hidden.project?.version).toBe(4)
      expect(hidden.project?.channels).toBeNull()
      expect(hidden.history[0].project).toEqual({ contacts: people.contacts, channels: null })
    }
  })

  it('非负责人、已完结、项目错配、候选失败或版本不一致时不开放录入', async () => {
    const file = { id: 'p', stage: 1, ownerId: 'me', version: 4, content: { followUps: [] }, channels: [] }
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: { ...file, stage: 6 } })
    await expect(readFollowUp('project', 'p', 'other', false, true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    await expect(readFollowUp('project', 'p', 'admin', true, true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    expect(get).toHaveBeenCalledTimes(2)
    get.mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: { ...project, version: 3 } })
    await expect(readFollowUp('project', 'p', 'me', false, true)).rejects.toThrow()
    get.mockResolvedValueOnce({ data: file }).mockResolvedValueOnce({ data: { ...project, version: 5 } })
    await expect(readFollowUp('project', 'p', 'me', false, true)).rejects.toBeInstanceOf(ProjectFollowUpVersionError)
    get.mockResolvedValueOnce({ data: file }).mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } })
    await expect(readFollowUp('project', 'p', 'me', false, true)).rejects.toMatchObject({ staleVersion: 4 })
    get.mockResolvedValueOnce({ data: file }).mockRejectedValueOnce(new Error('Failed to read options'))
    await expect(readFollowUp('project', 'p', 'me', false, true)).rejects.toThrow('Failed to read options')
    get.mockResolvedValueOnce({ data: file })
    await expect(readFollowUp('project', 'other', 'me', false, true)).rejects.toThrow('Invalid project follow-up response')
  })

  it('客户只读本客户关联渠道、全量联系人和首页独立历史；保存不影响其他客户或项目列表', async () => {
    const item = { id: 'record', date: draft.date, createdAt: 1, content: '沟通', authorName: '跟进人', nextPlan: null,
      followUpType: 'opportunitySource', contacts: [{ id: 'c', name: '刘经理' }], channels: historyChannels }
    const page = { page: 1, items: [item], total: 1 }
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: customer }).mockResolvedValueOnce({ data: page })
    expect(await readFollowUp('customer', 'customer', 'me', false, true)).toEqual({ customer, history: [item] })
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/api/customers/customer/follow-up-contacts', '/api/customers/customer/follow-ups?page=1'])
    for (const data of [{ ...customer, customerId: 'other' }, { ...customer, channels: [{ id: 'a' }] }, customer.contacts]) {
      get.mockResolvedValueOnce({ data }).mockResolvedValueOnce({ data: page })
      await expect(readFollowUp('customer', 'customer', 'me', false, true)).rejects.toThrow()
    }
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/follow-up-contacts')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/other/follow-up-contacts')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/contacts?page=1')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/follow-ups?page=2&from=2026-01-01')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/overview')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/other/overview')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/sales-projects?page=1')).toBe(false)
  })

  it('看板并发读取时任一接口撤销渠道权限都不沿用渠道或配对，仍可只提交客户联系人', async () => {
    const get = vi.spyOn(axios, 'get')
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    for (const denied of ['board', 'options', 'history']) {
      const item = { ...draft, id: '1', followUpType: 'opportunitySource', contacts: customer.contacts,
        channels: denied === 'history' ? null : historyChannels }
      get.mockResolvedValueOnce({ data: denied === 'options' ? { ...customer, channels: null } : customer })
        .mockResolvedValueOnce({ data: { page: 1, total: 1, items: [item] } })
      const result = await readFollowUp('customer', 'customer', 'me', false, denied !== 'board')
      expect(result.customer?.channels).toBeNull()
      expect(result.history[0]).toMatchObject({ contacts: customer.contacts, channels: null })
      await saveFollowUp('customer', 'customer', { ...draft, followUpType: 'opportunitySource' }, result, 'test-token')
      expect(post).toHaveBeenLastCalledWith('/api/customers/customer/follow-ups', {
        date: draft.date, content: '现场沟通', followUpType: 'opportunitySource', contactIds: ['c'], channels: [], nextPlan: '确认配置',
      }, headers)
    }
  })

  it('客户跟进和项目跟进都使周计划和看板明细失效，保留当前看板供刷新', () => {
    const key = (url: string) => [url, 'me', true]
    for (const kind of ['customer', 'project'] as const) {
      expect(affectedByFollowUp(kind, 'id', key(planUrl(week)))).toBe(true)
      expect(affectedByFollowUp(kind, 'id', key(detailQuery(week, { scope: 'personal' }, 'channels')))).toBe(true)
      expect(affectedByFollowUp(kind, 'id', key(detailQuery(week, { scope: 'team', groupId: 'g' }, 'execution')))).toBe(true)
      expect(affectedByFollowUp(kind, 'id', key(boardQuery(week)))).toBe(false)
      expect(affectedByFollowUp(kind, 'id', key(planUrl(periodFor('month', week.start))))).toBe(false)
    }
  })
})
