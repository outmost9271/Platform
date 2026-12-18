import { createInstance } from 'i18next'
import { expect, it, vi } from 'vitest'
import customerModules from '../../../locales/zh-CN/customerModules.json'
import {
  followUpContactsUrl, followUpDraft, followUpErrors, followUpPageTarget, followUpPayload, followUpSummary, followUpsUrl,
} from './customerFollowUps'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: { customerModules } } } })

it('跟进与候选按客户隔离，不使用联系人分页地址', () => {
  const id = 'ABCDEF12-3456-4789-ABCD-1234567890AB'
  const customer = `/api/customers/${id.toLowerCase()}`
  expect(followUpsUrl(id)).toBe(`${customer}/follow-ups`)
  expect(followUpContactsUrl(id)).toBe(`${customer}/follow-up-contacts`)
  expect(followUpContactsUrl('other')).not.toBe(followUpContactsUrl(id))
})

it('每次新增取北京时间当天，正文只去首尾空白，未填写的选填项提交 null', () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(new Date('2026-12-01T15:59:59Z'))
    expect(followUpDraft().date).toBe('2026-12-01')
    vi.setSystemTime(new Date('2026-12-01T16:00:00Z'))
    const values = { ...followUpDraft(), followUpType: 'opportunitySource' as const, content: '  沟通需求\n\n  补充资料  ', nextPlan: ' \n ' }
    expect(followUpErrors(values, { channels: null }, i18n.t)).toEqual({})
    expect(followUpPayload(values, { channels: [] })).toEqual({
      date: '2026-12-02', followUpType: 'opportunitySource', channelIds: [], content: '沟通需求\n\n  补充资料', nextPlan: null,
    })
  } finally {
    vi.useRealTimers()
  }
})

it('客户必须选类型，非客户的快捷跟进不要求类型', () => {
  const values = { ...followUpDraft(), content: '沟通' }
  expect(followUpErrors(values, {}, i18n.t)).toHaveProperty('followUpType')
  expect(() => followUpPayload(values, {})).toThrow()
  expect(followUpErrors(values, null, i18n.t)).toEqual({})
})

it('商机来源仅提交当前客户已关联的渠道，不发送联系人或旧方式', () => {
  const channels = [{ id: 'a', fullName: '渠道甲' }, { id: 'b', fullName: '渠道乙' }]
  const draft = { ...followUpDraft(), followUpType: 'opportunitySource' as const, content: '跟进', channelIds: ['b', 'a'], contactIds: ['old'] }
  expect(followUpPayload(draft, { channels })).toEqual({ date: draft.date, content: '跟进', nextPlan: null,
    followUpType: 'opportunitySource', channelIds: ['b', 'a'] })
  for (const ids of [['a', 'a'], ['a', 'other']]) {
    expect(followUpErrors({ ...draft, channelIds: ids }, { channels }, i18n.t)).toHaveProperty('channelIds')
  }
  expect(() => followUpPayload(draft, { channels: channels.slice(1) })).toThrow()
  expect(() => followUpPayload(draft, { channels: null })).toThrow()
})

it('关键联系人突破至少选一位，支持跨页多选，候选变化后不提交失效编号', () => {
  const contacts = Array.from({ length: 31 }, (_, i) => ({ id: String(i), name: `联系人${i}`, position: null }))
  const values = { ...followUpDraft(), followUpType: 'keyContactBreakthrough' as const, contactIds: ['0', '30'],
    channelIds: ['old'], content: '沟通', nextPlan: '  回访\n确认  ' }
  expect(followUpErrors(values, { contacts }, i18n.t)).toEqual({})
  expect(followUpPayload(values, { contacts })).toEqual({ date: values.date, followUpType: 'keyContactBreakthrough',
    contactIds: ['0', '30'], content: '沟通', nextPlan: '回访\n确认' })
  expect(followUpErrors({ ...values, contactIds: [] }, { contacts }, i18n.t)).toHaveProperty('contactIds')
  expect(followUpErrors(values, { contacts: contacts.slice(0, 30) }, i18n.t)).toHaveProperty('contactIds')
  expect(() => followUpPayload({ ...values, contactIds: ['0', '0'] }, { contacts })).toThrow()
})

it('历史按当时的多个名称回显，未授权不显示渠道，旧记录不推断新类型', () => {
  const source = { followUpType: 'opportunitySource' as const, channels: [{ id: 'a', fullName: '甲' }, { id: 'b', fullName: '乙' }] }
  expect(followUpSummary(source, i18n.t)).toEqual({ type: '商机来源', related: '渠道：甲、乙' })
  expect(followUpSummary({ ...source, channels: null }, i18n.t).related).toBeNull()
  expect(followUpSummary({ followUpType: 'keyContactBreakthrough', contacts: [{ id: '1', name: '张三' }, { id: '2', name: '李四' }] }, i18n.t))
    .toEqual({ type: '关键联系人突破', related: '联系人：张三、李四' })
  expect(followUpSummary({ method: 'visit', contactName: '周宁' }, i18n.t)).toEqual({ type: '拜访', related: '联系人：周宁' })
})

it('日期和非空白正文必填，正文与下一步各自限制 4000 字符', () => {
  const limit = '字'.repeat(4000)
  const values = { ...followUpDraft(), followUpType: 'opportunitySource' as const, content: limit, nextPlan: limit }
  expect(followUpErrors(values, {}, i18n.t)).toEqual({})
  expect(followUpErrors({ ...values, date: null, content: ' \n ' }, {}, i18n.t)).toEqual({
    date: customerModules.follow_up.required_date, content: customerModules.follow_up.required_content,
  })
  for (const key of ['content', 'nextPlan']) {
    expect(Object.keys(followUpErrors({ ...values, [key]: `${limit}字` }, {}, i18n.t))).toEqual([key])
  }
})

it('总数缩减时收敛至有效页，非越界的空页不被误认成没有跟进', () => {
  expect(followUpPageTarget({ page: 3, total: 31, items: [] }, 3, 30)).toBe(2)
  expect(followUpPageTarget({ page: 2, total: 30, items: [] }, 2, 30)).toBe(1)
  expect(followUpPageTarget({ page: 1, total: 30, items: [] }, 2, 30)).toBe(1)
  expect(followUpPageTarget({ page: 1, total: 0, items: [] }, 3, 30)).toBe(1)
  expect(() => followUpPageTarget({ page: 2, total: 31, items: [] }, 2, 30)).toThrow()
})
