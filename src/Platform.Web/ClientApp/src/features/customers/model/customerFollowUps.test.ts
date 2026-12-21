import { createInstance } from 'i18next'
import { expect, it, vi } from 'vitest'
import customerModules from '../../../locales/zh-CN/customerModules.json'
import {
  currentSelections, followUpContactsUrl, followUpDraft, followUpErrors, followUpPageTarget, followUpPayload, followUpSelection,
  followUpSummary, followUpsUrl, hasFollowUpChoices, linkedFollowUpOptions, selectChannels,
} from './customerFollowUps'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: { customerModules } } } })

const contact = (id: string) => ({ id, name: `联系人${id}`, position: null })
const options = {
  customerId: 'customer',
  contacts: [contact('1'), contact('2')],
  channels: [
    { id: 'a', fullName: '渠道甲', contacts: [contact('a1'), contact('a2')] },
    { id: 'b', fullName: '渠道乙', contacts: [contact('b1')] },
    { id: 'c', fullName: '渠道丙', contacts: [] },
  ],
}
const source = {
  ...followUpDraft(), followUpType: 'opportunitySource' as const, content: '跟进', contactIds: ['2', '1'],
  channelIds: ['b', 'a'], channelContacts: { b: ['b1'], a: ['a2', 'a1'] },
}

it('跟进与候选按客户隔离，不使用联系人分页地址', () => {
  const id = 'ABCDEF12-3456-4789-ABCD-1234567890AB'
  const customer = `/api/customers/${id.toLowerCase()}`
  expect(followUpsUrl(id)).toBe(`${customer}/follow-ups`)
  expect(followUpContactsUrl(id)).toBe(`${customer}/follow-up-contacts`)
  expect(followUpContactsUrl('other')).not.toBe(followUpContactsUrl(id))
  expect(linkedFollowUpOptions(id, { ...options, customerId: id.toLowerCase() }, [])?.channels).toEqual([])
  expect(linkedFollowUpOptions('other', options, options.channels)).toBeUndefined()
})

it('每次新增取北京时间当天，正文只去首尾空白，未填写的选填项提交 null', () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(new Date('2026-12-01T15:59:59Z'))
    expect(followUpDraft().date).toBe('2026-12-01')
    vi.setSystemTime(new Date('2026-12-01T16:00:00Z'))
    const values = { ...followUpDraft(), followUpType: 'opportunitySource' as const, contactIds: ['1'], content: '  沟通需求\n\n  补充资料  ', nextPlan: ' \n ' }
    const noAccess = { ...options, channels: null }
    expect(followUpErrors(values, noAccess, i18n.t)).toEqual({})
    expect(followUpPayload(values, noAccess)).toEqual({
      date: '2026-12-02', followUpType: 'opportunitySource', contactIds: ['1'], channels: [], content: '沟通需求\n\n  补充资料', nextPlan: null,
    })
  } finally {
    vi.useRealTimers()
  }
})

it('客户必须选类型，尚未读取候选不能视作项目；非客户的快捷跟进不要求类型', () => {
  const values = { ...followUpDraft(), content: '沟通' }
  expect(followUpErrors(values, undefined, i18n.t)).toHaveProperty('followUpType')
  expect(followUpErrors(source, undefined, i18n.t)).toHaveProperty('contactIds')
  expect(() => followUpPayload(values, options)).toThrow()
  expect(followUpErrors(values, null, i18n.t)).toEqual({})
})

it('商机来源合计至少一项；只选渠道或混选时，每个渠道只提交一次，保留渠道和联系人选择顺序', () => {
  const none = { ...source, contactIds: [], ...selectChannels(source, []) }
  expect(followUpErrors(none, options, i18n.t)).toEqual({ contactIds: customerModules.follow_up.required_source })
  expect(() => followUpPayload(none, options)).toThrow()
  for (const contactIds of [[], ['2', '1']]) {
    const draft = { ...source, contactIds }
    const candidates = { ...options, contacts: contactIds.length ? options.contacts : [] }
    expect(followUpErrors(draft, candidates, i18n.t)).toEqual({})
    expect(followUpPayload(draft, candidates)).toEqual({ date: draft.date, content: '跟进', nextPlan: null,
      followUpType: 'opportunitySource', contactIds, channels: [{ channelId: 'b', contactIds: ['b1'] }, { channelId: 'a', contactIds: ['a2', 'a1'] }] })
  }
})

