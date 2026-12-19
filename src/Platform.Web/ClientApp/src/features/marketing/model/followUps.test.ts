import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { affectedByFollowUp, ProjectFollowUpUnavailableError, readFollowUp, saveFollowUp } from '../api/followUpRecords'
import { followUpDraft, hasFollowUpChanges, nextFollowUp, outsideWeek, targetsUrl, type FollowUpTarget } from './followUps'
import { periodFor } from './plans'

const week = periodFor('week', '2027-01-02')
const target = (id: string, completed = false): FollowUpTarget => ({ id, name: id, lastDate: null, code: null, customerName: null, completed })
const draft = { ...followUpDraft(), date: '2027-01-02', content: ' 现场沟通 ', nextPlan: ' 确认配置 ', contactIds: ['c'], followUpType: 'keyContactBreakthrough' as const }
const context = { version: 4, history: [], contacts: [{ id: 'c', name: '刘经理', position: '经理' }] }
const headers = { headers: { 'X-CSRF-TOKEN': 'test-token' } }

afterEach(() => { vi.restoreAllMocks() })

describe('计划看板快捷跟进', () => {
  it('只传所选周的周一、类别、分页与搜索，不附带看板组或成员', () => {
    expect(targetsUrl('project', week, ' 甲&乙 ', 2)).toBe('/api/marketing-plans/follow-up-targets?type=project&date=2026-12-28&page=2&search=%E7%94%B2%26%E4%B9%99')
    expect(targetsUrl('channel', week)).toBe('/api/marketing-plans/follow-up-targets?type=channel&date=2026-12-28&page=1')
    expect(outsideWeek('2026-12-28', week)).toBe(false)
    expect(outsideWeek('2027-01-03', week)).toBe(false)
    expect(outsideWeek('2027-01-04', week)).toBe(true)
  })

  it('保存并继续跳过已跟进及本次已提交的对象，客户和无待办时不代选', () => {
    const planned = [target('done', true), target('saved'), target('next')]
    const saved = new Set(['saved'])
    expect(nextFollowUp('channel', planned, saved)?.id).toBe('next')
    expect(nextFollowUp('project', planned, saved)?.id).toBe('next')
    expect(nextFollowUp('customer', planned, saved)).toBeUndefined()
    saved.add('next')
    expect(nextFollowUp('project', planned, saved)).toBeUndefined()
    expect(nextFollowUp('channel', [], saved)).toBeUndefined()
  })

  it('保留的业务日期不是新修改；单改跟进类型、关联对象、内容或计划也要保护草稿', () => {
    const initial = { ...followUpDraft(), date: draft.date }
    expect(hasFollowUpChanges(initial, draft.date)).toBe(false)
    expect(hasFollowUpChanges({ ...initial, channelIds: ['channel'] }, draft.date)).toBe(true)
    for (const field of ['contactIds', 'followUpType', 'content', 'nextPlan'] as const) {
      expect(hasFollowUpChanges({ ...initial, [field]: draft[field] }, draft.date)).toBe(true)
    }
    expect(hasFollowUpChanges(initial, '2027-01-01')).toBe(true)
  })

  it('三类分别写原接口，一次只写一处；项目带版本、渠道不夹带联系人和下一步', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    await saveFollowUp('customer', 'customer', draft, context, 'test-token')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/customers/customer/follow-ups', {
      date: draft.date, content: '现场沟通', contactIds: ['c'], followUpType: 'keyContactBreakthrough', nextPlan: '确认配置',
    }, headers)
    await saveFollowUp('channel', 'channel', draft, context, 'test-token')
    expect(post).toHaveBeenLastCalledWith('/api/channels/channel/follow-ups', { date: draft.date, content: '现场沟通' }, headers)
    await saveFollowUp('project', 'p', draft, context, 'test-token')
    expect(post).toHaveBeenLastCalledWith('/api/sales-projects/p/follow-ups', { version: 4, date: draft.date, content: '现场沟通', nextPlan: '确认配置' }, headers)
    expect(post).toHaveBeenCalledTimes(3)
  })

  it('拒绝失效联系人和缺失版本；并发冲突直接交给表单，不自动重放', async () => {
    const conflict = { response: { status: 409 } }
    const post = vi.spyOn(axios, 'post').mockRejectedValue(conflict)
    await expect(saveFollowUp('customer', 'x', draft, { ...context, contacts: [] }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('customer', 'x', { ...draft, followUpType: 'opportunitySource', channelIds: ['other'] },
      { ...context, channels: [] }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', draft, { ...context, version: undefined }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('channel', 'x', draft, context, '')).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    await expect(saveFollowUp('project', 'p', draft, context, 'test-token')).rejects.toBe(conflict)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('回读检查对象和权限，历史按日期和录入时间倒序保留三条', async () => {
    const items = [1, 3, 2, 4].map((n) => ({
      id: String(n), userName: '录入人', content: `记录 ${n}`, date: n === 4 ? '2026-12-31' : draft.date, createdAt: n,
    }))
    const project = { id: 'p', stage: 1, ownerId: 'me', version: 4, content: { followUps: items },
      contacts: [{ id: 'c', name: '刘经理' }], channels: [{ id: 'a', fullName: '渠道甲' }] }
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: project })
    const record = await readFollowUp('project', 'p', 'me', false)
    expect(record.history.map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(record.contacts).toEqual([])
    expect(record).not.toHaveProperty('channels')
    await expect(readFollowUp('project', 'p', 'other', false)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    expect((await readFollowUp('project', 'p', 'admin', true)).version).toBe(4)
    get.mockResolvedValueOnce({ data: { ...project, stage: 6 } })
    await expect(readFollowUp('project', 'p', 'admin', true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    get.mockResolvedValueOnce({ data: { channelId: 'other', items } })
    await expect(readFollowUp('channel', 'c', 'me', false)).rejects.toThrow()
  })

  it('客户只读本客户关联渠道、全量联系人和首页独立历史；保存刷新对应缓存，不混入周任务', async () => {
    const channels = [{ id: 'a', fullName: '渠道甲' }]
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: { customer: { id: 'id' }, channels } })
      .mockResolvedValueOnce({ data: context.contacts }).mockResolvedValueOnce({ data: { page: 1, items: [], total: 0 } })
    expect(await readFollowUp('customer', 'id', 'me', false)).toEqual({ channels, contacts: context.contacts, history: [] })
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/api/customers/id', '/api/customers/id/follow-up-contacts', '/api/customers/id/follow-ups?page=1'])
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/follow-ups?page=2&from=2026-01-01')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/overview')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/other/overview')).toBe(false)
    const key = ['/api/marketing-plans?kind=week&date=2026-12-28', 'me', true]
    expect(affectedByFollowUp('customer', 'id', key)).toBe(false)
    expect(affectedByFollowUp('project', 'id', key)).toBe(true)
    expect(affectedByFollowUp('channel', 'id', key)).toBe(true)
  })
})
