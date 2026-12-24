import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig, type State } from 'swr'
import { expect, it } from 'vitest'
import { customerUrl } from '../api/customersApi'
import { useContactCache } from '../hooks/useCustomerCache'
import { customerReturn } from '../public/customerLinks'
import { contactValues } from './contactForm'
import { customerDrillFilters, customerDrillRequest, customerOriginQuery } from './customerDrill'

const dates = { from: '2028-02-29', to: '2028-03-01' }
const board = { period: 'custom', rangeStart: '2028-01-01', rangeEnd: '2028-03-31' }
const project = { result: 'won', stage: '7' }
const ticket = { priority: 'P2', status: 'active' }
const conditions = { ...dates, ...board, ...project, ...ticket, employment: 'notEmployed' }

it('各列表只接收本标签下钻条件，工单仅在请求时转换日期名', () => {
  const params = new URLSearchParams({ drill: '1', ...conditions, customerId: 'other', page: '99', startFrom: '2027-01-01' })
  expect(customerDrillRequest(params, 'contacts')).toEqual({ ...dates, employment: 'notEmployed' })
  expect(customerDrillRequest(params, 'projects')).toEqual({ ...dates, ...project })
  expect(customerDrillRequest(params, 'follow-ups')).toEqual(dates)
  expect(customerDrillRequest(params, 'tickets')).toEqual({ startFrom: dates.from, startTo: dates.to, ...ticket })
  expect(Object.fromEntries(customerDrillFilters(params, 'tickets'))).toEqual({ ...dates, ...ticket })
  expect(customerDrillFilters(params, 'overview').size).toBe(0)
})

it('项目完结阶段与已完结结果分开下钻，拒绝越界阶段', () => {
  for (const filters of [{ stage: '6', result: 'open' }, { stage: '7', result: 'invalid' }]) {
    const params = new URLSearchParams({ drill: '1', ...filters })
    expect(customerDrillRequest(customerOriginQuery(params, 'projects'), 'projects')).toEqual(filters)
  }
  expect(customerDrillRequest(new URLSearchParams('drill=1&stage=8'), 'projects')).toEqual({})
})

it.each(['contacts', 'projects', 'tickets', 'follow-ups'] as const)('%s 区分手动访问和全部时间下钻', (tab) => {
  const manual = new URLSearchParams(conditions)
  expect(customerDrillRequest(manual, tab)).toBeUndefined()
  manual.set('drill', 'true')
  expect(customerDrillFilters(manual, tab).size).toBe(0)
  expect(customerDrillRequest(new URLSearchParams({ drill: '1', ...board }), tab)).toEqual({})
})

it('同日有效，不完整、倒序或不存在的日期整对舍弃，不放宽枚举', () => {
  const day = '2028-02-29'
  const params = new URLSearchParams({ drill: '1', from: day, to: day, employment: 'complete' })
  expect(customerDrillRequest(params, 'contacts')).toEqual({ from: day, to: day, employment: 'complete' })
  for (const range of ['from=2028-01-01', 'from=2028-03-01&to=2028-02-29', 'from=2027-02-29&to=2027-03-01']) {
    const invalid = new URLSearchParams(`drill=1&${range}&result=all&stage=07&priority=p1&status=all&employment=false`)
    expect(customerDrillRequest(invalid, 'contacts')).toEqual({})
    expect(customerDrillRequest(invalid, 'projects')).toEqual({})
    expect(customerDrillRequest(invalid, 'tickets')).toEqual({})
  }
})

it.each(['projects', 'tickets'] as const)('%s 返回时再次校验来源，保留客户、页码、列表位置与看板范围', (tab) => {
  const params = new URLSearchParams({ drill: '1', ...conditions, customer: 'other', redirect: '/elsewhere' })
  const query = customerOriginQuery(params, tab)
  const expected = { drill: '1', ...dates, ...(tab === 'projects' ? project : ticket), ...board }
  expect(Object.fromEntries(query)).toEqual(expected)
  const customerId = 'id&tab=contacts'
  const origin = {
    tab, customerId, page: 3, listKey: 'original',
    query: `${query}&customer=other&tab=contacts&page=7&listKey=fake&url=/other`,
  }
  expect(customerReturn(origin, tab)).toEqual({
    to: `/customers?customer=id%26tab%3Dcontacts&tab=${tab}&page=3&${query}`,
    state: { listKey: 'original' },
  })
  expect(customerReturn({ ...origin, query: 'period=month&rangeStart=2027-03-01&priority=P1&result=won' }, tab)?.to)
    .toBe(`/customers?customer=id%26tab%3Dcontacts&tab=${tab}&page=3&period=month`)
})

it('联系人编辑同步全量与日期页，使可能改变归属的筛选页失效，不恢复失权缓存或修改其他客户', async () => {
  const cache = new Map<string, State>()
  let update!: ReturnType<typeof useContactCache>
  function ReadCache() {
    update = useContactCache('customer')
    return null
  }
  renderToStaticMarkup(<SWRConfig value={{ provider: () => cache }}><ReadCache /></SWRConfig>)
  const before = { ...contactValues(), id: 'contact', customerId: 'customer', name: '原名', isEmployed: true }
  const saved = { ...before, name: '新名', isEmployed: false }
  const all = `${customerUrl('customer')}/contacts?page=1`
  const dated = `${all}&from=${dates.from}&to=${dates.to}`
  const other = `${customerUrl('other')}/contacts?page=1`
  const revoked = `${all}&employment=unknown`
  const page = { items: [before], total: 1, page: 1 }
  const affected = [`${all}&employment=employed`, `${dated}&employment=complete`, `${all}&employment=notEmployed`]
  for (const key of [all, dated, other, ...affected]) cache.set(key, { data: page })
  cache.set(revoked, { data: null })
  await update(before, saved)
  for (const key of [all, dated]) expect(cache.get(key)?.data).toEqual({ ...page, items: [saved] })
  for (const key of affected) expect(cache.get(key)?.data).toBeUndefined()
  expect(cache.get(revoked)?.data).toBeNull()
  expect(cache.get(other)?.data).toEqual(page)
})
