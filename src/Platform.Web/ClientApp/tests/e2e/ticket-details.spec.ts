import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import type { FollowUp, TicketDetailsData } from '../../src/components/serviceTickets/serviceTicketsApi'
import { loginAdmin } from './helpers'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const openRecord = async (page: Page) => {
  await button(page, '新增工作记录').click()
  await expect(page.getByRole('dialog', { name: '新增工作记录' })).toBeVisible()
}
const refresh = async (page: Page) => {
  await button(page, '工单操作').click()
  await page.getByRole('menuitem', { name: '刷新', exact: true }).click()
}

async function ticketFixture(page: Page) {
  await loginAdmin(page)
  const id = randomUUID()
  const api = `/api/service-tickets/${id}`
  const day = '2026-04-10'
  const item: FollowUp = {
    id: randomUUID(), authorName: '协作者', createdAt: `${day}T08:00:00Z`, modifiedAt: null, modifiedByName: null,
    followUpDate: day, content: '第一条跟进', timeSlots: ['morning'], handlingMethod: 'remote', travelHours: null,
  }
  const detail: TicketDetailsData = {
    ticket: {
      id, number: '42', displayNumber: 'ST-000042', version: '2', type: 'fault', startDate: '2026-01-01',
      customerId: randomUUID(), customerName: '示例企业', customerFullName: '示例企业有限公司', contact: null,
      faultHandling: { productLineId: randomUUID(), productLineName: '终端', problemLevel: 'p1_data_loss' },
      creatorName: '协作者', createdAt: item.createdAt, modifiedAt: item.createdAt, modifiedByName: null,
      completedAt: null, completionDetails: null,
    },
    requestToken: 'fixture', etag: 'v2', businessToday: day, followUpCount: 31, earliestFollowUpDate: '2026-03-01',
    todayFollowUpId: null, completedByName: null,
  }
  const reads = { detail: 0, dates: 0, list: 0 }
  await page.route((url) => url.pathname === api, (route) => {
    reads.detail++
    return route.fulfill({ json: detail })
  })
  await page.route((url) => url.pathname === `${api}/follow-ups/dates`, (route) => {
    reads.dates++
    const items = detail.todayFollowUpId ? [{ date: day, followUpId: detail.todayFollowUpId }] : []
    return route.fulfill({ json: { items, businessToday: day, ticketVersion: detail.ticket.version } })
  })
  await page.route((url) => url.pathname === `${api}/follow-ups`, (route) => {
    reads.list++
    const requested = Number(new URL(route.request().url()).searchParams.get('page'))
    const number = Math.min(requested, Math.max(1, Math.ceil(detail.followUpCount / 30)))
    const row = number === 1 ? item : { ...item, id: randomUUID(), followUpDate: '2026-03-01', content: '末页跟进' }
    return route.fulfill({ json: { items: [row], page: number, total: detail.followUpCount, pageSize: 30, ticketVersion: detail.ticket.version } })
  })
  const location = `${api}/follow-ups/${item.id}`
  await page.route((url) => url.pathname === location, (route) => route.fulfill({ json: { item, page: 1, ticketVersion: detail.ticket.version, businessToday: day } }))
  return { api, detail, item, location, reads, path: `/reports/service-tickets/${id}` }
}