it('即使客户联系人有效也拒绝缺少配对、跨渠道、过期及重复来源，反之亦然', () => {
  for (const contactIds of [['1', '1'], ['a1'], ['other']]) {
    expect(() => followUpPayload({ ...source, contactIds }, options)).toThrow()
  }
  for (const channelIds of [['a', 'a'], ['a', 'other']]) {
    expect(followUpErrors({ ...source, channelIds }, options, i18n.t)).toHaveProperty('channelIds')
    expect(() => followUpPayload({ ...source, channelIds }, options)).toThrow()
  }
  for (const a of [[], [''], ['b1'], ['a1', 'b1'], ['1', 'a2'], ['a1', 'deleted'], ['a1', 'a1']]) {
    const draft = { ...source, channelContacts: { ...source.channelContacts, a } }
    expect(followUpErrors(draft, options, i18n.t)).toEqual({
      'channelContacts.a': a.length ? customerModules.follow_up.invalid_channel_contact : customerModules.follow_up.required_channel_contact,
    })
    expect(() => followUpPayload(draft, options)).toThrow()
  }
  expect(followUpErrors({ ...source, channelContacts: {} }, options, i18n.t)).toEqual({
    'channelContacts.b': customerModules.follow_up.required_channel_contact,
    'channelContacts.a': customerModules.follow_up.required_channel_contact,
  })
  expect(() => followUpPayload({ ...source, channelIds: ['c'], channelContacts: {} }, options)).toThrow()
  expect(() => followUpPayload(source, { ...options, channels: null })).toThrow()
  const empty = { ...options, contacts: [], channels: options.channels.slice(2) }
  expect(hasFollowUpChoices('opportunitySource', empty)).toBe(false)
  expect(hasFollowUpChoices('opportunitySource', { ...options, contacts: [] })).toBe(true)
  expect(hasFollowUpChoices('keyContactBreakthrough', { ...options, contacts: [] })).toBe(false)
})

it('按渠道编号保留配对；删除再添加不恢复，切换类型只清选择，保留日期和两段正文', () => {
  const reordered = { ...source, nextPlan: '回访', ...selectChannels(source, ['a', 'b']) }
  expect(followUpPayload(reordered, options)).toMatchObject({ channels: [
    { channelId: 'a', contactIds: ['a2', 'a1'] }, { channelId: 'b', contactIds: ['b1'] },
  ] })
  const removed = { ...reordered, ...selectChannels(reordered, ['a']) }
  expect(removed.channelContacts).toEqual({ a: ['a2', 'a1'] })
  const readded = { ...removed, ...selectChannels(removed, ['b', 'a']) }
  expect(readded.channelContacts).toEqual({ b: [], a: ['a2', 'a1'] })
  expect(followUpErrors(readded, options, i18n.t)).toEqual({ 'channelContacts.b': customerModules.follow_up.required_channel_contact })
  const switched = { ...removed, ...followUpSelection('keyContactBreakthrough') }
  expect(switched).toEqual({ ...followUpDraft(), date: source.date, followUpType: 'keyContactBreakthrough', content: '跟进', nextPlan: '回访' })
  const breakthrough = { ...switched, contactIds: ['1'], breakthroughAchieved: false }
  expect({ ...breakthrough, ...followUpSelection('opportunitySource') }).toEqual({ ...switched, followUpType: 'opportunitySource' })
})

it('轮询和重新读取只清失效选择，详情与候选任一撤权均移除全部渠道而保留客户联系人', () => {
  const updated = { ...options, contacts: [contact('1')], channels: options.channels.map((channel) =>
    channel.id === 'a' ? { ...channel, contacts: [contact('a1')] } : channel) }
  const refreshed = currentSelections(source, updated)
  expect(refreshed).toEqual({
    contactIds: ['1'], channelIds: ['b', 'a'], channelContacts: { b: ['b1'], a: ['a1'] }, invalidChannelContacts: ['a'],
  })
  expect(followUpPayload({ ...source, ...refreshed }, options)).toMatchObject({ channels: [
    { channelId: 'b', contactIds: ['b1'] }, { channelId: 'a', contactIds: ['a1'] },
  ] })
  const expired = currentSelections({ ...source, channelContacts: { b: ['b1'], a: ['a2'] } }, updated)
  expect(expired.channelContacts).toEqual({ b: ['b1'], a: [] })
  expect(followUpErrors({ ...source, ...expired }, options, i18n.t)).toEqual({ 'channelContacts.a': customerModules.follow_up.required_channel_contact })
  const unlinked = linkedFollowUpOptions('customer', options, [options.channels[0]])!
  expect(currentSelections(source, unlinked)).toMatchObject({ channelIds: ['a'], channelContacts: { a: ['a2', 'a1'] } })
  expect(() => followUpPayload(source, unlinked)).toThrow()
  for (const restricted of [linkedFollowUpOptions('customer', options, null)!,
    linkedFollowUpOptions('customer', { ...options, channels: null }, options.channels)!]) {
    expect(restricted.channels).toBeNull()
    const current = currentSelections(source, restricted)
    expect(current).toMatchObject({ channelIds: [], channelContacts: {}, contactIds: ['2', '1'] })
    expect(followUpPayload({ ...source, ...current }, restricted)).toMatchObject({ contactIds: ['2', '1'], channels: [] })
    expect(selectChannels({ ...source, ...current }, ['a']).channelContacts).toEqual({ a: [] })
  }
})

