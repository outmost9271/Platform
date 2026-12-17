import { createInstance } from 'i18next'
import { expect, it, vi } from 'vitest'
import customerModules from '../../../locales/zh-CN/customerModules.json'
import {
  followUpContactsUrl, followUpDraft, followUpErrors, followUpPageTarget, followUpPayload, followUpsUrl,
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
    const values = { ...followUpDraft(), content: '  沟通需求\n\n  补充资料  ', nextPlan: ' \n ' }
    expect(followUpErrors(values, undefined, i18n.t)).toEqual({})
    expect(followUpPayload(values)).toEqual({
      date: '2026-12-02', contactId: null, method: null, content: '沟通需求\n\n  补充资料', nextPlan: null,
    })
  } finally {
    vi.useRealTimers()
  }
})

it('可选择第 31 位联系人，候选变化后不提交失效编号', () => {
  const contacts = Array.from({ length: 31 }, (_, i) => ({ id: String(i), name: `联系人${i}`, position: null }))
  const values = { ...followUpDraft(), contactId: '30', method: 'wechat' as const, content: '沟通', nextPlan: '  回访\n确认  ' }
  expect(followUpErrors(values, contacts, i18n.t)).toEqual({})
  expect(followUpPayload(values)).toMatchObject({ contactId: '30', method: 'wechat', nextPlan: '回访\n确认' })
  expect(followUpErrors(values, contacts.slice(0, 30), i18n.t)).toHaveProperty('contactId')
})

it('日期和非空白正文必填，正文与下一步各自限制 4000 字符', () => {
  const limit = '字'.repeat(4000)
  const values = { ...followUpDraft(), content: limit, nextPlan: limit }
  expect(followUpErrors(values, [], i18n.t)).toEqual({})
  expect(followUpErrors({ ...values, date: null, content: ' \n ' }, [], i18n.t)).toEqual({
    date: customerModules.follow_up.required_date, content: customerModules.follow_up.required_content,
  })
  for (const key of ['content', 'nextPlan']) {
    expect(Object.keys(followUpErrors({ ...values, [key]: `${limit}字` }, [], i18n.t))).toEqual([key])
  }
})

it('总数缩减时收敛至有效页，非越界的空页不被误认成没有跟进', () => {
  expect(followUpPageTarget({ page: 3, total: 31, items: [] }, 3, 30)).toBe(2)
  expect(followUpPageTarget({ page: 2, total: 30, items: [] }, 2, 30)).toBe(1)
  expect(followUpPageTarget({ page: 1, total: 30, items: [] }, 2, 30)).toBe(1)
  expect(followUpPageTarget({ page: 1, total: 0, items: [] }, 3, 30)).toBe(1)
  expect(() => followUpPageTarget({ page: 2, total: 31, items: [] }, 2, 30)).toThrow()
})
