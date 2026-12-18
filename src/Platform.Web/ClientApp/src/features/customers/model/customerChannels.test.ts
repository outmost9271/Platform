import { expect, it } from 'vitest'
import { channelChoices, channelLinksChanged } from './customerChannels'

const first = { id: 'one', fullName: '华东渠道' }
const second = { id: 'two', fullName: '华南渠道' }

it('关联按编号集合比较：选多个、替换和清空都算变化，改名或换序不算', () => {
  const initial = new Set([first.id, second.id])
  expect(channelLinksChanged(new Set(), [])).toBe(false)
  expect(channelLinksChanged(new Set(), [first, second])).toBe(true)
  expect(channelLinksChanged(initial, [second, { ...first, fullName: '华东新名称' }])).toBe(false)
  expect(channelLinksChanged(initial, [first, { ...second, id: 'three' }])).toBe(true)
  expect(channelLinksChanged(initial, [])).toBe(true)
})

it('多选保持点选次序，可逐个移除或全部清空；已失效的候选保留名称直到主动移除', () => {
  const draft = [second, first]
  const options = channelChoices([first, second], [])
  expect(options.select(['two', 'one'])).toEqual(draft)
  expect(channelChoices(undefined, draft).invalid).toBe(false)
  const updated = channelChoices([first], draft)
  expect(updated.invalid).toBe(true)
  expect(updated.data).toContainEqual({ value: second.id, label: second.fullName })
  const remaining = updated.select([first.id])
  expect(remaining).toEqual([first])
  expect(channelChoices([first], remaining).invalid).toBe(false)
  expect(updated.select([])).toEqual([])
})
