import { expect, test, type Page } from '@playwright/test'
import { getBusinessToday } from '../../src/shared/utils/businessDate'
import { loginAdmin } from './helpers'

const targets = '**/api/marketing-plans/follow-up-targets?**'
const row = (id: string, name: string, completed = false) => ({ id, name, completed, lastDate: null, code: null, customerName: null })
const list = (planned: ReturnType<typeof row>[], items: ReturnType<typeof row>[] = []) => ({
  requestToken: 'follow-up-test', planned, items, total: items.length, page: 1,
})

async function open(page: Page) {
  await page.goto('/marketing?date=2026-01-05')
  const trigger = page.getByRole('button', { name: '新增跟进', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: '新增跟进' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('continue', { tag: '@看板计划外跟进、历史摘要、仅选渠道时冲突刷新保留草稿，连续保存后清空选择并定位下一项目' }, async ({ page }) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  let version = 4
  let saved = false
  const writes: object[] = []
  await page.route(targets, (route) => {
    const query = new URL(route.request().url()).searchParams
    expect(query.get('date')).toBe('2026-01-05')
    const first = row('p1', '在办项目一', saved)
    const second = row('p2', '在办项目二')
    const other = row('p3', '计划外项目')
    return route.fulfill({ json: query.has('search') ? list([], [other]) : list(saved ? [second, first] : [first, second], [other]) })
  })
  const contact = { id: 'contact', name: '客户代表' }
  const channel = { id: 'partner', fullName: '合作渠道' }
  await page.route(/\/api\/sales-projects\/p[123]\/follow-up-options$/, (route) => {
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: {
      version, contacts: [{ ...contact, position: null }],
      channels: [{ ...channel, contacts: [{ id: 'li', name: '李工', position: null }] }],
    } })
  })
  await page.route(/\/api\/sales-projects\/p[123]$/, (route) => {
    const id = route.request().url().split('/').at(-1)
    const followUps = [1, 2, 3, 4].map((n) => ({
      id: String(n), date: `2026-01-0${n}`, content: `沟通内容 ${n}`, nextPlan: `回访安排 ${n}`, contacts: [contact], channels: [],
      userId: 'owner', userName: '跟进人', createdAt: n,
    }))
    return route.fulfill({ json: { id, version, stage: 2, contacts: [contact], channels: [channel], content: { followUps } } })
  })
  await page.route('**/api/sales-projects/p1/follow-ups', (route) => {
    expect(route.request().method()).toBe('POST')
    const body = route.request().postDataJSON()
    writes.push(body)
    if (body.version === 4) {
      version++
      return route.fulfill({ status: 409, json: {} })
    }
    saved = true
    return route.fulfill({ json: {} })
  })
  const dialog = await open(page)
  const search = dialog.getByPlaceholder('搜索项目名称、编号或客户')
  await search.fill('计划外')
  await expect(dialog.getByRole('button', { name: /计划外项目/ })).toBeVisible()
  await search.press('Escape')
  await dialog.getByRole('button', { name: /在办项目一/ }).click()
  const content = dialog.getByLabel('跟进内容')
  await expect(content).toBeFocused()
  await expect(dialog.getByText('沟通内容 4')).toBeVisible()
  await expect(dialog.getByText('沟通内容 3')).toHaveCount(0)
  await dialog.getByRole('button', { name: '展开最近 3 条' }).click()
  await expect(dialog.getByText('沟通内容 2')).toBeVisible()
  await expect(dialog.getByText('回访安排 2')).toBeVisible()
  await expect(dialog.getByText('沟通内容 1')).toHaveCount(0)
  const linked = dialog.getByRole('combobox', { name: '渠道', exact: true })
  const people = dialog.getByRole('combobox', { name: /渠道联系人.*合作渠道/ })
  await linked.click()
  await page.getByRole('option', { name: channel.fullName }).click()
  await linked.press('Escape')
  await people.click()
  await page.getByRole('option', { name: '李工' }).click()
  await people.press('Escape')
  await content.fill('确认需求')
  await dialog.getByLabel('下一步计划').fill('整理方案')
  await dialog.getByRole('button', { name: /在办项目二/ }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(content).toHaveValue('确认需求')
  const submit = dialog.getByRole('button', { name: '保存并继续' })
  await expect(submit).toBeInViewport()
  await submit.click()
  await expect(submit).toBeDisabled()
  const optionsReload = page.waitForRequest('**/api/sales-projects/p1/follow-up-options')
  await dialog.getByRole('button', { name: '刷新跟进记录' }).click()
  await optionsReload
  await expect(content).toHaveValue('确认需求')
  await expect(dialog.getByRole('button', { name: '移除「李工」' })).toBeVisible()
  expect(writes).toHaveLength(1)
  await submit.click()
  await expect(dialog.getByRole('button', { name: /在办项目二/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(content).toBeFocused()
  await expect(content).toHaveValue('')
  await expect(dialog.getByLabel('下一步计划')).toHaveValue('')
  await expect(linked).toBeEnabled()
  await expect(people).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /移除「/ })).toHaveCount(0)
  expect(writes).toEqual([4, 5].map((v) => ({
    version: v, date: getBusinessToday(), content: '确认需求', nextPlan: '整理方案',
    contactIds: [], channels: [{ channelId: 'partner', contactIds: ['li'] }],
  })))
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toHaveCount(0)
})

test('independent-targets', { tag: '@看板商机来源按渠道多选联系人，移除再选不串用，失权后仅选客户联系人' }, async ({ page }) => {
  await loginAdmin(page)
  await page.route(targets, (route) => {
    const kind = new URL(route.request().url()).searchParams.get('type')
    expect(['project', 'customer']).toContain(kind)
    return route.fulfill({ json: kind === 'customer' ? list([row('client', '客户甲')]) : list([]) })
  })
  const posts: { path: string; body: object }[] = []
  await page.route('**/api/customers/client/follow-up-contacts', (route) => route.fulfill({ json: {
    customerId: 'client', contacts: [{ id: 'c1', name: '张经理', position: '主管' }],
    channels: posts.length ? null : [
      { id: 'a', fullName: '渠道甲', contacts: [{ id: 'a1', name: '李工', position: null }, { id: 'a2', name: '徐工', position: null }] },
      { id: 'b', fullName: '渠道丙', contacts: [{ id: 'b1', name: '陈工', position: null }] },
    ],
  } }))
  await page.route(/\/api\/[^/]+\/[^/]+\/follow-ups(\?.*)?$/, (route) => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: { items: [], total: 0, page: 1 } })
    posts.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() })
    return route.fulfill({ status: 201, json: {} })
  })
  const dialog = await open(page)
  const type = dialog.getByRole('radiogroup', { name: '跟进对象' })
  await expect(type.getByRole('radio')).toHaveCount(2)
  await expect(type.getByText('渠道跟进')).toHaveCount(0)
  await type.getByText('客户跟进').click()
  async function chooseSource() {
    await dialog.getByRole('button', { name: /客户甲/ }).click()
    await dialog.getByRole('combobox', { name: '跟进类型' }).click()
    await page.getByRole('option', { name: '商机来源' }).click()
  }
  await chooseSource()
  const linked = dialog.getByRole('combobox', { name: /^关联渠道/ })
  const people = dialog.getByRole('combobox', { name: /^客户联系人/ })
  const first = dialog.getByRole('combobox', { name: /渠道甲的联系人/ })
  const second = dialog.getByRole('combobox', { name: /渠道丙的联系人/ })
  async function pickCustomerContact() {
    await people.click()
    await page.getByRole('option', { name: /张经理/ }).click()
    await people.press('Escape')
  }
  await pickCustomerContact()
  await linked.click()
  await page.getByRole('option', { name: '渠道甲' }).click()
  await page.getByRole('option', { name: '渠道丙' }).click()
  await linked.press('Escape')
  await first.click()
  await expect(page.getByRole('option', { name: '陈工' })).toHaveCount(0)
  await page.getByRole('option', { name: '李工' }).click()
  await first.press('Escape')
  await dialog.getByLabel('跟进内容').fill('拜访时间已确定')
  await dialog.getByRole('button', { name: '保存并继续' }).click()
  const missing = dialog.getByText('请为该渠道至少选择一位联系人。')
  await expect(missing).toBeVisible()
  expect(posts).toHaveLength(0)
  await second.click()
  await page.getByRole('option', { name: '陈工' }).click()
  await second.press('Escape')
  await dialog.getByRole('button', { name: '移除「渠道甲」' }).click()
  await expect(first).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '移除「陈工」' })).toBeVisible()
  await linked.click()
  await page.getByRole('option', { name: '渠道甲' }).click()
  await linked.press('Escape')
  await expect(dialog.getByRole('button', { name: '移除「李工」' })).toHaveCount(0)
  await first.click()
  await page.getByRole('option', { name: '徐工' }).click()
  await first.press('Escape')
  await dialog.getByRole('button', { name: '移除「徐工」' }).click()
  await dialog.getByRole('button', { name: '保存并继续' }).click()
  await expect(missing).toBeVisible()
  expect(posts).toHaveLength(0)
  await first.click()
  await page.getByRole('option', { name: '徐工' }).click()
  await page.getByRole('option', { name: '李工' }).click()
  await first.press('Escape')
  await type.getByText('项目跟进').click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(dialog.getByLabel('跟进内容')).toHaveValue('拜访时间已确定')
  await dialog.getByRole('button', { name: '保存并继续' }).click()
  await expect(dialog.getByText('请选择左侧的跟进对象')).toBeVisible()
  // The next customer read no longer grants access to channels. Do not reuse previous choices.
  await chooseSource()
  await expect(linked).toBeDisabled()
  await expect(first).toHaveCount(0)
  await expect(second).toHaveCount(0)
  await pickCustomerContact()
  await expect(dialog.getByLabel('跟进内容')).toHaveValue('')
  await dialog.getByLabel('跟进内容').fill('补充需求')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const date = getBusinessToday()
  expect(posts).toEqual([
    { path: '/api/customers/client/follow-ups', body: { date, followUpType: 'opportunitySource', contactIds: ['c1'],
      channels: [{ channelId: 'b', contactIds: ['b1'] }, { channelId: 'a', contactIds: ['a2', 'a1'] }], content: '拜访时间已确定', nextPlan: null } },
    { path: '/api/customers/client/follow-ups', body: { date, followUpType: 'opportunitySource', contactIds: ['c1'],
      channels: [], content: '补充需求', nextPlan: null } },
  ])
})
