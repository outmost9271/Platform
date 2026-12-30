import { expect, test, type Locator, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import type { ChannelOption } from '../../src/features/partners/public/channelOptions'
import type { Contact } from '../../src/features/customers/public/contracts'
import { customerOverview, mockMember } from './helpers'

test.beforeEach(mockMember)

async function mockModules(page: Page, id = 'abcdef12-3456-4789-abcd-1234567890ab') {
  const customer = {
    id,
    fullName: '模块演示客户有限公司',
    shortName: '演示客户' as string | null,
    registrationStatus: 'normal',
  }
  const mock = {
    id, customer, detailFailure: 0, listFailure: false, contactWrites: 0,
    contacts: [] as Contact[], channels: [] as ChannelOption[],
  }
  let sequence = 0
  await page.route('**/api/customers**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (request.method() !== 'GET') expect(request.headers()['x-csrf-token']).toBe('csrf')
    if (path.endsWith('/overview')) {
      expect(request.method()).toBe('GET')
      expect(path).toBe(`/api/customers/${id}/overview`)
      return route.fulfill({ json: customerOverview(mock.contacts.length) })
    }
    if (path.endsWith('/base')) {
      Object.assign(customer, request.postDataJSON())
      return route.fulfill({ json: customer })
    }
    if (path.endsWith('/alias')) {
      customer.shortName = request.postDataJSON().name
      return route.fulfill({ status: 204 })
    }
    if (path.includes('/contacts')) {
      if (request.method() === 'GET')
        return route.fulfill({ json: { items: mock.contacts, total: mock.contacts.length, page: 1 } })
      const contactId = path.split('/').pop()!
      if (request.method() === 'DELETE') {
        mock.contacts = mock.contacts.filter((c) => c.id !== contactId)
        return route.fulfill({ status: 204 })
      }
      mock.contactWrites++
      const input = request.postDataJSON()
      const contact = { id: request.method() === 'POST' ? String(++sequence) : contactId, customerId: id, ...input }
      mock.contacts = mock.contacts.filter((c) => c.id !== contact.id)
      mock.contacts.push(contact)
      return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: contact })
    }
    if (path === '/api/customers') {
      if (mock.listFailure) return route.fulfill({ status: 503, json: {} })
      return route.fulfill({ json: { items: [customer], total: 1, page: 1, requestToken: 'csrf' } })
    }
    if (mock.detailFailure) return route.fulfill({ status: mock.detailFailure, json: {} })
    const counts = { contacts: mock.contacts.length, projects: null, tickets: 0, followUps: 0 }
    return route.fulfill({ json: { customer, counts, channels: mock.channels, requestToken: 'csrf' } })
  })
  return mock
}

async function goToCustomer(page: Page, name: string) {
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page).toHaveURL(/\/customers\?customer=/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

function contactsTab(page: Page) {
  return page.getByRole('tab', { name: /^联系人/ })
}

async function editContact(page: Page, name: string) {
  await page.getByRole('list', { name: '联系人' }).getByRole('button', { name, exact: true }).click()
  const record = page.getByRole('dialog', { name, exact: true })
  await record.getByRole('button', { name: '编辑联系人' }).click()
  return page.getByRole('dialog', { name: '编辑联系人', exact: true })
}

test('restore-list', { tag: '@客户详情返回与后退恢复列表页，原页消失时回退到有效页' }, async ({ page }) => {
  const { id } = await mockModules(page)
  let total = 90
  await page.route((url) => url.pathname === '/api/customers', (route) => {
    const current = Number(new URL(route.request().url()).searchParams.get('page'))
    const items = Array.from({ length: Math.max(0, Math.min(30, total - (current - 1) * 30)) }, (_, i) => ({
      id: i === 29 ? id : `customer-${i}`, fullName: `第${current}页客户${i + 1}`, shortName: null, registrationStatus: 'normal',
    }))
    return route.fulfill({ json: { items, total, page: current, requestToken: 'csrf' } })
  })
  await page.goto('/customers')
  await page.getByRole('button', { name: '3', exact: true }).click()
  const name = '第3页客户30'
  const row = page.getByRole('link', { name, exact: true })
  await row.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => scrollY)
  await goToCustomer(page, name)
  const back = page.getByRole('link', { name: '返回客户列表' })
  await back.click()
  await expect(row).toBeVisible()
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(y, 0)
  await goToCustomer(page, name)
  await expect(back).toBeVisible()
  await page.goBack()
  await expect(row).toBeVisible()
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(y, 0)
  await goToCustomer(page, name)
  total = 55
  await back.click()
  await expect(page.getByRole('link', { name: '第2页客户1', exact: true })).toBeVisible()
})

function longContact(customerId: string, id: string, name: string): Contact {
  return {
    id, customerId, name, salutation: '老师', position: '项目负责人',
    gender: 'female', isEmployed: false, attitude: '认可服务质量',
    emails: Array.from({ length: 10 }, (_, i) => `project-${i}@example.com`),
    phones: Array.from({ length: 10 }, (_, i) => `1390013900${i}`),
    notes: `${name}的备注\n${'交接记录。'.repeat(60)}\n备注末行`,
  }
}

test('customer-overview', { tag: '@客户详情默认展示全部时间概览，切换本月后按同一范围下钻联系人' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-02-28T04:00:00Z'))
  const mock = await mockModules(page)
  const contact = longContact(mock.id, 'one', '周宁')
  mock.contacts.push(contact)
  const overview = `**/api/customers/${mock.id}/overview`
  await page.goto('/customers')
  const initial = page.waitForResponse(`${overview}*`)
  await goToCustomer(page, mock.customer.fullName)
  await expect(page).toHaveURL(`/customers?customer=${mock.id}`)
  await expect(page.getByRole('tab', { name: '客户概览', exact: true })).toHaveAttribute('aria-selected', 'true')
  const params = new URL((await initial).url()).searchParams
  expect(params.has('from')).toBe(false)
  expect(params.has('to')).toBe(false)
  const drill = page.getByRole('button', { name: '查看联系人明细', exact: true })
  await expect(drill).toBeVisible()
  const periods = page.getByRole('radiogroup').filter({ hasText: '全部时间' })
  await expect(periods.getByRole('radio', { name: '全部时间', exact: true })).toBeChecked()
  for (const label of ['本年度', '本季度', '本月', '自定义'])
    await expect(periods.getByText(label, { exact: true })).toBeVisible()

  await periods.getByText('自定义', { exact: true }).click()
  const picker = page.getByRole('dialog', { name: '自定义统计区间' })
  await picker.getByRole('button', { name: '本季度', exact: true }).click()
  await expect(picker.getByLabel('结束日期', { exact: true })).toHaveValue('2026-02-28')
  await picker.getByRole('button', { name: '取消', exact: true }).click()
  await expect(periods.getByRole('radio', { name: '全部时间', exact: true })).toBeChecked()
  const monthly = page.waitForResponse(`${overview}?*`)
  await periods.getByText('本月', { exact: true }).click()
  await expect(periods.getByRole('radio', { name: '本月', exact: true })).toBeChecked()
  const range = { from: '2026-02-01', to: '2026-02-28' }
  expect(Object.fromEntries(new URL((await monthly).url()).searchParams)).toMatchObject(range)
  const contacts = page.waitForRequest(`**/api/customers/${mock.id}/contacts?*`)
  await drill.click()
  expect(Object.fromEntries(new URL((await contacts).url()).searchParams)).toMatchObject(range)
  await expect(contactsTab(page)).toHaveAttribute('aria-selected', 'true')
  const url = new URL(page.url())
  expect(url.pathname).toBe('/customers')
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ customer: mock.id, tab: 'contacts', drill: '1', ...range })
  await expect(page.getByRole('list', { name: '联系人' }).getByRole('button', { name: contact.name, exact: true })).toBeVisible()
})

