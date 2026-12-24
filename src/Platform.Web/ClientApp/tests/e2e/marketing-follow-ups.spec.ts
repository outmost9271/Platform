import { expect, test, type Locator, type Page } from '@playwright/test'
import { expectCenteredRow, loginAdmin } from './helpers'

const targets = '**/api/marketing-plans/follow-up-targets?**'
const projects = /\/api\/sales-projects\?/
const row = (id: string, name: string) => ({ id, name, completed: false, lastDate: null, code: null, customerName: null })
const firstProject = { id: 'p1', code: 'XM1', name: '计划外项目', ownerId: 'owner', stage: 6, result: 'open' }
const secondProject = { ...firstProject, id: 'p2', code: 'XM2', name: '在办项目二', stage: 2 }
const customerContact = { id: 'c1', name: '张经理', position: '主管' }
const projectContact = { id: 'contact', name: '客户代表', position: null }
const channel = { id: 'partner', fullName: '合作渠道', contacts: [{ id: 'li', name: '李工', position: null }] }

async function mockData(page: Page, available: typeof firstProject[], { member = false, conflict = false } = {}) {
  await loginAdmin(page)
  if (member) await page.route('**/api/account/profile', (route) => route.fulfill({
    json: { userId: 'owner', role: 'User', permissions: ['projects.access'] },
  }))
  await page.route(targets, (route) => {
    const query = new URL(route.request().url()).searchParams
    expect(route.request().method()).toBe('GET')
    expect(query.get('type')).toBe('customer')
    expect(query.get('date')).toBe('2026-01-05')
    const search = query.get('search') ?? ''
    const planned = [row('client', '客户甲')].filter(({ name }) => name.includes(search))
    const items = [row('other', '客户乙')].filter(({ name }) => name.includes(search))
    return route.fulfill({ json: { requestToken: 'follow-up-test', planned, items, total: items.length, page: 1 } })
  })
  await page.route(projects, (route) => {
    const query = new URL(route.request().url()).searchParams
    expect(route.request().method()).toBe('GET')
    expect(query.get('customerId')).toBe('client')
    expect(query.get('result')).toBe('open')
    expect(query.get('page')).toBe('1')
    expect(query.get('mine') ?? 'false').toBe(String(member))
    const search = query.get('search') ?? ''
    const items = available.filter(({ name, code }) => name.includes(search) || code.includes(search))
    return route.fulfill({ json: { total: items.length, page: 1, items } })
  })
  let version = 4
  const posts: { path: string; body: object }[] = []
  await page.route('**/api/sales-projects/p1', (route) => route.fulfill({ json: {
    ...firstProject, customerId: 'client', version, contacts: [projectContact], channels: [channel], content: { followUps: [] },
  } }))
  await page.route('**/api/sales-projects/p1/follow-up-options', (route) => {
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: { version, contacts: [projectContact], channels: [channel] } })
  })
  await page.route('**/api/customers/client/follow-up-contacts', (route) => {
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: {
      customerId: 'client', contacts: [customerContact, projectContact],
      // Revoke channel access on the next read, even though the customer stays selected.
      channels: posts.length ? null : [
        { id: 'a', fullName: '渠道甲', contacts: [{ id: 'a1', name: '李工', position: null }, { id: 'a2', name: '徐工', position: null }] },
        { id: 'b', fullName: '渠道丙', contacts: [{ id: 'b1', name: '陈工', position: null }] },
      ],
    } })
  })
  await page.route(/\/api\/[^/]+\/[^/]+\/follow-ups(\?.*)?$/, (route) => {
    const request = route.request()
    expect(request.method()).toBe('POST') // The board no longer reads follow-up history.
    expect(request.headers()['x-csrf-token']).toBe('follow-up-test')
    const path = new URL(request.url()).pathname
    const body = request.postDataJSON()
    posts.push({ path, body })
    if (conflict && path === '/api/sales-projects/p1/follow-ups' && body.version === 4) {
      version++
      return route.fulfill({ status: 409, json: {} })
    }
    return route.fulfill({ status: 201, json: {} })
  })
  return posts
}

