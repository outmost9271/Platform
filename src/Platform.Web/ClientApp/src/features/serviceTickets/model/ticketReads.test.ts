import { describe, expect, it } from 'vitest'
import type { TicketList } from '../api/serviceTicketsApi'
import { ticketChoiceKeys, ticketListResult, ticketPageState } from './ticketReads'

const empty: TicketList = { items: [], page: 1, pageSize: 30, total: 0, businessToday: '2026-12-11', requestToken: '' }
const read = { enabled: true, page: 1, response: empty, validating: false, verified: true }

it('目录回访时区分未返回和已确认空目录，复核不清空结果，计数与明细不符时可重试', () => {
  const catalog = { items: [], total: 0, page: 1, requestToken: 'fixture' }
  const loading = { enabled: true, validating: true }
  expect(ticketListResult(undefined, loading)).toEqual({ phase: 'pending', data: undefined })
  expect(ticketListResult(catalog, loading)).toEqual({ phase: 'refreshing-empty', data: catalog })
  expect(ticketListResult(catalog, { ...loading, validating: false })).toEqual({ phase: 'empty', data: catalog })
  expect(ticketListResult({ ...catalog, total: 1 }, { ...loading, validating: false })).toEqual({ phase: 'failed', data: undefined })
})

describe('工单结果与返回位置', () => {
  it('同页零条在轮询和临时错误时仍是有效结果，未读取和异常缺行不能当成零条', () => {
    expect(ticketPageState({ ...read, validating: true })).toMatchObject({ phase: 'refreshing-empty', data: empty })
    expect(ticketPageState({ ...read, error: new Error() })).toMatchObject({ phase: 'stale', data: empty })
    expect(ticketPageState({ ...read, response: undefined })).toMatchObject({ phase: 'pending', data: undefined })
    expect(ticketPageState({ ...read, response: { ...empty, total: 1 } })).toMatchObject({ phase: 'failed', data: undefined })
  })

  it('越界响应不开放旧页操作，复核成功后才纠页，目标页复核完成才恢复位置', () => {
    const clamped = { ...read, page: 3 }
    for (const state of [{ verified: false }, { validating: true }, { error: new Error() }, { enabled: false }]) {
      expect(ticketPageState({ ...clamped, ...state })).toMatchObject({ data: undefined, correctedPage: undefined, canRestore: false })
    }
    expect(ticketPageState(clamped)).toMatchObject({ data: undefined, correctedPage: 1, canRestore: false })
    expect(ticketPageState({ ...read, verified: false })).toMatchObject({ data: empty, canRestore: false })
    expect(ticketPageState(read)).toMatchObject({ data: empty, canRestore: true })
  })
})

describe('工单远程候选', () => {
  it('新词防抖期间退订旧词，清词立即返回默认键，回显始终独立', () => {
    const url = '/options/contacts?customerId=one'
    const selectedKey = `${url}&selectedId=chosen`
    expect(ticketChoiceKeys(url, 'chosen', 'new', 'old')).toEqual({ waiting: true, key: null, selectedKey })
    expect(ticketChoiceKeys(url, 'chosen', 'new', 'new')).toEqual({ waiting: false, key: `${url}&search=new`, selectedKey })
    expect(ticketChoiceKeys(url, 'chosen', '', 'old')).toEqual({ waiting: false, key: `${url}&search=`, selectedKey })
  })

  it('联系人按客户和选中编号分别取数，缺少客户时两路均不启用', () => {
    expect(ticketChoiceKeys('/contacts?customerId=two', 'other', '', '').selectedKey).toBe('/contacts?customerId=two&selectedId=other')
    expect(ticketChoiceKeys(null, 'other', '', '')).toMatchObject({ key: null, selectedKey: null })
    expect(ticketChoiceKeys('/products', null, '', '')).toMatchObject({ key: '/products?search=', selectedKey: null })
  })
})
