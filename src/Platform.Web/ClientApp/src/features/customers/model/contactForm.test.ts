import { createInstance } from 'i18next'
import { describe, expect, it } from 'vitest'
import customerModules from '../../../locales/zh-CN/customerModules.json'
import { contactErrors, contactPayload, contactValues } from './contactForm'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: { customerModules } } } })
const draft = { ...contactValues(), name: '张三', phones: ['13900139000'] }
const errors = (emails: string[]) => contactErrors({ ...draft, emails }, i18n.t)

describe('联系人可选资料', () => {
  it('空邮箱不作为一条记录提交，未填写与不在职有别', () => {
    expect(contactPayload(draft)).toMatchObject({ gender: null, isEmployed: null, emails: [], attitude: '' })
    expect(errors(['   '])).toEqual({})
    const edited = contactValues({ ...draft, id: '1', customerId: '2', isEmployed: false, attitude: null })
    expect(edited.isEmployed).toBe(false)
    expect(edited.attitude).toBe('')
    expect(contactPayload({ ...edited, emails: ['  First+one@example.org ', '', 'b@host.test'], attitude: '  认可\n服务 ' }))
      .toMatchObject({ isEmployed: false, emails: ['First+one@example.org', 'b@host.test'], attitude: '认可\n服务' })
  })

  it('无电话时保留一个可填写的输入框，清空后提交空数组', () => {
    const edited = contactValues({ ...draft, id: 'one', supplierId: 'supplier', phones: [] })
    expect(edited.phones).toEqual([''])
    for (const phones of [[], edited.phones, ['   ']]) {
      const values = { ...draft, phones }
      expect(contactErrors(values, i18n.t)).toEqual({})
      expect(contactPayload(values).phones).toEqual([])
    }
  })

  it('多条电话不跳过空行，校验格式、原行号和数量上限', () => {
    const phones = [' 13900139000 ', ' ', 'abc', '13900139000']
    expect(contactErrors({ ...draft, phones }, i18n.t)).toEqual({
      'phones.1': customerModules.phone_error,
      'phones.2': customerModules.phone_error,
      'phones.3': '与电话 1 重复。',
    })
    const ten = Array.from({ length: 10 }, (_, i) => `1390013900${i}`)
    expect(contactErrors({ ...draft, phones: ten }, i18n.t)).toEqual({})
    expect(contactErrors({ ...draft, phones: [...ten, '13900139010'] }, i18n.t)).toEqual({ phones: '最多填写 10 个电话。' })
  })

  it('两类联系人共用相同表单和电话规则，不把归属编号带入提交内容', () => {
    const channel = contactValues({ ...draft, id: 'one', channelId: 'channel', phones: [' 13800138000 ', '13800138000'] })
    const customer = contactValues({ ...draft, id: 'two', customerId: 'customer', phones: channel.phones })
    expect(channel).toEqual(customer)
    expect(contactErrors(channel, i18n.t)).toEqual({ 'phones.1': '与电话 1 重复。' })
    const payload = contactPayload({ ...channel, phones: [' 13800138000 '] })
    expect(payload.phones).toEqual(['13800138000'])
    expect(payload).not.toHaveProperty('channelId')
    expect(payload).not.toHaveProperty('customerId')
  })

  it('按原行号忽略空格、大小写查重，先填的地址保留原样', () => {
    expect(errors(['', ' Hello@EXAMPLE.org ', 'hello@example.org'])).toEqual({ 'emails.2': '与邮箱 2 重复。' })
    expect(errors(['hello@example.org', 'other@example.org'])).toEqual({})
  })

  it('邮箱数量和长度边界与电话独立', () => {
    const emails = Array.from({ length: 10 }, (_, index) => `user${index}@example.org`)
    expect(errors(emails)).toEqual({})
    expect(errors([...emails, 'extra@example.org'])).toHaveProperty('emails')
    const longest = `${'x'.repeat(242)}@example.org`
    expect(errors([longest])).toEqual({})
    expect(errors([`x${longest}`])['emails.0']).toBeTruthy()
    expect(contactErrors({ ...draft, phones: [], emails }, i18n.t)).toEqual({})
  })

  it.each(['plain', 'a@', '@example.org', 'a@b', 'a@@b.org', 'a b@c.org', 'a..b@c.org', 'a@-b.org', 'a@b..org', '张三 <a@b.org>'])(
    '无效邮箱在对应行报错：%s', (email) => expect(errors([email])['emails.0']).toBe(customerModules.email_error)
  )
})