async function open(page: Page) {
  await page.clock.setFixedTime(new Date('2026-01-07T16:30:00Z'))
  await page.goto('/marketing?date=2026-01-05')
  await page.getByRole('button', { name: '新增跟进', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '新增跟进' })
  const customer = dialog.getByRole('combobox', { name: /^客户\s*\*?$/ })
  const date = dialog.getByRole('button', { name: /日期/ })
  const type = dialog.getByRole('radiogroup', { name: '跟进类型' })
  await expect(customer).toBeFocused()
  await expect(customer).toHaveAttribute('placeholder', '搜索客户全称或简称')
  await expect(date).toHaveText('2026 年 01 月 08 日')
  await expectCenteredRow(customer, date)
  await expectCenteredRow(type.getByText('商机来源'), type.getByText('关键人突破'), type.getByText('项目跟进'))
  await expect(type.getByRole('radio')).toHaveCount(3)
  await expect(type.getByRole('radio', { disabled: true })).toHaveCount(3)
  const search = page.waitForResponse((response) => response.url().includes('/follow-up-targets?') &&
    new URL(response.url()).searchParams.get('search') === '客户甲')
  await customer.fill('客户甲')
  await search
  const projectList = page.waitForResponse(projects)
  await page.getByRole('option', { name: /客户甲/ }).click()
  await projectList
  await expect(type.getByRole('radio', { name: '商机来源' })).toBeEnabled()
  await expect(type.getByRole('radio', { checked: false })).toHaveCount(3)
  return { dialog, customer, date, type, content: dialog.getByLabel('跟进内容'), plan: dialog.getByLabel('下一步计划'),
    submit: dialog.getByRole('button', { name: '保存并继续' }) }
}

async function chooseType(type: Locator, name: string) {
  const radio = type.getByRole('radio', { name })
  await expect(radio).toBeEnabled()
  await expect(radio).not.toBeChecked()
  await type.getByText(name, { exact: true }).click()
  await expect(radio).toBeChecked()
}

async function selectMany(field: Locator, ...names: string[]) {
  await field.click()
  for (const name of names) await field.page().getByRole('option', { name }).click()
  await field.press('Escape')
}