test('customer-project-stages', { tag: '@客户概览按项目完结与已完结分别下钻，回显进行中与无效' }, async ({ page }) => {
  const { id, customer } = await mockModules(page)
  const stages = ['需求识别', '价值认可', '推动立项', '引导采购', '制定投标策略', '项目完结']
  const counts = [0, 0, 0, 0, 0, 1, 1]
  const projects = {
    total: 2, amount: 100.09,
    stages: [...stages, '已完结'].map((name, i) => ({ name, stage: i + 1, count: counts[i] })),
    results: ['open', 'won', 'lost', 'invalid'].map((result) => {
      const count = Number(result === 'open' || result === 'invalid')
      return { result, count, amount: result === 'open' ? 100.09 : 0 }
    }),
  }
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'owner', role: 'Admin' } }))
  await page.route(`**/api/customers/${id}`, (route) => route.fulfill({ json: {
    customer, counts: { contacts: 0, projects: 2, tickets: 0, followUps: 0 }, channels: null, requestToken: 'csrf',
  } }))
  await page.route(`**/api/customers/${id}/overview`, (route) => route.fulfill({ json: { ...customerOverview(), projects } }))
  await page.route('**/api/sales-projects/metadata', (route) => route.fulfill({ json: {
    stageLayout: 'horizontal',
    stages: stages.map((name, i) => ({ name, number: i + 1, fields: [], tasks: [] })),
  } }))
  await page.route('**/api/sales-projects?**', (route) => {
    const query = new URL(route.request().url()).searchParams
    expect(query.get('customerId')).toBe(id)
    const stage = Number(query.get('stage'))
    const item = { stage, id: `p${stage}`, name: `商机${stage}`, code: `XM${stage}`, ownerName: '销售',
      opportunityAmount: stage === 6 ? 100.09 : null, result: stage === 6 ? 'open' : 'invalid' }
    return route.fulfill({ json: { items: [item], total: 1, page: 1, stageCounts: counts } })
  })
  await page.goto(`/customers?customer=${id}`)
  await expect(page.getByRole('button', { name: '查看商机金额明细' })).toContainText('100.09')
  await expect(page.getByRole('region', { name: '项目概况' })).toContainText('100.09')
  await expect(page.getByRole('region', { name: '项目概况' }).getByRole('button', { name: /^无效/ })).toBeVisible()
  for (const [stage, label, result] of [['6', '项目完结', '进行中'], ['7', '已完结', '无效']]) {
    await page.getByRole('region', { name: '项目概况' }).getByRole('button', { name: new RegExp(`^${label}`) }).click()
    await expect(page).toHaveURL((url) => url.searchParams.get('stage') === stage)
    await expect(page.getByRole('group', { name: '来自客户概览' })).toContainText(label)
    const row = page.getByRole('list', { name: '关联项目' }).getByRole('link')
    await expect(row).toContainText(`商机${stage}`)
    await expect(row).toHaveAttribute('href', `/projects/p${stage}`)
    await expect(row).toContainText(stage === '6' ? '100.09' : '—')
    await expect(row).toContainText(label)
    await expect(row).toContainText(result)
    if (stage === '7') {
      await page.getByRole('button', { name: '切换页面语言' }).click()
      await page.getByRole('menuitem', { name: /繁體中文/ }).click()
      await expect(page.getByRole('list', { name: '關聯專案' }).getByRole('link')).toContainText('無效')
    }
    await page.getByRole('button', { name: /返回概[览覽]/ }).click()
  }
})

test('customer-history', { tag: '@商机来源须有客户联系人或配对渠道，切换类型清除选择并保留正文，多人保存后更新时间线' }, async ({ page }) => {
  const mock = await mockModules(page)
  const { id } = mock
  mock.channels = [{ id: 'linked', fullName: '已关联渠道' }]
  await page.route('**/api/account/profile', (route) => route.fulfill({
    json: { userId: 'owner', role: 'User', permissions: ['channels.access'] },
  }))
  const entries: Record<string, unknown>[] = []
  const contacts = [{ id: 'contact', name: '周宁', position: '客户经理' }, { id: 'second', name: '张华', position: null }]
  await page.route(`**/api/customers/${id}/follow-up-contacts`, (route) => route.fulfill({ json: {
    customerId: id, contacts, channels: [{ ...mock.channels[0], contacts: [
      { id: 'partner', name: '李工', position: null }, { id: 'partner2', name: '陈工', position: null },
    ] }],
  } }))
  await page.route(`**/api/customers/${id}/follow-ups**`, async (route) => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { items: entries, page: 1, total: entries.length } })
    expect(request.method()).toBe('POST')
    expect(request.headers()['x-csrf-token']).toBe('csrf')
    const input = request.postDataJSON()
    expect(input).toEqual({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), contactIds: ['contact', 'second'],
      followUpType: 'keyContactBreakthrough', breakthroughAchieved: false, content: '确认需求', nextPlan: '发送报价' })
    const { date, followUpType, breakthroughAchieved, content, nextPlan } = input
    entries.unshift({ id: 'entry', date, followUpType, breakthroughAchieved, content, nextPlan, contacts: contacts.map(({ id, name }) => ({ id, name })),
      channels: [], authorName: '记录人', createdAt: Date.now() })
    return route.fulfill({ status: 201, json: entries[0] })
  })
  await page.goto(`/customers?customer=${id}`)
  await expect(page.getByRole('tab', { name: '客户概览', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(contactsTab(page)).toHaveAttribute('aria-selected', 'false')
  await expect(page.getByRole('tab', { name: /^关联项目/ })).toHaveCount(0)
  const history = page.getByRole('tab', { name: /^跟进记录/ })
  await history.click()
  await expect(page.getByRole('heading', { name: '模块演示客户有限公司' })).toBeVisible()
  await expect(page.getByText('暂无跟进记录', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '新增跟进' }).click()
  const dialog = page.getByRole('dialog', { name: '新增跟进' })
  const type = dialog.getByRole('combobox', { name: '跟进类型' })
  const channels = dialog.getByRole('combobox', { name: /^关联渠道/ })
  const people = dialog.getByRole('combobox', { name: /^联系人/ })
  const customerContacts = dialog.getByRole('combobox', { name: /^客户联系人/ })
  const partner = dialog.getByRole('combobox', { name: /已关联渠道的联系人/ })
  await expect(dialog.getByLabel('跟进方式')).toHaveCount(0)
  await expect(people).toHaveCount(0)
  await expect(channels).toHaveCount(0)
  await expect(customerContacts).toHaveCount(0)
  await type.click()
  await page.getByRole('option', { name: '商机来源' }).click()
  await expect(customerContacts).toBeEnabled()
  const result = dialog.getByRole('radiogroup', { name: /突破结果/ })
  await expect(result).toHaveCount(0)
  await expect(partner).toHaveCount(0)
  await dialog.getByLabel('跟进内容').fill(' 确认需求 ')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog.getByText('请至少选择一位客户联系人或一个关联渠道。')).toBeVisible()
  expect(entries).toHaveLength(0)
  await customerContacts.click()
  await page.getByRole('option', { name: /周宁/ }).click()
  await customerContacts.press('Escape')
  await channels.click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: '已关联渠道' }).click()
  await channels.press('Escape')
  await expect(partner).toBeEnabled()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog.getByText('请为该渠道至少选择一位联系人。')).toBeVisible()
  expect(entries).toHaveLength(0)
  await partner.click()
  await page.getByRole('option', { name: '李工' }).click()
  await page.getByRole('option', { name: '陈工' }).click()
  await partner.press('Escape')
  await expect(dialog.getByRole('button', { name: '移除「李工」' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '移除「陈工」' })).toBeVisible()
  await type.click()
  await page.getByRole('option', { name: '关键人突破' }).click()
  await expect(partner).toHaveCount(0)
  await expect(customerContacts).toHaveCount(0)
  await expect(channels).toHaveCount(0)
  await expect(dialog.getByLabel('跟进内容')).toHaveValue(' 确认需求 ')
  await expect(people).toBeEnabled()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog.getByText('请至少选择一位联系人。')).toBeVisible()
  await people.click()
  await page.getByRole('option', { name: /周宁/ }).click()
  await page.getByRole('option', { name: '张华' }).click()
  await people.press('Escape')
  await dialog.getByLabel('下一步计划').fill('发送报价')
  await expect(result.getByRole('radio', { checked: false })).toHaveCount(2)
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog.getByText('请选择突破结果。')).toBeVisible()
  await expect(result.getByRole('radio', { name: '已达成' })).toBeFocused()
  expect(entries).toHaveLength(0)
  await result.getByRole('radio', { name: '未达成' }).check()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toBeHidden()
  await expect(history).toContainText('1')
  const panel = page.getByRole('tabpanel')
  for (const value of ['周宁、张华', '关键人突破 · 未达成', '确认需求', '发送报价', '记录人']) await expect(panel).toContainText(value)
  expect(entries).toHaveLength(1)
})

