import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig, type State } from 'swr'
import { expect, it } from 'vitest'
import { customersUrl, customerUrl, type CustomerList } from '../api/customersApi'
import type { ContactsData } from '../api/customerModulesApi'
import { useRemoveCustomerRecord } from './useCustomerCache'

function directory() {
  const cache = new Map<string, State>()
  const id = 'ABCDEF12-3456-4789-ABCD-1234567890AB'
  const detail = customerUrl(id)
  const contacts = `${detail}/contacts`
  let removeCustomer!: (id: string) => Promise<void>
  let removeContact!: typeof removeCustomer
  function ReadConfig() {
    removeCustomer = useRemoveCustomerRecord<CustomerList>(customersUrl)
    removeContact = useRemoveCustomerRecord<ContactsData>(contacts)
    return null
  }
  renderToStaticMarkup(<SWRConfig value={{ provider: () => cache }}><ReadConfig /></SWRConfig>)
  return { cache, id, detail, contacts, removeCustomer, removeContact }
}

it('从详情删除后同步未挂载的列表与筛选页，清除客户、联系人、跟进记录和候选，不影响其他客户', async () => {
  const { cache, id, detail, contacts, removeCustomer } = directory()
  const list = `${customersUrl}?page=2`
  const filtered = `${customersUrl}?page=1&status=normal`
  const other = `${customerUrl('other')}/contacts?page=1`
  const row = { id: id.toLowerCase() }
  const keep = { id: 'other' }
  cache.set(list, { data: { page: 2, total: 31, items: [row] } })
  cache.set(filtered, { data: { page: 1, total: 2, items: [keep, row] } })
  cache.set(detail, { data: { customer: row } })
  cache.set(`${contacts}?page=2`, { data: { items: [row] } })
  cache.set(`${detail}/follow-ups?page=1`, { data: { items: [row] } })
  cache.set(`${detail}/follow-up-contacts`, { data: { customerId: row.id, contacts: [row], channels: [{ id: 'channel', contacts: [keep] }] } })
  cache.set(other, { data: { items: [keep] } })
  await removeCustomer(id)
  await removeCustomer(id)
  expect(cache.get(list)?.data).toEqual({ page: 2, total: 30, items: [] })
  expect(cache.get(filtered)?.data).toEqual({ page: 1, total: 1, items: [keep] })
  expect(cache.get(detail)?.data).toBeNull()
  expect(cache.get(`${contacts}?page=2`)?.data).toBeNull()
  expect(cache.get(`${detail}/follow-ups?page=1`)?.data).toBeNull()
  expect(cache.get(`${detail}/follow-up-contacts`)?.data).toBeNull()
  expect(cache.get(other)?.data).toEqual({ items: [keep] })
})

it('联系人删除只更新当前客户的联系人记录，即使两个编号相同也不删除客户', async () => {
  const { cache, id, detail, contacts, removeContact } = directory()
  const row = { id }
  const list = `${customersUrl}?page=1`
  cache.set(list, { data: { items: [row], total: 1 } })
  cache.set(detail, { data: { customer: row } })
  cache.set(`${contacts}?page=1`, { data: { items: [row], total: 1 } })
  await removeContact(id)
  expect(cache.get(`${contacts}?page=1`)?.data).toEqual({ items: [], total: 0 })
  expect(cache.get(list)?.data).toEqual({ items: [row], total: 1 })
  expect(cache.get(detail)?.data).toEqual({ customer: row })
})