for (const [status, message] of [[401, '会话已失效。可先复制输入，再重新登录。'], [403, '当前账号访问受限。'], [404, '该工单不存在或已被删除。']] as const) {
  test(`refresh-${status}`, { tag: `@同键临时失败保留工单，${status} 撤下缓存、跟进及写入口` }, async ({ page }) => {
    const { api, path } = await ticketFixture(page)
    await page.goto(path)
    const content = page.getByLabel('跟进内容', { exact: true })
    await expect(button(page, '新增工作记录')).toBeEnabled()
    const failDuringInput = async (code: number) => {
      const held = Promise.withResolvers<void>()
      await page.route((url) => url.pathname === api, async (route) => {
        await held.promise
        await route.fulfill({ status: code, json: {} })
      }, { times: 1 })
      try {
        await refresh(page)
        await openRecord(page)
        if (code === 503) await content.fill('临时输入')
        else await button(page, '恢复输入').click()
        await expect(content).toHaveValue('临时输入')
      } finally { held.resolve() }
    }
    await failDuringInput(503)
    await expect(page.getByText('工单信息加载失败，请重试。').first()).toBeVisible()
    await expect(content).toHaveValue('临时输入')
    await button(page, '取消').click()
    await button(page, '保留输入并关闭').click()
    await failDuringInput(status)
    await expect(page.getByText(message, { exact: false })).toBeVisible()
    await expect(page.locator('#ticket-title, [id^="follow-up-"]')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(button(page, '新增工作记录')).toHaveCount(0)
    await expect(button(page, '工单操作')).toHaveCount(0)
    await expect(page.getByText('工单信息加载失败，请重试。')).toHaveCount(0)
    if (status === 401) {
      await expect(page.getByText('临时输入', { exact: true })).toHaveCount(0)
      await button(page, '显示待复制文字').click()
      await expect(page.getByText('临时输入', { exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: '重新登录' })).toBeVisible()
    }
  })
}

test('short-window', { tag: '@矮窗口定位长跟进从日期开始，吸顶入口打开新增弹窗，校验失败保留输入' }, async ({ page }) => {
  const { path, item, detail } = await ticketFixture(page)
  item.content = '现场检查记录\n' + '排查'.repeat(1900)
  detail.ticket.contact = { id: randomUUID(), name: '示例联系人', salutation: '顾工', phones: ['000-00000001', '000-00000002'] }
  await page.setViewportSize({ width: 1366, height: 560 })
  await page.goto(`${path}?followUpId=${item.id}`)
  const row = page.locator(`#follow-up-${item.id}`)
  await expect(row).toBeFocused()
  const date = row.getByRole('heading', { name: item.followUpDate })
  await expect(date).toBeInViewport({ ratio: 1 })
  const records = page.getByRole('heading', { name: '跟进记录 (31)' })
  const title = (await records.boundingBox())!
  expect((await date.boundingBox())!.y).toBeGreaterThan(title.y + title.height)
  await page.evaluate(() => window.scrollBy(0, 700))
  await expect(records).toBeInViewport({ ratio: 1 })
  await expect(button(page, '新增工作记录')).toBeInViewport({ ratio: 1 })
  await openRecord(page)
  await expect(button(page, '保存跟进')).toBeInViewport({ ratio: 1 })
  await page.getByLabel('跟进内容', { exact: true }).fill('对照上一条记录')
  await button(page, '保存跟进').click()
  await expect(page.getByRole('checkbox', { name: '上午' })).toBeFocused()
  await expect(page.getByLabel('跟进内容', { exact: true })).toHaveValue('对照上一条记录')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test('batched-refresh', { tag: '@分批到达的同版刷新不补查、不抢回焦点；确有差异时补查一次' }, async ({ page }) => {
  const { api, path, detail, item, reads } = await ticketFixture(page)
  await page.goto(`${path}?followUpId=${item.id}`)
  const row = page.locator(`#follow-up-${item.id}`)
  await expect(row).toBeFocused()
  await expect(button(page, '新增工作记录')).toBeEnabled()
  const before = { ...reads }
  const held = Promise.withResolvers<void>()
  await page.route((url) => url.pathname === `${api}/follow-ups/dates`, async (route) => {
    await held.promise
    await route.fallback()
  }, { times: 1 })
  detail.ticket.version = '3'
  item.content = '刷新后的跟进'
  await refresh(page)
  try {
    await expect(row).toContainText(item.content)
    await openRecord(page)
    await expect(button(page, '保存跟进')).toBeDisabled()
    const input = page.getByLabel('跟进内容', { exact: true })
    await input.focus()
    expect(reads.detail).toBe(before.detail + 1)
    expect(reads.list).toBe(before.list + 1)
    held.resolve()
    await expect(button(page, '保存跟进')).toBeEnabled()
    await expect(input).toBeFocused()
    expect(reads.dates).toBe(before.dates + 1)
  } finally { held.resolve() }
  await button(page, '取消').click()
  await page.route((url) => url.pathname === `${api}/follow-ups/dates`, (route) => route.fulfill({ json: {
    items: [], businessToday: detail.businessToday, ticketVersion: '2',
  } }), { times: 1 })
  item.content = '重新对账后的跟进'
  await refresh(page)
  await expect.poll(() => reads.detail).toBe(before.detail + 3)
  await expect(row).toContainText(item.content)
  await expect(row).not.toBeFocused()
  await openRecord(page)
  await expect(button(page, '保存跟进')).toBeEnabled()
})

test('late-today-lookup', { tag: '@再次定位今天记录时翻页，迟到结果不能切回首页' }, async ({ page }) => {
  const { path, item, location, detail } = await ticketFixture(page)
  detail.todayFollowUpId = item.id
  await page.goto(`${path}?followUpId=${item.id}`)
  await expect(page.locator(`#follow-up-${item.id}`)).toBeFocused()
  const held = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  const finished = Promise.withResolvers<void>()
  await page.route((url) => url.pathname === location, async (route) => {
    started.resolve()
    await held.promise
    await route.fulfill({ json: { item, page: 1, ticketVersion: '2', businessToday: detail.businessToday } })
    finished.resolve()
  })
  await page.getByRole('combobox', { name: '按日期定位' }).click()
  await page.getByRole('option', { name: item.followUpDate, exact: true }).click()
  await started.promise
  try {
    await button(page, '2').click()
    await expect(page.getByText('末页跟进')).toBeVisible()
  } finally { held.resolve() }
  await finished.promise
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page).toHaveURL(path)
  await expect(page.getByText('末页跟进')).toBeVisible()
})

test('page-cache', { tag: '@末页收回后按实际页刷新，旧版分页缓存不阻止再次进入末页' }, async ({ page }) => {
  const { api, path, detail, item } = await ticketFixture(page)
  await page.goto(path)
  await button(page, '2').click()
  await expect(page.getByText('末页跟进')).toBeVisible()
  detail.ticket.version = '3'
  detail.followUpCount = 30
  await refresh(page)
  await expect(page.getByText(item.content, { exact: true })).toBeVisible()
  await expect(button(page, '2')).toHaveCount(0)

  detail.ticket.version = '4'
  detail.followUpCount = 31
  const nextRead = page.waitForRequest((request) => new URL(request.url()).pathname === `${api}/follow-ups`)
  await refresh(page)
  expect(new URL((await nextRead).url()).searchParams.get('page')).toBe('1')
  await button(page, '2').click()
  await expect(page.getByText('末页跟进')).toBeVisible()
})

test('delete-focus', { tag: '@删除后慢刷新不重建新增表单、不抢走已转移的焦点' }, async ({ page }) => {
  const { api, path, item, location, detail } = await ticketFixture(page)
  await page.goto(`${path}?followUpId=${item.id}`)
  await expect(page.locator(`#follow-up-${item.id}`)).toBeFocused()
  const held = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  await page.route((url) => url.pathname === location, (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    detail.ticket.version = '3'
    detail.followUpCount = 30
    return route.fulfill({ json: {
      operationId: route.request().headers()['idempotency-key'], operationType: 'follow_up.delete', outcome: 'applied',
      ticketId: detail.ticket.id, followUpId: item.id, resultingVersion: '3', replayed: false,
    } })
  })
  await page.route((url) => url.pathname === `${api}/follow-ups`, async (route) => {
    started.resolve()
    await held.promise
    await route.fulfill({ json: { items: [{ ...item, id: randomUUID(), content: '删除后剩余跟进' }], page: 1, total: 30, pageSize: 30, ticketVersion: '3' } })
  })
  await button(page, `跟进操作 ${item.followUpDate}`).click()
  await page.getByRole('menuitem', { name: '删除跟进', exact: true }).click()
  await button(page, '永久删除').click()
  await started.promise
  const input = page.getByLabel('跟进内容', { exact: true })
  try {
    await openRecord(page)
    await input.fill('下一条跟进')
  } finally { held.resolve() }
  await expect(page.getByText('删除后剩余跟进')).toBeVisible()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('下一条跟进')
  await expect(page).toHaveURL(path)
})

test('completion-conflict', { tag: '@完结冲突不展开或冒充跟进保存，比较退场保留两侧文字且不重提' }, async ({ page }) => {
  const { api, path } = await ticketFixture(page)
  const held = Promise.withResolvers<void>()
  let writes = 0
  await page.route((url) => url.pathname === `${api}/complete`, async (route) => {
    writes++
    await held.promise
    await route.fulfill({ status: 409, json: { code: 'ticket_version_mismatch' } })
  })
  await page.goto(path)
  await button(page, '完结工单').click()
  await page.getByRole('dialog').getByRole('textbox').fill('我的完结内容')
  await button(page, '确认完结').click()
  try {
    await expect(button(page, '确认完结')).toHaveAttribute('data-loading', 'true')
    await expect(page.getByRole('dialog', { name: '新增工作记录' })).toHaveCount(0)
    await expect(button(page, '保存跟进')).toHaveCount(0)
  } finally { held.resolve() }
  await button(page, '核对最新记录').click()
  const comparison = page.getByRole('dialog', { name: '核对最新记录' })
  await expect(comparison).toContainText('我的完结内容')
  const exit = await comparison.evaluateHandle((dialog) => {
    const state = { lost: false, detached: false }
    const observer = new MutationObserver(() => {
      if (!dialog.isConnected) {
        state.detached = true
        observer.disconnect()
      } else if (!dialog.textContent?.includes('我的完结内容') || !dialog.textContent.includes('ST-000042')) state.lost = true
    })
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
    return state
  })
  await button(page, '舍弃输入并载入最新记录').click()
  await expect.poll(() => exit.jsonValue()).toEqual({ lost: false, detached: true })
  await exit.dispose()
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('')
  expect(writes).toBe(1)
})