const invalidPhone = '请输入有效的电话号码，最多 40 个字符。'

for (const scheme of ['light', 'dark'] as const) {
  test(`independent-edits-${scheme}`, { tag: `@客户基础、简称和联系人模块独立维护：${scheme}` }, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await mockModules(page)
    await page.goto('/customers')
    await goToCustomer(page, '模块演示客户有限公司')
    await expect(page).toHaveURL(/customer=/)
    const basic = page.getByRole('region', { name: '基础信息', exact: true })
    const alias = basic.getByRole('region', { name: '客户简称', exact: true })
    const contacts = page.getByRole('tabpanel').getByRole('region', { name: '联系人', exact: true })
    const addContact = page.getByRole('button', { name: '新增联系人' })
    await contactsTab(page).click()
    await expect(contactsTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(basic.getByRole('heading', { name: '模块演示客户有限公司', exact: true })).toBeVisible()
    await expect(basic.getByText('正常', { exact: true })).toBeVisible()
    await expect(alias.getByText('演示客户', { exact: true })).toBeVisible()
    await expect(page.getByText('演示客户', { exact: true })).toHaveCount(1)
    await expect(page.getByText('模块演示客户有限公司')).toHaveCount(1)
    await expect(page.getByRole('link', { name: '返回客户列表' })).toHaveAttribute('href', '/customers')
    await expect(page.getByRole('tab', { name: '客户', exact: true })).toHaveCount(0)
    await expect(contacts.locator('[data-empty-appearance="compact"]')).toContainText('暂无联系人')
    await expect(basic.getByRole('heading')).not.toContainText('演示客户简称')
    await alias.getByRole('button', { name: '设置简称' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('客户简称').fill('客户新简称')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(alias).toContainText('客户新简称')
    await expect(dialog).not.toBeVisible()
    await basic.getByRole('button', { name: '编辑基础信息' }).click()
    await expect(dialog.getByLabel('客户简称')).toHaveCount(0)
    await dialog.getByLabel('客户名称').fill('模块演示客户更新有限公司')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(basic).toContainText('模块演示客户更新有限公司')
    await expect(alias).toContainText('客户新简称')
    await expect(dialog).not.toBeVisible()
    await addContact.click()
    await dialog.getByLabel('联系人姓名').fill('张三')
    await expect(dialog.getByLabel('电话 1', { exact: true })).not.toHaveAttribute('required', '')
    await expect(dialog.getByRole('button', { name: '移除电话', exact: true })).toBeDisabled()
    await expect(dialog.getByRole('checkbox')).toHaveCount(0)
    await expect(dialog.getByLabel('邮箱 1', { exact: true })).not.toHaveAttribute('required', '')
    for (const label of ['性别', '是否在职', '对我司态度']) {
      await expect(dialog.getByLabel(label, { exact: true })).toHaveValue('')
    }
    await dialog.getByLabel('职务', { exact: true }).fill('采购经理')
    await dialog.getByLabel('电话 1', { exact: true }).fill('invalid')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByText(invalidPhone)).toBeVisible()
    await expect(dialog.getByLabel('电话 1', { exact: true })).toHaveAccessibleDescription(invalidPhone)
    await dialog.getByLabel('电话 1', { exact: true }).fill('+86 13800138000')
    await dialog.getByRole('button', { name: '添加电话', exact: true }).click()
    await dialog.getByLabel('电话 2', { exact: true }).fill('+86 13800138000')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByText('与电话 1 重复。')).toBeVisible()
    await expect(dialog.getByLabel('电话 2', { exact: true })).toHaveAccessibleDescription('与电话 1 重复。')
    await dialog.getByLabel('电话 2', { exact: true }).fill('020-88888888')
    await expect(dialog.getByLabel('称呼', { exact: true })).toHaveAttribute(
      'placeholder',
      '例如：陈工、李经理'
    )
    await dialog.getByLabel('称呼', { exact: true }).fill('黎工')
    await dialog.getByLabel('备注', { exact: true }).fill('负责采购对接')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const first = contacts.getByRole('listitem').filter({ hasText: '张三' })
    await expect(first).not.toContainText('主要联系人')
    await expect(first).toContainText('采购经理')
    await expect(first).toContainText('黎工')
    await expect(first).toContainText('+86 13800138000')
    await expect(first).toContainText('020-88888888')
    await addContact.click()
    await dialog.getByLabel('联系人姓名').fill('李四')
    await dialog.getByLabel('电话 1', { exact: true }).fill('13900139000')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const second = contacts.getByRole('listitem').filter({ hasText: '李四' })
    await expect(second).toContainText('13900139000')
    await expect(first).not.toContainText('主要联系人')
    const edit = await editContact(page, '张三')
    await expect(edit.getByLabel('联系人姓名')).toHaveValue('张三')
    await expect(edit.getByLabel('电话 2', { exact: true })).toHaveValue('020-88888888')
    await edit.getByRole('button', { name: '移除电话', exact: true }).first().click()
    await expect(edit.getByLabel('电话 1', { exact: true })).toHaveValue('020-88888888')
    await edit.getByLabel('称呼', { exact: true }).fill('')
    await edit.getByLabel('联系人姓名').fill('张三更新')
    await edit.getByRole('button', { name: '保存', exact: true }).click()
    await expect(first).toContainText('张三更新')
    await expect(edit).toBeHidden()
    const current = page.getByRole('dialog', { name: '张三更新', exact: true })
    await expect(current).toContainText('020-88888888')
    await expect(current).not.toContainText('+86 13800138000')
    await expect(current).not.toContainText('黎工')
    const remove = current.getByRole('button', { name: '删除联系人' })
    const confirm = page.getByRole('dialog', { name: '删除联系人' })
    await remove.click()
    await expect(confirm).toContainText('张三更新')
    await confirm.getByRole('button', { name: '取消', exact: true }).click()
    await expect(confirm).toBeHidden()
    await expect(first).toBeVisible()
    await remove.click()
    await confirm.getByRole('button', { name: '确认', exact: true }).click()
    await expect(first).toHaveCount(0)
    await expect(dialog).toHaveCount(0)
    await expect(contacts.getByText('共 1 位联系人')).toBeVisible()
    await page.reload()
    await expect(second).toBeVisible()
    await page.setViewportSize({ width: desktopMinWidth, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  })
}

test('linked-channels', { tag: '@客户扩展信息：搜索多选渠道、保存失败保留、重新打开后清空' }, async ({ page }) => {
  const mock = await mockModules(page)
  const options = [{ id: 'east', fullName: '东海信息' }, { id: 'west', fullName: '西岭科技' }]
  await page.route('**/api/account/profile', (route) => route.fulfill({
    json: { userId: 'owner', role: 'User', permissions: ['channels.access'] },
  }))
  await page.route('**/api/channels/options', (route) => route.fulfill({ json: options }))
  const writes: string[][] = []
  await page.route(`**/api/customers/${mock.id}/channels`, (route) => {
    const request = route.request()
    expect(request.method()).toBe('PUT')
    expect(request.headers()['x-csrf-token']).toBe('csrf')
    const { channelIds } = request.postDataJSON()
    expect(request.postDataJSON()).toEqual({ channelIds })
    writes.push(channelIds)
    if (writes.length === 1) return route.fulfill({ status: 503, json: {} })
    if (writes.length === 3) return route.fulfill({ status: 409, json: { status: 409, data: [options[0]] } })
    mock.channels = options.filter((item) => channelIds.includes(item.id))
    return route.fulfill({ json: mock.channels })
  })
  await page.goto(`/customers?customer=${mock.id}`)
  const links = page.getByRole('region', { name: '关联渠道', exact: true })
  const edit = links.getByRole('button', { name: '设置关联渠道' })
  await expect(links).toContainText('暂未关联渠道')
  await edit.click()
  const dialog = page.getByRole('dialog', { name: '设置关联渠道' })
  const field = dialog.getByRole('combobox', { name: '关联渠道', exact: true })
  await field.fill('东海')
  await expect(page.getByRole('option', { name: '西岭科技' })).toHaveCount(0)
  await page.getByRole('option', { name: '东海信息' }).click()
  await page.getByRole('option', { name: '西岭科技' }).click()
  await field.press('Escape')
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('保存失败')
  await expect(dialog.getByText('东海信息', { exact: true })).toBeVisible()
  await save.click()
  await expect(links).toContainText('东海信息、西岭科技')
  await edit.click()
  await dialog.getByRole('button', { name: '清除选择' }).click()
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('以下渠道仍被引用，无法解除关联：东海信息。本次修改未保存。')
  await expect(dialog.getByRole('button', { name: /移除「/ })).toHaveCount(0)
  expect(mock.channels).toEqual(options)
  await field.click()
  await page.getByRole('option', { name: '东海信息' }).click()
  await field.press('Escape')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(links).not.toContainText('西岭科技')
  await edit.click()
  await dialog.getByRole('button', { name: '清除选择' }).click()
  await save.click()
  await expect(links).toContainText('暂未关联渠道')
  expect(writes).toEqual([['east', 'west'], ['east', 'west'], [], ['east'], []])
})

test('customer-heading', { tag: '@最小桌面宽度下客户名称始终是唯一主标题，清空简称不改变入口和联系人位置' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await mockModules(page)
  const fullName = '模块演示客户有限公司'
  const add = page.getByRole('button', { name: '新增联系人' })
  const setAlias = page.getByRole('button', { name: '设置简称' })
  const openCustomer = async (name: string) => {
    await page.goto('/customers')
    const link = page.getByRole('link', { name, exact: true })
    await expect(link).toHaveCSS('text-decoration-line', 'none')
    await link.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const title = page.getByRole('heading', { level: 1 })
    await expect(title).toHaveCount(1)
    await expect(title).toHaveAccessibleName(name)
    await expect(title).toBeVisible()
    await expect(page.getByText(fullName)).toHaveCount(1)
    await expect(page.getByRole('button', { name: '编辑基础信息' })).toBeInViewport()
    await expect(setAlias).toBeInViewport()
    await contactsTab(page).click()
    await expect(add).toBeInViewport({ ratio: 1 })
    await expect(title).toHaveAccessibleName(name)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  await openCustomer(fullName)
  await setAlias.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('客户简称').clear()
  await expect(dialog.getByLabel('客户名称')).toHaveCount(0)
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: fullName, exact: true })).toBeVisible()
  await expect(page.getByText('尚未设置简称')).toBeVisible()
  await expect(page.getByText('演示客户', { exact: true })).toHaveCount(0)
  await expect(add).toBeInViewport({ ratio: 1 })
  await openCustomer(fullName)
})

