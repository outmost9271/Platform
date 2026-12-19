import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { affectedByFollowUp, ProjectFollowUpUnavailableError, readFollowUp, saveFollowUp } from '../api/followUpRecords'
import { boardQuery, detailQuery, planUrl } from '../api/marketingPlansApi'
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
    for (const field of ['contactIds', 'followUpType', 'content', 'nextPlan'] as const) {
      expect(hasFollowUpChanges({ ...initial, [field]: draft[field] }, draft.date)).toBe(true)
    }
    expect(hasFollowUpChanges(initial, '2027-01-01')).toBe(true)
  })

  it('客户跟进只写客户，项目跟进带版本且不夹带客户字段', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    await saveFollowUp('customer', 'customer', draft, context, 'test-token')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/customers/customer/follow-ups', {
      date: draft.date, content: '现场沟通', contactIds: ['c'], followUpType: 'keyContactBreakthrough', nextPlan: '确认配置',
    }, headers)
    await saveFollowUp('project', 'p', draft, context, 'test-token')
    expect(post).toHaveBeenLastCalledWith('/api/sales-projects/p/follow-ups', { version: 4, date: draft.date, content: '现场沟通', nextPlan: '确认配置' }, headers)
    expect(post).toHaveBeenCalledTimes(2)
  })

  it('商机来源只允许本客户有权选择的关联渠道，选中渠道也只追加一条客户跟进', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
    const source = { ...draft, followUpType: 'opportunitySource' as const, channelIds: ['a'] }
    for (const channels of [null, [], [{ id: 'b', fullName: '渠道乙' }]]) {
      await expect(saveFollowUp('customer', 'id', source, { ...context, channels }, 'test-token')).rejects.toThrow()
    }
    expect(post).not.toHaveBeenCalled()
    const linked = [{ id: 'a', fullName: '渠道甲' }]
    await saveFollowUp('customer', 'id', source, { ...context, channels: linked }, 'test-token')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/customers/id/follow-ups', {
      date: draft.date, content: '现场沟通', followUpType: 'opportunitySource', channelIds: ['a'], nextPlan: '确认配置',
    }, headers)
  })

  it('拒绝失效联系人和缺失版本或令牌；并发冲突直接交给表单，不自动重放', async () => {
    const conflict = { response: { status: 409 } }
    const post = vi.spyOn(axios, 'post').mockRejectedValue(conflict)
    await expect(saveFollowUp('customer', 'x', draft, { ...context, contacts: [] }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('project', 'p', draft, { ...context, version: undefined }, 'test-token')).rejects.toThrow()
    await expect(saveFollowUp('customer', 'x', draft, context, '')).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    await expect(saveFollowUp('project', 'p', draft, context, 'test-token')).rejects.toBe(conflict)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it('回读检查对象和权限，历史按日期和录入时间倒序保留三条', async () => {
    const items = [1, 3, 2, 4].map((n) => ({
      id: String(n), userName: '录入人', content: `记录 ${n}`, nextPlan: '', date: n === 4 ? '2026-12-31' : draft.date, createdAt: n,
    }))
    const project = { id: 'p', stage: 1, ownerId: 'me', version: 4, content: { followUps: items } }
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: project })
    const record = await readFollowUp('project', 'p', 'me', false)
    expect(record.history.map((item) => item.id)).toEqual(['3', '2', '1'])
    await expect(readFollowUp('project', 'p', 'other', false)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    expect((await readFollowUp('project', 'p', 'admin', true)).version).toBe(4)
    get.mockResolvedValueOnce({ data: { ...project, stage: 6 } })
    await expect(readFollowUp('project', 'p', 'admin', true)).rejects.toBeInstanceOf(ProjectFollowUpUnavailableError)
    await expect(readFollowUp('project', 'other', 'me', false)).rejects.toThrow()
  })

  it('客户只读本客户关联渠道、全量联系人和首页独立历史；保存不影响其他客户或项目列表', async () => {
    const channels = [{ id: 'a', fullName: '渠道甲' }]
    const get = vi.spyOn(axios, 'get').mockResolvedValueOnce({ data: { customer: { id: 'id' }, channels } })
      .mockResolvedValueOnce({ data: context.contacts }).mockResolvedValueOnce({ data: { page: 1, items: [], total: 0 } })
    expect(await readFollowUp('customer', 'id', 'me', false)).toEqual({ channels, contacts: context.contacts, history: [] })
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/api/customers/id', '/api/customers/id/follow-up-contacts', '/api/customers/id/follow-ups?page=1'])
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/follow-ups?page=2&from=2026-01-01')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/id/overview')).toBe(true)
    expect(affectedByFollowUp('customer', 'id', '/api/customers/other/overview')).toBe(false)
    expect(affectedByFollowUp('customer', 'id', '/api/sales-projects?page=1')).toBe(false)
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
