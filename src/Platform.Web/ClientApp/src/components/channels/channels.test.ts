import { expect, it } from 'vitest'
import { channelDraft, channelPageUrl, lastPage, updateChannelPage, type Channel } from './channels'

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