async function watchAliasExit(editor: Locator) {
  await editor.evaluate((dialog) => {
    const observer = new MutationObserver(() => {
      if (!dialog.isConnected) return observer.disconnect()
      if (/编辑基础信息|客户名称/.test(dialog.textContent ?? '') || !dialog.textContent?.includes('客户简称')) {
        document.body.dataset.wrongAliasExit = 'true'
      }
    })
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
  })
}

test('alias-save', { tag: '@简称保存和取消退场不切换为基础资料，放弃其他编辑及返回列表刷新失败不回滚已保存简称' }, async ({ page }) => {
  const mock = await mockModules(page)
  await page.goto('/customers')
  await goToCustomer(page, mock.customer.fullName)
  const alias = page.getByRole('button', { name: '设置简称', exact: true })
  const editor = page.getByRole('dialog')
  await alias.click()
  await editor.getByLabel('客户简称').fill('已保存简称')
  await watchAliasExit(editor)
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  expect(await page.locator('body').getAttribute('data-wrong-alias-exit')).toBeNull()
  await alias.click()
  await expect(editor.getByLabel('客户简称')).toHaveValue('已保存简称')
  await editor.getByLabel('客户简称').clear()
  await page.keyboard.press('Escape')
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(editor.getByLabel('客户简称')).toHaveValue('')
  await editor.getByLabel('客户简称').fill('已保存简称')
  await watchAliasExit(page.getByRole('dialog', { name: '设置简称' }))
  await editor.getByRole('button', { name: '取消' }).click()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  expect(await page.locator('body').getAttribute('data-wrong-alias-exit')).toBeNull()
  await page.getByRole('button', { name: '编辑基础信息' }).click()
  await editor.getByLabel('客户名称').fill('未保存全称')
  await editor.getByRole('button', { name: '取消' }).click()
  await expect(confirm).toContainText('不影响其他模块已保存的内容')
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByText('已保存简称', { exact: true })).toBeVisible()
  mock.listFailure = true
  await page.getByRole('link', { name: '返回客户列表' }).click()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  await expect(page.getByRole('listitem').getByText('已保存简称', { exact: true })).toBeVisible()
  await goToCustomer(page, mock.customer.fullName)
  await expect(page.getByRole('region', { name: '客户简称' })).toContainText('已保存简称')
  await page.getByRole('button', { name: '编辑基础信息' }).click()
  const base = page.getByRole('dialog', { name: '编辑基础信息' })
  await expect(base.getByLabel('客户简称')).toHaveCount(0)
  await expect(base.getByLabel('客户名称')).toHaveValue('模块演示客户有限公司')
})