test('continue', { tag: '@看板按客户搜索未完结项目，换项目保护草稿，仅选渠道时冲突刷新保留输入，连续保存不代选' }, async ({ page }) => {
  const posts = await mockData(page, [firstProject, secondProject], { conflict: true })
  await page.setViewportSize({ width: 1366, height: 560 })
  const { dialog, customer, date, type, content, plan, submit } = await open(page)
  await chooseType(type, '项目跟进')
  const project = dialog.getByRole('combobox', { name: '关联项目' })
  await expect(project).toHaveValue('')
  const search = page.waitForResponse((response) => projects.test(response.url()) &&
    new URL(response.url()).searchParams.get('search') === '计划外')
  await project.fill('计划外')
  await search
  await expect(page.getByRole('option', { name: /计划外项目/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /在办项目二/ })).toHaveCount(0)
  await project.press('Escape')
  await expect(page.getByRole('option', { name: /计划外项目/ })).toHaveCount(0)
  await project.click()
  await expect(page.getByRole('option', { name: /在办项目二/ })).toBeVisible()
  await page.getByRole('option', { name: /计划外项目/ }).click()
  await expect(project).toHaveValue(/计划外项目/)
  await expect(dialog.getByText(/最近跟进记录|暂无跟进记录/)).toHaveCount(0)
  await date.click()
  await page.getByRole('button', { name: '2026-01-07', exact: true }).click()
  const linked = dialog.getByRole('combobox', { name: '渠道', exact: true })
  const people = dialog.getByRole('combobox', { name: /渠道联系人.*合作渠道/ })
  await selectMany(linked, channel.fullName)
  await selectMany(people, '李工')
  await content.fill('确认需求')
  await plan.fill('整理方案')
  await project.click()
  await page.getByRole('option', { name: /在办项目二/ }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(project).toHaveValue(/计划外项目/)
  await expect(content).toHaveValue('确认需求')
  await expect(submit).toBeInViewport()
  await submit.click()
  await expect(submit).toBeDisabled()
  const optionsReload = page.waitForRequest('**/api/sales-projects/p1/follow-up-options')
  await dialog.getByRole('button', { name: '刷新跟进记录' }).click()
  await optionsReload
  await expect(content).toHaveValue('确认需求')
  await expect(plan).toHaveValue('整理方案')
  await expect(dialog.getByRole('button', { name: '移除「李工」' })).toBeVisible()
  await expect(submit).toBeEnabled()
  expect(posts).toHaveLength(1)
  await submit.click()
  await expect(type.getByRole('radio', { checked: false })).toHaveCount(3)
  await expect(customer).toHaveValue('客户甲')
  await expect(date).toHaveText('2026 年 01 月 07 日')
  await expect(people).toHaveCount(0)
  await chooseType(type, '项目跟进')
  await expect(project).toHaveValue('')
  await project.click()
  await page.getByRole('option', { name: /计划外项目/ }).click()
  await expect(linked).toBeEnabled()
  await expect(content).toHaveValue('')
  await expect(plan).toHaveValue('')
  await expect(dialog.getByRole('button', { name: /移除「/ })).toHaveCount(0)
  await content.fill('不保存的草稿')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(dialog).toHaveCount(0)
  expect(posts).toEqual([4, 5].map((version) => ({ path: '/api/sales-projects/p1/follow-ups', body: {
    version, date: '2026-01-07', content: '确认需求', nextPlan: '整理方案',
    contactIds: [], channels: [{ channelId: 'partner', contactIds: ['li'] }],
  } })))
})

test('independent-targets', { tag: '@无在办项目时禁用项目跟进，商机来源按渠道选人，换客户保护草稿，失权后仅选客户联系人' }, async ({ page }) => {
  const posts = await mockData(page, [])
  const { dialog, customer, type, content, submit } = await open(page)
  await chooseType(type, '商机来源')
  const linked = dialog.getByRole('combobox', { name: /^关联渠道/ })
  const people = dialog.getByRole('combobox', { name: /^客户联系人/ })
  const first = dialog.getByRole('combobox', { name: /渠道甲的联系人/ })
  const second = dialog.getByRole('combobox', { name: /渠道丙的联系人/ })
  await selectMany(people, '张经理')
  await expect(type.getByRole('radio', { name: '项目跟进' })).toBeDisabled()
  await expect(dialog.getByText('该客户暂无可跟进的未完结项目。')).toBeVisible()
  await selectMany(linked, '渠道甲', '渠道丙')
  await first.click()
  await expect(page.getByRole('option', { name: '陈工' })).toHaveCount(0)
  await page.getByRole('option', { name: '李工' }).click()
  await first.press('Escape')
  await content.fill('拜访时间已确定')
  await submit.click()
  const missing = dialog.getByText('请为该渠道至少选择一位联系人。')
  await expect(missing).toBeVisible()
  expect(posts).toHaveLength(0)
  await selectMany(second, '陈工')
  await dialog.getByRole('button', { name: '移除「渠道甲」' }).click()
  await expect(first).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '移除「陈工」' })).toBeVisible()
  await selectMany(linked, '渠道甲')
  await expect(dialog.getByRole('button', { name: '移除「李工」' })).toHaveCount(0)
  await selectMany(first, '徐工')
  await dialog.getByRole('button', { name: '移除「徐工」' }).click()
  await submit.click()
  await expect(missing).toBeVisible()
  expect(posts).toHaveLength(0)
  await selectMany(first, '徐工', '李工')
  await customer.fill('客户乙')
  await page.getByRole('option', { name: /客户乙/ }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(customer).toHaveValue('客户甲')
  await expect(content).toHaveValue('拜访时间已确定')
  await submit.click()
  await expect(type.getByRole('radio', { checked: false })).toHaveCount(3)
  await expect(customer).toHaveValue('客户甲')
  await chooseType(type, '商机来源')
  await expect(people).toBeEnabled()
  await expect(linked).toHaveCount(0)
  await expect(first).toHaveCount(0)
  await expect(second).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /移除「/ })).toHaveCount(0)
  await selectMany(people, '张经理')
  await expect(content).toHaveValue('')
  await content.fill('补充需求')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const date = '2026-01-08'
  expect(posts).toEqual([
    { path: '/api/customers/client/follow-ups', body: { date, followUpType: 'opportunitySource', contactIds: ['c1'],
      channels: [{ channelId: 'b', contactIds: ['b1'] }, { channelId: 'a', contactIds: ['a2', 'a1'] }], content: '拜访时间已确定', nextPlan: null } },
    { path: '/api/customers/client/follow-ups', body: { date, followUpType: 'opportunitySource', contactIds: ['c1'],
      channels: [], content: '补充需求', nextPlan: null } },
  ])
})

