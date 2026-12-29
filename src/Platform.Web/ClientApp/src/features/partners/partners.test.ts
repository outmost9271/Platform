import { expect, it } from 'vitest'
import {
  contactsUrl, lastPage, ownsContact, pageUrl, partnerDraft, updateContactPage, updatePartnerPage,
  type Channel, type PartnerContact, type Supplier,
} from './partners'

const item: Channel = {
  id: 'a', fullName: '渠道甲', channelType: 'Core', scale: null, mainVendors: 'A+B 厂商',
  cooperationNeeds: '联合交付', cooperationOpportunities: null, cooperationRecognition: null,
}
const page = { items: [item], total: 31, requestToken: 'test' }

it('新增不代选类型，编辑可清空选填字段，不把编号带入保存内容', () => {
  expect(partnerDraft('channels').channelType).toBeNull()
  expect(partnerDraft('channels', item)).toMatchObject({ channelType: 'Core', scale: '', cooperationNeeds: '联合交付' })
  expect(partnerDraft('channels', item)).not.toHaveProperty('id')
})

it('编辑回写匹配到的厂商，移出不再匹配的名称或类型，不等待重新读取', () => {
  const saved = { ...item, fullName: '渠道乙', channelType: 'HighValue' as const }
  expect(updatePartnerPage(page, item.id, saved, 'a+b').items).toEqual([saved])
  expect(updatePartnerPage(page, item.id, saved, '渠道甲').items).toEqual([])
  expect(updatePartnerPage(page, item.id, saved, '厂商', 'Core').total).toBe(30)
  expect(pageUrl('channels', 1, 'A+B', 'Core')).toBe('/api/channels?page=1&pageSize=30&search=A%2BB&channelType=Core')
})

it('供应商表单与查询不发送渠道字段，编辑后的匹配只取全称和供货范围', () => {
  const company = { phone: '010-12345678', email: 'info@example.org', website: 'https://example.org' }
  const supplier: Supplier = { id: 's', fullName: '供应商甲', supplyScope: 'UPS + 电源', address: null, notes: '机房', ...company }
  expect(partnerDraft('suppliers')).toMatchObject({ phone: '', email: '', website: '' })
  expect(partnerDraft('suppliers', supplier)).toEqual({ fullName: '供应商甲', supplyScope: 'UPS + 电源', address: '', notes: '机房', ...company })
  expect(pageUrl('suppliers', 2, 'UPS +', 'Core')).toBe('/api/suppliers?page=2&pageSize=30&search=UPS+%2B')
  const suppliers = { items: [supplier], total: 1, requestToken: 'test' }
  const saved = { ...supplier, fullName: '供应商乙' }
  expect(updatePartnerPage(suppliers, supplier.id, saved, 'ups').items).toEqual([saved])
  expect(updatePartnerPage(suppliers, supplier.id, saved, '供应商甲').total).toBe(0)
  expect(updatePartnerPage(suppliers, supplier.id, saved, '机房').items).toEqual([])
  expect(updatePartnerPage(suppliers, supplier.id, saved, 'example.org').items).toEqual([])
})

it('删除末页唯一记录后回到有效页，不重复扣减或移除其他记录', () => {
  const removed = updatePartnerPage(page, item.id)
  expect(removed.items).toEqual([])
  expect(lastPage(removed.total)).toBe(1)
  expect(updatePartnerPage(removed, item.id)).toBe(removed)
  expect(updatePartnerPage(page, 'b')).toBe(page)
  expect(lastPage(0)).toBe(1)
})

const contact: PartnerContact = {
  channelId: item.id, id: 'first', name: '陈晓', phones: ['13800138000'], emails: [], position: null,
  gender: null, isEmployed: null, salutation: null, attitude: null, notes: null,
}

it('渠道联系人按渠道隔离，新增、编辑与删除只修改对应联系人，重复确认不重复计数', () => {
  expect(contactsUrl('channels', 'a/b')).toBe('/api/channels/a%2Fb/contacts')
  expect(contactsUrl('channels', 'a')).not.toBe(contactsUrl('channels', 'b'))
  const initial = { items: [contact], total: 1, page: 1, requestToken: 'channel-token' }
  const second = { ...contact, id: 'second' }
  const added = updateContactPage(initial, { action: 'add', contact: second })
  expect(added.items).toEqual([contact, second])
  expect(updateContactPage(added, { action: 'add', contact: second })).toBe(added)
  const saved = { ...second, isEmployed: false, emails: ['test@example.org'] }
  const edited = updateContactPage(added, { action: 'edit', contact: saved })
  expect(edited).toEqual({ ...initial, items: [contact, saved], total: 2 })
  const removed = updateContactPage(edited, { action: 'delete', id: second.id })
  expect(removed).toEqual(initial)
  expect(updateContactPage(removed, { action: 'delete', id: second.id })).toBe(removed)
})

it('即使单位编号相同也不复用其他目录的联系人或缓存', () => {
  const { channelId, ...person } = contact
  const supplierContact = { ...person, supplierId: channelId }
  expect(contactsUrl('suppliers', channelId)).toBe('/api/suppliers/a/contacts')
  expect(ownsContact('suppliers', channelId, supplierContact)).toBe(true)
  expect(ownsContact('suppliers', 'b', supplierContact)).toBe(false)
  expect(ownsContact('suppliers', channelId, contact)).toBe(false)
  expect(ownsContact('channels', channelId, supplierContact)).toBe(false)
})

it('第 31 位联系人属于末页，移除末页唯一联系人后回到有效页', () => {
  const items = Array.from({ length: 30 }, (_, index) => ({ ...contact, id: String(index) }))
  const full = { items, total: 30, page: 1, requestToken: 'csrf' }
  const added = updateContactPage(full, { action: 'add', contact })
  expect(added.items).toEqual(items)
  expect(lastPage(added.total)).toBe(2)
  const deleted = updateContactPage({ ...added, items: [contact], page: 2 }, { action: 'delete', id: contact.id })
  expect(lastPage(deleted.total)).toBe(1)
})