test('alias-cache', { tag: '@大写 GUID 进入详情，简称保存后即使刷新失败也使用同一缓存' }, async ({ page }) => {
  const mock = await mockModules(page)
  await page.goto(`/customers?customer=${mock.id.toUpperCase()}`)
  await page.getByRole('button', { name: '设置简称' }).click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('客户简称').fill('大写路由新简称')
  mock.detailFailure = 503
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  await expect(page.getByText('大写路由新简称', { exact: true })).toBeVisible()
})

test('alias-resize', { tag: '@简称保存期间缩窄，隐藏时收到成功响应，恢复后只完成一次保存' }, async ({ page }) => {
  const mock = await mockModules(page)
  const held = Promise.withResolvers<void>()
  let writes = 0
  await page.route(`**/api/customers/${mock.id}/alias`, async (route) => {
    writes++
    await held.promise
    return route.fallback()
  })
  await page.goto(`/customers?customer=${mock.id}`)
  await page.getByRole('button', { name: '设置简称' }).click()
  const editor = page.getByRole('dialog', { name: '设置简称' })
  await editor.getByLabel('客户简称').fill('恢复后的简称')
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect.poll(() => writes).toBe(1)
  await page.setViewportSize({ width: desktopMinWidth - 1, height: 720 })
  await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  const saved = page.waitForResponse(`**/api/customers/${mock.id}/alias`)
  held.resolve()
  await (await saved).finished()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await expect(page.getByText('恢复后的简称', { exact: true })).toBeVisible()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  expect(writes).toBe(1)
})

test('contact-resize', { tag: '@联系人有修改时缩窄恢复后后退可继续编辑，确认放弃才返回列表' }, async ({ page }) => {
  const mock = await mockModules(page, 'Customer-A')
  await page.goto('/customers')
  const detail = page.waitForRequest(`**/api/customers/${mock.id}`)
  await goToCustomer(page, mock.customer.fullName)
  await detail
  await contactsTab(page).click()
  await page.getByRole('button', { name: '新增联系人' }).click()
  const contactsUrl = new URL(page.url())
  expect(contactsUrl.pathname).toBe('/customers')
  expect(Object.fromEntries(contactsUrl.searchParams)).toEqual({ customer: mock.id, tab: 'contacts' })
  const name = page.getByLabel('联系人姓名')
  await name.fill('保留联系人')
  await page.setViewportSize({ width: desktopMinWidth - 1, height: 720 })
  await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('保留联系人')
  expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false)
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await page.evaluate(() => window.history.back())
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(page).toHaveURL(contactsUrl.href)
  await expect(name).toHaveValue('保留联系人')
  await page.evaluate(() => window.history.back())
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(page).toHaveURL('/customers')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(mock.contactWrites).toBe(0)
})

