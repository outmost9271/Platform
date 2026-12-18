import { expect, it } from 'vitest'
import {
  channelContactsUrl, channelDraft, channelFollowUpsUrl, channelPageUrl, isChannelId, lastPage, updateChannelPage,
  updateContactPage, withFollowUp, type Channel, type ChannelContact, type ChannelFollowUp,
} from './channels'

const item: Channel = {
  id: 'a', fullName: '渠道甲', channelType: 'Core', scale: null, mainVendors: 'A+B 厂商',
  cooperationNeeds: '联合交付', cooperationOpportunities: null, cooperationRecognition: null,
}
const page = { items: [item], total: 31, requestToken: 'test' }

it('新增不代选类型，编辑可清空选填字段，不把编号带入保存内容', () => {
  expect(channelDraft().channelType).toBeNull()
  expect(channelDraft(item)).toMatchObject({ channelType: 'Core', scale: '', cooperationNeeds: '联合交付' })
  expect(channelDraft(item)).not.toHaveProperty('id')
})

it('编辑回写匹配到的厂商，移出不再匹配的名称或类型，不等待重新读取', () => {
  const saved = { ...item, fullName: '渠道乙', channelType: 'HighValue' as const }
  expect(updateChannelPage(page, item.id, saved, 'a+b').items).toEqual([saved])
  expect(updateChannelPage(page, item.id, saved, '渠道甲').items).toEqual([])
  expect(updateChannelPage(page, item.id, saved, '厂商', 'Core').total).toBe(30)
  expect(channelPageUrl(1, 'A+B', 'Core')).toBe('/api/channels?page=1&pageSize=30&search=A%2BB&channelType=Core')
})

it('删除末页唯一记录后回到有效页，不重复扣减或移除其他记录', () => {
  const removed = updateChannelPage(page, item.id)
  expect(removed.items).toEqual([])
  expect(lastPage(removed.total)).toBe(1)
  expect(updateChannelPage(removed, item.id)).toBe(removed)
  expect(updateChannelPage(page, 'b')).toBe(page)
  expect(lastPage(0)).toBe(1)
})

const contact: ChannelContact = {
  channelId: item.id, id: 'first', name: '陈晓', phones: ['13800138000'], emails: [], position: null,
  gender: null, isEmployed: null, salutation: null, attitude: null, notes: null,
}

it('渠道联系人按渠道隔离，新增、编辑与删除只修改对应联系人，重复确认不重复计数', () => {
  expect(channelContactsUrl('a/b')).toBe('/api/channels/a%2Fb/contacts')
  expect(channelContactsUrl('a')).not.toBe(channelContactsUrl('b'))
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

it('第 31 位联系人属于末页，移除末页唯一联系人后回到有效页', () => {
  const items = Array.from({ length: 30 }, (_, index) => ({ ...contact, id: String(index) }))
  const full = { items, total: 30, page: 1, requestToken: 'csrf' }
  const added = updateContactPage(full, { action: 'add', contact })
  expect(added.items).toEqual(items)
  expect(lastPage(added.total)).toBe(2)
  const deleted = updateContactPage({ ...added, items: [contact], page: 2 }, { action: 'delete', id: contact.id })
  expect(lastPage(deleted.total)).toBe(1)
})

it('跟进按指定渠道独立读取，不把无效链接拼入接口路径', () => {
  const id = '4fd08f12-1551-44fa-a783-59138f7b4890'
  expect(isChannelId(id.toUpperCase())).toBe(true)
  expect(channelFollowUpsUrl(id)).toBe(`/api/channels/${id}/follow-ups`)
  for (const value of ['', 'invalid', '..', `${id}/other`, `${id}?page=2`]) expect(isChannelId(value)).toBe(false)
})

it('保存后立即按跟进日期和录入时间倒序回填，同步刷新已读到的新记录不重复追加', () => {
  const entry: ChannelFollowUp = {
    id: 'new', date: '2026-12-11', content: '到访', userId: 'u', userName: '员工', createdAt: 200,
  }
  const initial = {
    channelId: item.id, fullName: item.fullName, requestToken: 'token',
    items: [
      { ...entry, id: 'laterDay', date: '2026-12-12', createdAt: 100 },
      { ...entry, id: 'laterTime', createdAt: 300 },
      { ...entry, id: 'earlierTime', createdAt: 100 },
    ],
  }
  const updated = withFollowUp(initial, entry)
  expect(updated.items.map(({ id }) => id)).toEqual(['laterDay', 'laterTime', 'new', 'earlierTime'])
  expect(withFollowUp(updated, entry)).toBe(updated)
  expect(initial.items).toHaveLength(3)
  expect(withFollowUp({ ...initial, items: [] }, entry).items).toEqual([entry])
})
