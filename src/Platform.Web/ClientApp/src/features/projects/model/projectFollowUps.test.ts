import { describe, expect, it } from 'vitest'
import {
  hasProjectFollowUpChanges, projectFollowUpDraft, projectFollowUpErrors, projectFollowUpPayload, projectFollowUpSummary,
  reconcileProjectFollowUp, selectProjectChannels,
} from './projectFollowUps'

const contact = (id: string) => ({ id, name: `姓名${id}`, position: null })
const options = {
  version: 5,
  contacts: [contact('1'), contact('2')],
  channels: [
    { id: 'a', fullName: '渠道甲', contacts: [contact('3'), contact('4')] },
    { id: 'b', fullName: '渠道乙', contacts: [contact('5')] },
    { id: 'c', fullName: '渠道丙', contacts: [] },
  ],
}
const date = '2027-01-02'
const blank = projectFollowUpDraft(date)
const channels = [{ channelId: 'b', contactIds: ['5'] }, { channelId: 'a', contactIds: ['4', '3'] }]
const draft = { ...blank, contactIds: ['2', '1'], channels, content: '  走访\n沟通  ', nextPlan: ' 跟进 ' }

describe('项目跟进共用表单', () => {
  it('日期、两类对象合计至少一项、非空白正文依次校验，下一步计划可空', () => {
    expect(Object.keys(projectFollowUpErrors({ ...blank, date: null, content: '   ' }, options))).toEqual(['date', 'contactIds', 'content'])
    expect(projectFollowUpErrors({ ...blank, content: '沟通' }, { ...options, contacts: [] })).toHaveProperty('channels')
    expect(projectFollowUpErrors({ ...blank, content: '沟通' }, { ...options, channels: null })).toEqual({ contactIds: '请至少选择一位客户联系人。' })
    for (const field of ['content', 'nextPlan']) {
      expect(projectFollowUpErrors({ ...draft, [field]: '字'.repeat(4001) }, options)).toHaveProperty(field)
    }
    expect(() => projectFollowUpPayload({ ...blank, content: '沟通' }, options)).toThrow()
  })

  it('可单选任一类或同时多选，只按选择顺序提交编号，未选或无权也保留空数组', () => {
    expect(projectFollowUpPayload(draft, options)).toEqual({ version: 5, date, contactIds: ['2', '1'], channels, content: '走访\n沟通', nextPlan: '跟进' })
    expect(projectFollowUpPayload({ ...draft, contactIds: [] }, options)).toMatchObject({ contactIds: [], channels })
    for (const available of [options.channels, [], null]) {
      expect(projectFollowUpPayload({ ...draft, channels: [], nextPlan: ' ' }, { ...options, channels: available }))
        .toMatchObject({ contactIds: ['2', '1'], channels: [], nextPlan: '' })
    }
  })

  it('移除、重新选择和调序按渠道独立处理，空联系人渠道与未选人员分别阻止提交', () => {
    const kept = selectProjectChannels(channels, ['a'])
    expect(kept).toEqual([channels[1]])
    const next = selectProjectChannels(kept, ['b', 'a', 'c'])
    expect(next).toEqual([{ channelId: 'b', contactIds: [] }, channels[1], { channelId: 'c', contactIds: [] }])
    expect(Object.keys(projectFollowUpErrors({ ...draft, channels: next }, options))).toEqual(['channels.0.contactIds', 'channels.2.contactIds'])
    expect(() => projectFollowUpPayload({ ...draft, channels: next }, options)).toThrow()
    expect(selectProjectChannels(next, [])).toEqual([])
  })

  it('拒绝跨渠道、过期及重复编号，重新读取只剔除失效项并保留正文', () => {
    for (const change of [
      { contactIds: ['3'] }, { contactIds: ['1', '1'] }, { channels: [channels[0], channels[0]] },
      { channels: [{ channelId: 'a', contactIds: ['5'] }] }, { channels: [{ channelId: 'b', contactIds: ['5', '5'] }] },
    ]) expect(() => projectFollowUpPayload({ ...draft, ...change }, options)).toThrow()
    const latest = { ...options, contacts: [contact('2')], channels: [{ ...options.channels[0], contacts: [contact('3')] }] }
    expect(() => projectFollowUpPayload(draft, latest)).toThrow()
    expect(reconcileProjectFollowUp(draft, latest)).toEqual({ ...draft, contactIds: ['2'], channels: [{ channelId: 'a', contactIds: ['3'] }] })
    const denied = { ...options, channels: null }
    expect(() => projectFollowUpPayload(draft, denied)).toThrow()
    expect(reconcileProjectFollowUp(draft, denied)).toEqual({ ...draft, channels: [] })
  })

  it('仅选客户联系人或未完成联系人选择的渠道也保护草稿，保留日期重新开始时清空两类选择', () => {
    expect(hasProjectFollowUpChanges({ ...blank, contactIds: ['1'] }, date)).toBe(true)
    expect(hasProjectFollowUpChanges({ ...blank, channels: selectProjectChannels([], ['a']) }, date)).toBe(true)
    const reset = projectFollowUpDraft(date)
    expect(reset).toEqual({ date, content: '', nextPlan: '', contactIds: [], channels: [] })
    expect(hasProjectFollowUpChanges(reset, date)).toBe(false)
  })

  it('历史只用保存时的名称，渠道与人员按组对应，失权或脱敏时没有渠道占位', () => {
    const item = { contacts: [contact('2'), contact('1')], channels: [options.channels[1], options.channels[0]] }
    const zh = (value: string) => value
    expect(projectFollowUpSummary(item, true, zh)).toEqual(['客户联系人：姓名2、姓名1', '渠道联系人 · 渠道乙：姓名5', '渠道联系人 · 渠道甲：姓名3、姓名4'])
    expect(projectFollowUpSummary(item, false, zh)).toEqual(['客户联系人：姓名2、姓名1'])
    expect(projectFollowUpSummary({ contacts: [], channels: null }, true, zh)).toEqual([])
  })
})