test('contact-retry', { tag: '@详情轮询暂时失败不卸载联系人表单，保留多条电话和备注，恢复后可重试' }, async ({ page }) => {
  await page.clock.install()
  const mock = await mockModules(page)
  await page.goto(`/customers?customer=${mock.id}&tab=contacts`)
  await page.getByRole('button', { name: '新增联系人' }).click()
  const editor = page.getByRole('dialog', { name: '新增联系人' })
  await editor.getByLabel('联系人姓名').fill('未提交联系人')
  await editor.getByLabel('电话 1', { exact: true }).fill('13900139000')
  await editor.getByRole('button', { name: '添加电话' }).click()
  await editor.getByLabel('电话 2', { exact: true }).fill('020-88888888')
  await editor.getByLabel('备注').fill('这是多行\n备注')
  mock.detailFailure = 503
  await page.clock.fastForward(10_100)
  const failure = page.getByText('刷新失败，仍显示上次加载的数据。')
  await expect(failure).toBeVisible()
  await expect(editor.getByLabel('联系人姓名')).toHaveValue('未提交联系人')
  await expect(editor.getByLabel('电话 1', { exact: true })).toHaveValue('13900139000')
  await expect(editor.getByLabel('电话 2', { exact: true })).toHaveValue('020-88888888')
  await expect(editor.getByLabel('备注')).toHaveValue('这是多行\n备注')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '继续编辑', exact: true }).click()
  await expect(editor.getByLabel('备注')).toHaveValue('这是多行\n备注')
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor).toHaveCount(0)
  const row = page.getByRole('listitem').filter({ hasText: '未提交联系人' })
  await expect(row).toContainText('020-88888888')
  mock.detailFailure = 0
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(failure).toHaveCount(0)
  const edit = await editContact(page, '未提交联系人')
  await edit.getByRole('button', { name: '移除电话' }).first().click()
  await edit.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(2)
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(edit).toBeHidden()
  const record = page.getByRole('dialog', { name: '未提交联系人', exact: true })
  await record.getByRole('button', { name: '编辑联系人' }).click()
  await expect(edit.getByLabel('电话 1', { exact: true })).toHaveValue('13900139000')
  await expect(edit.getByLabel('电话 2', { exact: true })).toHaveValue('020-88888888')
  await page.keyboard.press('Escape')
  await expect(edit).toBeHidden()
  await expect(record.getByRole('button', { name: '编辑联系人' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(row.getByRole('button')).toBeFocused()
  expect(mock.contactWrites).toBe(1)
})

for (const status of [401, 403, 404]) {
  test(`detail-poll-${status}`, { tag: `@详情轮询返回 ${status} 时停止展示失效资料和编辑入口` }, async ({ page }) => {
    await page.clock.install()
    const mock = await mockModules(page)
    await page.goto(`/customers?customer=${mock.id}&tab=contacts`)
    await expect(page.getByRole('button', { name: '新增联系人' })).toBeVisible()
    mock.detailFailure = status
    await page.clock.fastForward(10_100)
    if (status === 401) await expect(page.getByRole('link', { name: '登录', exact: true })).toBeVisible()
    else await expect(page.getByText(status === 403 ? '你没有权限查看这些信息。' : '客户或联系人已被删除，请返回客户列表。')).toBeVisible()
    await expect(page.getByRole('heading', { name: mock.customer.fullName })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新增联系人' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '编辑基础信息' })).toHaveCount(0)

    mock.detailFailure = 503
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('客户信息加载失败，请重试。')).toBeVisible()
    await expect(page.getByRole('heading', { name: mock.customer.fullName })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新增联系人' })).toHaveCount(0)
    mock.detailFailure = 0
    await page.getByRole('button', { name: '重试', exact: true }).click()
    await expect(page.getByRole('heading', { name: mock.customer.fullName })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增联系人' })).toBeVisible()
  })
}

test('contact-paging', { tag: '@详情先预留联系人区域，联系人末页轮询越界时保留编辑冲突，关闭后连续纠页不显示假空态' }, async ({ page }) => {
  await page.clock.install()
  const { id } = await mockModules(page)
  const details = Promise.withResolvers<void>()
  await page.route(`**/api/customers/${id}`, async (route) => {
    await details.promise
    return route.fallback()
  })
  const pages: number[] = []
  let total = 61
  await page.route(`**/api/customers/${id}/contacts?*`, (route) => {
    const current = Number(new URL(route.request().url()).searchParams.get('page'))
    pages.push(current)
    if (current === 2) total = 1
    const start = (current - 1) * 30
    const items = Array.from({ length: Math.max(0, Math.min(30, total - start)) }, (_, i) => ({
      ...longContact(id, String(start + i), `联系人${start + i + 1}`), phones: ['13900139000'], notes: null,
    }))
    return route.fulfill({ json: { page: current, total, items } })
  })
  await page.goto(`/customers?customer=${id}&tab=contacts`)
  const contacts = page.getByRole('region', { name: '联系人', exact: true })
  await expect(contacts).toHaveAttribute('aria-busy', 'true')
  await expect(contacts.getByText('暂无联系人')).toHaveCount(0)
  expect(pages).toEqual([])
  details.resolve()
  await contacts.getByRole('button', { name: '3', exact: true }).click()
  await expect(contacts.getByText('联系人61', { exact: true })).toBeVisible()
  await contacts.evaluate((section) => {
    new MutationObserver(() => {
      if (section.textContent?.includes('暂无联系人')) section.dataset.falseEmpty = 'true'
    }).observe(section, { subtree: true, childList: true, characterData: true })
  })
  const editor = await editContact(page, '联系人61')
  await editor.getByLabel('联系人姓名').fill('未保存修改')
  total = 31
  await page.clock.fastForward(10_100)
  await expect(page.getByText('联系人61', { exact: true })).toHaveCount(0)
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('这条记录已发生变化')
  await expect(editor.getByLabel('联系人姓名')).toHaveValue('未保存修改')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(contacts.getByText('共 1 位联系人')).toBeVisible()
  expect(pages.slice(-3)).toEqual([3, 2, 1])
  expect(await contacts.getAttribute('data-false-empty')).toBeNull()
})

test('contact-access', { tag: '@联系人失权立即撤下表单和记录，后续暂时错误不恢复旧数据' }, async ({ page }) => {
  await page.clock.install()
  const mock = await mockModules(page)
  mock.contacts.push(longContact(mock.id, 'one', '待复核联系人'))
  await page.goto(`/customers?customer=${mock.id}&tab=contacts`)
  const editor = await editContact(page, '待复核联系人')
  await editor.getByLabel('联系人姓名').fill('未提交姓名')
  let status = 403
  await page.route(`**/api/customers/${mock.id}/contacts?*`, (route) =>
    status ? route.fulfill({ status, json: {} }) : route.fallback())
  await page.clock.fastForward(10_100)
  await expect(page.getByText('你没有权限查看这些信息。')).toBeVisible()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  await expect(page.getByText('待复核联系人', { exact: true })).toHaveCount(0)
  status = 503
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('客户信息加载失败，请重试。')).toBeVisible()
  await expect(page.getByRole('button', { name: '新增联系人' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑基础信息' })).toBeVisible()
  status = 0
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText('待复核联系人', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('contact-email', { tag: '@联系人选填资料可新增和清空，邮箱重复时聚焦并跟随移除操作更新序号' }, async ({ page }) => {
  const mock = await mockModules(page)
  await page.goto(`/customers?customer=${mock.id}&tab=contacts`)
  await page.getByRole('button', { name: '新增联系人' }).click()
  const dialog = page.getByRole('dialog', { name: /^(新增|编辑)联系人$/ })
  const email = (n: number) => dialog.getByLabel(`邮箱 ${n}`, { exact: true })
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  const add = dialog.getByRole('button', { name: '添加邮箱' })
  const remove = dialog.getByRole('button', { name: '移除邮箱' })
  await dialog.getByLabel('联系人姓名').fill('陈佳')
  await dialog.getByLabel('性别').click()
  await page.getByRole('option', { name: '女', exact: true }).click()
  await dialog.getByLabel('是否在职').click()
  await page.getByRole('option', { name: '否', exact: true }).click()
  await dialog.getByLabel('对我司态度').fill('  认可方案  ')
  await email(1).fill('错误地址')
  await add.click()
  await email(2).fill('Chen@example.com')
  await add.click()
  await expect(email(3)).toBeFocused()
  await email(3).fill('chen@EXAMPLE.com')
  await save.click()
  await expect(email(1)).toBeFocused()
  await expect(email(3)).toHaveAccessibleDescription('与邮箱 2 重复。')
  await remove.first().click()
  await expect(email(2)).toHaveAccessibleDescription('与邮箱 1 重复。')
  expect(mock.contactWrites).toBe(0)
  await email(2).fill('chen+work@example.com')
  await save.click()
  await expect(dialog).toHaveCount(0)
  expect(mock.contacts[0]).toMatchObject({
    gender: 'female', isEmployed: false, phones: [], emails: ['Chen@example.com', 'chen+work@example.com'], attitude: '认可方案',
  })
  await page.reload()
  await expect(page.getByRole('button', { name: '陈佳', exact: true })).toHaveAccessibleDescription('Chen@example.com')
  await editContact(page, '陈佳')
  const phone = dialog.getByLabel('电话 1', { exact: true })
  await expect(phone).toHaveValue('')
  await phone.fill('13900139000')
  await dialog.getByRole('button', { name: '移除电话' }).click()
  await expect(phone).toHaveValue('')
  await expect(dialog.getByRole('combobox', { name: '是否在职' })).toHaveValue('否')
  await expect(dialog.getByRole('combobox', { name: '性别' })).toHaveValue('女')
  await expect(email(2)).toHaveValue('chen+work@example.com')
  await expect(dialog.getByLabel('对我司态度')).toHaveValue('认可方案')
  await dialog.getByRole('button', { name: '清除选择：性别' }).click()
  await dialog.getByRole('button', { name: '清除选择：是否在职' }).click()
  await dialog.getByLabel('对我司态度').clear()
  await remove.last().click()
  await remove.first().click()
  await expect(email(1)).toHaveValue('')
  await save.click()
  await expect(dialog).toHaveCount(0)
  expect(mock.contacts[0]).toMatchObject({ gender: null, isEmployed: null, phones: [], emails: [], attitude: '' })
  const record = page.getByRole('dialog', { name: '陈佳', exact: true })
  await expect(record.locator('dl > div').filter({ hasText: '电话' }).locator('dd')).toHaveText('—')
})

test('contact-phones', { tag: '@十个电话逐项标错，聚焦首错，增删行和修改原号码后更新重复提示' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  const mock = await mockModules(page)
  const contact = longContact(mock.id, 'one', '张三')
  mock.contacts.push(contact)
  await page.goto(`/customers?customer=${mock.id}&tab=contacts`)
  const dialog = await editContact(page, contact.name)
  const phone = (n: number) => dialog.getByLabel(`电话 ${n}`, { exact: true })
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  const add = dialog.getByRole('button', { name: '添加电话' })
  const remove = dialog.getByRole('button', { name: '移除电话' })
  await expect(add).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '添加邮箱' })).toBeDisabled()
  await phone(2).fill('abc')
  await phone(9).fill(` ${contact.phones[2]} `)
  await save.click()
  await expect(phone(2)).toBeFocused()
  await expect(phone(2)).toHaveAccessibleDescription(invalidPhone)
  await expect(dialog.getByText(invalidPhone)).toBeInViewport({ ratio: 1 })
  await expect(phone(9)).toHaveAccessibleDescription('与电话 3 重复。')
  await expect(dialog.locator('input[aria-invalid="true"]')).toHaveCount(2)
  await remove.first().click()
  await expect(phone(1)).toHaveAccessibleDescription(invalidPhone)
  await expect(phone(8)).toHaveAccessibleDescription('与电话 2 重复。')
  await phone(1).fill(contact.phones[1])
  await save.click()
  await expect(phone(8)).toBeFocused()
  await expect(dialog.getByText('与电话 2 重复。')).toBeInViewport({ ratio: 1 })
  await phone(2).fill('020-88888888')
  await expect(phone(8)).not.toHaveAttribute('aria-invalid', 'true')
  await phone(2).fill(contact.phones[2])
  await expect(phone(8)).toHaveAccessibleDescription('与电话 2 重复。')
  await remove.nth(1).click()
  await expect(dialog.locator('input[aria-invalid="true"]')).toHaveCount(0)
  await add.click()
  await save.click()
  await expect(phone(9)).toBeFocused()
  await expect(phone(9)).toHaveAccessibleDescription(invalidPhone)
  expect(mock.contactWrites).toBe(0)
  await phone(9).fill('020-88888888')
  await save.click()
  await expect(dialog).toHaveCount(0)
  expect(mock.contactWrites).toBe(1)
  expect(mock.contacts[0].phones[6]).toBe(contact.phones[2])
})

async function expectFirstLine(name: Locator, peers: Locator[], wrapped = false) {
  await peers[0].evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const first = await name.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    const style = getComputedStyle(node)
    const lineHeight = parseFloat(style.lineHeight)
    return {
      center: rect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop) + lineHeight / 2,
      right: rect.right,
      lines: rect.height / lineHeight,
      overflow: Math.max(node.scrollWidth - node.clientWidth, node.scrollHeight - node.clientHeight),
    }
  })
  if (wrapped) expect(first.lines).toBeGreaterThan(1.5)
  expect(first.overflow).toBeLessThanOrEqual(1)
  let right = first.right
  for (const peer of peers) {
    await expect(peer).toBeInViewport({ ratio: 1 })
    const box = (await peer.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(right)
    expect(Math.abs(box.y + box.height / 2 - first.center), peer.toString()).toBeLessThanOrEqual(0.5)
    right = box.x + box.width
  }
}

async function expectRecordRow(row: Locator, name: string, wrapped = false, role: 'button' | 'link' = 'button') {
  const trigger = row.getByRole(role)
  await expect(trigger).toHaveCount(1)
  if (role === 'button') await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
  else await expect(trigger).not.toHaveAttribute('aria-haspopup')
  await expect(row.getByRole(role === 'button' ? 'link' : 'button')).toHaveCount(0)
  await expect(trigger.locator(':scope > svg')).toHaveCount(0)
  const title = trigger.locator('[data-record-title]')
  await expect(title).toHaveText(name)
  if (wrapped) {
    const lines = await title.evaluate((node) => node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight))
    expect(lines).toBeGreaterThan(1.5)
  }
  const layout = await trigger.evaluate((node) => ({
    uncovered: node.parentElement!.clientWidth - node.getBoundingClientRect().width,
    overflow: node.scrollWidth - node.clientWidth,
  }))
  expect(Math.abs(layout.uncovered)).toBeLessThanOrEqual(1)
  expect(layout.overflow).toBeLessThanOrEqual(1)
}

test('customer-rows', { tag: '@客户整行可点，长全称与简称各自折行、不挤压状态及联系人数量' }, async ({ page }) => {
  const { customer } = await mockModules(page)
  customer.shortName = `客户简称${'W'.repeat(88)}`
  customer.fullName = `客户全称${'A'.repeat(100)}有限公司`
  customer.registrationStatus = 'revoked'
  await page.goto('/customers')
  const row = page.getByRole('listitem').filter({ hasText: customer.fullName })
  const link = row.getByRole('link', { name: customer.fullName, exact: true })
  const status = row.locator('.mantine-Badge-root')
  for (const width of [1440, desktopMinWidth]) {
    await page.setViewportSize({ width, height: 844 })
    await expectRecordRow(row, customer.fullName, true, 'link')
    const full = (await link.locator('[data-record-title]').boundingBox())!
    const badge = (await status.boundingBox())!
    const short = (await row.getByText(customer.shortName, { exact: true }).boundingBox())!
    const contacts = (await link.locator(':scope > :last-child').boundingBox())!
    expect(badge.x).toBeGreaterThanOrEqual(full.x + full.width)
    expect(short.x).toBeGreaterThanOrEqual(badge.x + badge.width)
    expect(short.x + short.width).toBeLessThanOrEqual(contacts.x)
  }
  await status.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(`/customers?customer=${customer.id}`)
  const alias = page.getByRole('region', { name: '客户简称' })
  const base = page.getByRole('region', { name: '基础信息' })
  const editBase = base.getByRole('button', { name: '编辑基础信息' })
  await expect(alias.getByText(customer.shortName, { exact: true })).toBeVisible()
  await expect(alias.getByRole('button', { name: '设置简称' })).toBeInViewport()
  expect(await alias.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expectFirstLine(base.getByText(customer.fullName, { exact: true }), [editBase], true)
  customer.shortName = null
  await page.reload()
  await expectFirstLine(base.getByRole('heading', { name: customer.fullName }), [editBase], true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test('contact-rows', { tag: '@联系人整行展示完整资料，键盘与鼠标各自打开正确记录，编辑和删除只在窗口内' }, async ({ page }) => {
  const mock = await mockModules(page)
  mock.contacts.push(longContact(mock.id, 'one', `张三${'W'.repeat(88)}`), longContact(mock.id, 'two', '李四'))
  await page.goto(`/customers?customer=${mock.id}&tab=contacts`)
  const rows = page.getByRole('list', { name: '联系人' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  for (const width of [1440, desktopMinWidth]) {
    await page.setViewportSize({ width, height: 844 })
    for (const [index, contact] of mock.contacts.entries()) {
      const row = rows.nth(index)
      await expectRecordRow(row, contact.name, index === 0)
      await expect(row.getByText(/^1390013900\d$/)).toHaveCount(10)
      await expect(row.getByText(/^project-\d@example.com$/)).toHaveCount(10)
      await expect(row.locator('.mantine-Badge-root')).toHaveText('不在职')
      await expect(row).toContainText('老师 · 女')
      await expect(row.getByText('认可服务质量', { exact: true })).toBeVisible()
      const notes = row.getByText('备注末行')
      await expect(notes).toHaveText(contact.notes!)
      expect(await notes.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  const second = rows.last().getByRole('button', { name: '李四' })
  await second.press('Space')
  const record = page.getByRole('dialog', { name: '李四', exact: true })
  await expect(record.getByText(/^1390013900\d$/)).toHaveCount(10)
  await expect(record.getByText(/^project-\d@example.com$/)).toHaveCount(10)
  await expect(record.getByText('备注末行')).toHaveText(mock.contacts[1].notes!)
  for (const value of ['老师', '女', '项目负责人', '否', '认可服务质量']) {
    await expect(record.getByText(value, { exact: true })).toBeVisible()
  }
  await record.getByRole('button', { name: '编辑联系人' }).click()
  const edit = page.getByRole('dialog', { name: '编辑联系人' })
  await expect(edit.getByLabel('联系人姓名')).toHaveValue('李四')
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(1)
  await edit.getByRole('button', { name: '取消' }).click()
  await expect(edit).toBeHidden()
  await expect(record.getByRole('button', { name: '编辑联系人' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(second).toBeFocused()
  await rows.first().getByText('备注末行').click()
  const first = page.getByRole('dialog', { name: mock.contacts[0].name, exact: true })
  await first.getByRole('button', { name: '删除联系人' }).click()
  const confirm = page.getByRole('dialog', { name: '删除联系人' })
  await expect(confirm).toContainText('张三')
  await confirm.getByRole('button', { name: '取消' }).click()
  await expect(confirm).toBeHidden()
  await first.getByRole('button', { name: '关闭窗口' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(rows).toHaveCount(2)
})

test('product-line-actions', { tag: '@产品线弹窗刷新与新增同为 40 高，长名称整行可点且操作位于记录窗口' }, async ({ page }) => {
  const item = { id: 'line', name: `产品线${'W'.repeat(64)}`, description: '长描述'.repeat(100) }
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'catalog-test' } }))
  await page.route('**/api/service-tickets**', (route) => route.fulfill({
    json: route.request().url().includes('/options/') ? [] : {
      items: [], total: 0, page: 1, pageSize: 30, businessToday: '2026-12-03', requestToken: 'test',
    },
  }))
  await page.route('**/api/product-lines/options**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/product-lines?*', (route) => route.fulfill({
    json: { items: [item], total: 1, page: 1, requestToken: 'test' },
  }))
  await page.goto('/reports?section=service-tickets')
  await page.getByRole('button', { name: '产品线管理' }).click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  const refresh = catalog.getByRole('button', { name: '刷新', exact: true })
  const add = catalog.getByRole('button', { name: '新增产品线' })
  const row = catalog.getByRole('listitem').filter({ hasText: item.name })
  await expect(add).toBeEnabled()
  for (const width of [1440, desktopMinWidth]) {
    await page.setViewportSize({ width, height: 844 })
    await add.scrollIntoViewIfNeeded()
    const left = (await refresh.boundingBox())!
    const right = (await add.boundingBox())!
    expect(left.height).toBeCloseTo(40, 1)
    expect(right.height).toBeCloseTo(40, 1)
    expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(0.5)
    const viewport = catalog.locator('[data-scrollarea-viewport]').filter({ has: page.getByText(item.name, { exact: true }) })
    expect(await viewport.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await expectRecordRow(row, item.name, true)
  }
  await row.getByRole('button').click()
  const record = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '编辑产品线' }) })
  await expect(record).toContainText(item.name)
  await expect(record.getByRole('button', { name: '删除产品线' })).toBeVisible()
})

test('contact-scroll', { tag: '@矮桌面窗口中长联系人弹窗的表单和按钮均可达' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await mockModules(page)
  await page.goto('/customers')
  await goToCustomer(page, '模块演示客户有限公司')
  await contactsTab(page).click()
  await page.getByRole('button', { name: '新增联系人' }).click()
  const dialog = page.getByRole('dialog')
  const addPhone = dialog.getByRole('button', { name: '添加电话', exact: true })
  for (let i = 0; i < 7; i++) await addPhone.click()
  const lastPhone = dialog.getByLabel('电话 8', { exact: true })
  await lastPhone.fill('13900139000')
  await expect(lastPhone).toHaveValue('13900139000')
  await expect(lastPhone).toHaveCSS('height', '36px')
  await expect(lastPhone).toHaveCSS('border-radius', '8px')
  const remarks = dialog.getByRole('textbox', { name: '备注' })
  expect((await remarks.boundingBox())!.height).toBeGreaterThan(36)
  await expect(remarks).toHaveCSS('border-radius', '8px')
  await dialog.getByRole('textbox', { name: /联系人姓名/ }).fill('多电话联系人')
  for (let number = 1; number < 8; number++) {
    await dialog.getByLabel(`电话 ${number}`, { exact: true }).fill(`1390013900${number}`)
  }
  await lastPhone.fill('abc')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog.getByText(invalidPhone)).toBeVisible()
  await expect(lastPhone).toBeFocused()
  await page.keyboard.press('Tab')
  const remove = dialog.getByRole('button', { name: '移除电话' }).last()
  await expect(remove).toBeFocused()
  const inputRect = (await lastPhone.boundingBox())!
  const removeRect = (await remove.boundingBox())!
  expect(Math.abs(inputRect.y + inputRect.height / 2 - removeRect.y - removeRect.height / 2)).toBeLessThan(1)
  await page.keyboard.press('Enter')
  await expect(lastPhone).toHaveCount(0)
  expect(await dialog.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)
  await expect(dialog.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await confirm.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