it('关键人突破至少选一位，支持跨页多选，不提交渠道，候选变化后不提交失效编号', () => {
  const customer = { ...options, contacts: Array.from({ length: 31 }, (_, i) => contact(String(i))) }
  const values = { ...source, followUpType: 'keyContactBreakthrough' as const, contactIds: ['0', '30'], content: '沟通', nextPlan: '  回访\n确认  ' }
  expect(followUpErrors(values, customer, i18n.t)).toEqual({ breakthroughAchieved: '请选择突破结果。' })
  expect(() => followUpPayload(values, customer)).toThrow()
  for (const breakthroughAchieved of [false, true]) {
    const draft = { ...values, breakthroughAchieved }
    expect(followUpErrors(draft, customer, i18n.t)).toEqual({})
    expect(followUpPayload(draft, customer)).toEqual({ date: values.date, followUpType: 'keyContactBreakthrough',
      breakthroughAchieved, contactIds: ['0', '30'], content: '沟通', nextPlan: '回访\n确认' })
  }
  expect(followUpErrors({ ...values, contactIds: [] }, customer, i18n.t)).toHaveProperty('contactIds')
  expect(followUpErrors(values, { ...customer, contacts: customer.contacts.slice(0, 30) }, i18n.t)).toHaveProperty('contactIds')
  expect(() => followUpPayload({ ...values, breakthroughAchieved: true, contactIds: ['0', '0'] }, customer)).toThrow()
})

it('历史按保存顺序分渠道显示所有联系人；权限收回后即使缓存有渠道也不显示渠道或联系人', () => {
  const contacts = [{ id: '2', name: '李四' }, { id: '1', name: '张三' }]
  const history = { followUpType: 'opportunitySource' as const, breakthroughAchieved: null, contacts, channels: [
    { id: 'b', fullName: '乙', contacts: [{ id: 'b1', name: '王经理' }] },
    { id: 'a', fullName: '甲', contacts: [{ id: 'a2', name: '赵总' }, { id: 'a1', name: '吴经理' }] },
  ] }
  expect(followUpSummary(history, i18n.t, true)).toEqual({ type: '商机来源', related: '客户联系人：李四、张三 · 渠道：乙（王经理）、甲（赵总、吴经理）' })
  expect(followUpSummary({ ...history, contacts: [] }, i18n.t, true).related).toBe('渠道：乙（王经理）、甲（赵总、吴经理）')
  expect(followUpSummary(history, i18n.t, false).related).toBe('客户联系人：李四、张三')
  for (const channels of [null, []]) {
    expect(followUpSummary({ ...history, channels }, i18n.t, true).related).toBe('客户联系人：李四、张三')
    expect(followUpSummary({ ...history, contacts: [], channels }, i18n.t, true)).toEqual({ type: '商机来源', related: null })
  }
  for (const [breakthroughAchieved, label] of [[true, '已达成'], [false, '未达成']] as const) {
    expect(followUpSummary({ followUpType: 'keyContactBreakthrough', breakthroughAchieved, contacts, channels: null }, i18n.t, false))
      .toEqual({ type: `关键人突破 · ${label}`, related: '联系人：李四、张三' })
  }
})

it('日期和非空白正文必填，正文与下一步各自限制 4000 字符', () => {
  const limit = '字'.repeat(4000)
  const values = { ...source, content: limit, nextPlan: limit }
  expect(followUpErrors(values, options, i18n.t)).toEqual({})
  expect(followUpErrors({ ...values, date: null, content: ' \n ' }, options, i18n.t)).toEqual({
    date: customerModules.follow_up.required_date, content: customerModules.follow_up.required_content,
  })
  for (const key of ['content', 'nextPlan']) {
    expect(Object.keys(followUpErrors({ ...values, [key]: `${limit}字` }, options, i18n.t))).toEqual([key])
  }
})

it('总数缩减时收敛至有效页，非越界的空页不被误认成没有跟进', () => {
  expect(followUpPageTarget({ page: 3, total: 31, items: [] }, 3, 30)).toBe(2)
  expect(followUpPageTarget({ page: 2, total: 30, items: [] }, 2, 30)).toBe(1)
  expect(followUpPageTarget({ page: 1, total: 30, items: [] }, 2, 30)).toBe(1)
  expect(followUpPageTarget({ page: 1, total: 0, items: [] }, 3, 30)).toBe(1)
  expect(() => followUpPageTarget({ page: 2, total: 31, items: [] }, 2, 30)).toThrow()
})