test('single-project', { tag: '@成员选项目跟进后自动关联唯一在办项目，切换类型只保留日期正文计划，关键人突破写入客户' }, async ({ page }) => {
  const posts = await mockData(page, [firstProject], { member: true })
  const { dialog, customer, date, type, content, plan, submit } = await open(page)
  const options = page.waitForRequest('**/api/sales-projects/p1/follow-up-options')
  await chooseType(type, '项目跟进')
  await options
  await expect(dialog.getByRole('combobox', { name: '关联项目' })).toHaveValue(/计划外项目/)
  const people = dialog.getByRole('combobox', { name: /^客户联系人/ })
  await selectMany(people, '客户代表')
  await expect(dialog.getByRole('combobox', { name: /渠道/ })).toHaveCount(0)
  await date.click()
  await page.getByRole('button', { name: '2026-01-07', exact: true }).click()
  await content.fill('已联系负责人')
  await plan.fill('安排现场交流')
  await chooseType(type, '商机来源')
  await expect(people).toBeEnabled()
  await expect(dialog.getByRole('combobox', { name: /^关联渠道/ })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /移除「/ })).toHaveCount(0)
  await selectMany(people, '张经理')
  await chooseType(type, '关键人突破')
  const contacts = dialog.getByRole('combobox', { name: /^联系人/ })
  await expect(contacts).toBeEnabled()
  await expect(page.getByRole('button', { name: '继续编辑' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /移除「/ })).toHaveCount(0)
  await expect(date).toHaveText('2026 年 01 月 07 日')
  await expect(content).toHaveValue('已联系负责人')
  await expect(plan).toHaveValue('安排现场交流')
  await selectMany(contacts, '张经理')
  const result = dialog.getByRole('radiogroup', { name: /突破结果/ })
  await expect(result.getByRole('radio', { checked: false })).toHaveCount(2)
  await result.getByRole('radio', { name: '已达成' }).check()
  await submit.click()
  await expect(type.getByRole('radio', { checked: false })).toHaveCount(3)
  await expect(result).toHaveCount(0)
  await expect(customer).toHaveValue('客户甲')
  await expect(date).toHaveText('2026 年 01 月 07 日')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toHaveCount(0)
  expect(posts).toEqual([{ path: '/api/customers/client/follow-ups', body: {
    date: '2026-01-07', followUpType: 'keyContactBreakthrough', breakthroughAchieved: true, contactIds: ['c1'], content: '已联系负责人', nextPlan: '安排现场交流',
  } }])
})
