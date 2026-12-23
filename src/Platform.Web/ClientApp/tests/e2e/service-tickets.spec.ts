import { randomUUID } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { FollowUpList, OperationReceipt, TicketDetailsData, TicketList } from '../../src/features/serviceTickets/public/contracts'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectCenteredRow, expectReportPanel, loginAdmin } from './helpers'

const root = '/api/service-tickets'
const listPath = '/reports?section=service-tickets'
const dayOffset = (day: string, offset: number) => new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10)
const dialog = (page: Page) => page.getByRole('dialog').last()
const label = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const newRecord = (page: Page) => page.getByRole('dialog', { name: '新增工作记录', exact: true })
async function openRecord(page: Page) {
  await button(page, '新增工作记录').click()
  await expect(newRecord(page)).toBeVisible()
}
const productLineDetails = (page: Page) => page.getByRole('dialog', { name: '产品线', exact: true })
const deleteProductLine = (page: Page) => productLineDetails(page).getByRole('button', { name: '删除产品线', exact: true })
const productLineDeletion = (page: Page) => page.getByRole('dialog', { name: '删除产品线', exact: true })
async function expectCatalogLayer(page: Page, active: Locator) {
  await expect(active).toBeVisible()
  // Role queries can skip inert dialogs; count all visible windows, including the catalog.
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(2)
  await expect(page.locator('[role="dialog"][inert]:visible')).toContainText('产品线管理')
}
async function expectFieldError(input: Locator, message: string | RegExp = /此项为必填项。/) {
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(input).toHaveAccessibleDescription(message)
}
async function pick(page: Page, field: string, option: string | RegExp) {
  await dialog(page).getByLabel(field, { exact: true }).click()
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click()
}
async function fixture(page: Page) {
  await loginAdmin(page)
  const { requestToken, businessToday } = await (await page.request.get(root)).json() as TicketList
  // A digits-only query searches by ticket number, not by customer name.
  const suffix = `stx${randomUUID().slice(0, 8)}`
  const headers = { 'X-CSRF-TOKEN': requestToken }
  const post = async <T>(url: string, data: object): Promise<T> => {
    const response = await page.request.post(url, { headers, data })
    expect(response.ok(), await response.text()).toBe(true)
    return await response.json() as T
  }
  const customer = await post<{ id: string; fullName: string; shortName: string }>('/api/customers', { fullName: `客户甲公司-${suffix}`, shortName: `客户甲-${suffix}` })
  const other = await post<{ id: string; fullName: string }>('/api/customers', { fullName: `客户乙-${suffix}` })
  const contact = await post<{ id: string }>(`/api/customers/${customer.id}/contacts`, { name: '甲联系人', salutation: '黎工', phones: ['13800138000', '13800138001'] })
  const product = await post<{ id: string; name: string }>('/api/product-lines', { name: `产品线-${suffix}` })
  const input = {
    customerId: customer.id, contactId: contact.id,
    type: 'fault', startDate: dayOffset(businessToday, -40), faultHandling: { problemLevel: 'p1_data_loss', productLineId: product.id },
  }
  const create = async (data = input) => {
    const reply = await page.request.post(root, { headers: { ...headers, 'Idempotency-Key': randomUUID() }, data })
    expect(reply.status(), await reply.text()).toBe(201)
    const receipt = await reply.json() as OperationReceipt
    return { id: receipt.ticketId!, path: `/reports/service-tickets/${receipt.ticketId}`, api: `${root}/${receipt.ticketId}` }
  }
  return { headers, businessToday, customer, other, product, input, create, suffix }
}

test('line-dialog', { tag: '@最小桌面宽度下产品线管理弹窗不溢出，关闭后保留工单筛选' }, async ({ page }) => {
  await loginAdmin(page)
  const filteredPath = `${listPath}&q=product-management-test`
  const managementRequests: string[] = []
  page.on('request', (request) => {
    if (/^\/(?:api\/)?product-lines\/?$/.test(new URL(request.url()).pathname)) managementRequests.push(request.url())
  })
  await page.goto(filteredPath)
  const manage = button(page, '产品线管理')
  const add = button(page, '新增服务工单')
  await expect(add).toBeEnabled()
  for (const action of [manage, add, button(page, '刷新')]) await expect(action).toHaveCSS('height', '40px')
  const manageRect = (await manage.boundingBox())!
  const addRect = (await add.boundingBox())!
  expect(manageRect.x + manageRect.width).toBeLessThan(addRect.x)
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  const packageIcon = manage.locator('svg')
  await expect(packageIcon).toHaveAttribute('aria-hidden', 'true')
  await expectCenteredRow(manage, packageIcon, add)
  await expect(manage).toBeInViewport({ ratio: 1 })
  await expect(add).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(managementRequests).toEqual([])
  await manage.press('Enter')
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  await expect(catalog.getByRole('button', { name: '新增产品线' })).toBeEnabled()
  const bounds = (await catalog.boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(managementRequests).toHaveLength(1)
  await expect(page).toHaveURL((url) => url.pathname + url.search === filteredPath)
  // The final hidden state alone cannot detect a loading placeholder shown during the exit transition.
  const exit = await catalog.evaluateHandle((element) => {
    const add = Array.from(element.querySelectorAll('button')).find((item) => item.textContent?.includes('新增产品线'))!
    const failures = new Set<string>()
    const observer = new MutationObserver(() => {
      if (!element.isConnected) return
      if (element.querySelector('.mantine-Skeleton-root')) failures.add('骨架')
      if (add.disabled) failures.add('新增按钮禁用')
    })
    observer.observe(element, { subtree: true, childList: true, attributes: true })
    return () => { observer.disconnect(); return [...failures] }
  })
  await page.keyboard.press('Escape')
  await expect(catalog).toHaveCount(0)
  expect(await exit.evaluate((finish) => finish())).toEqual([])
  expect(managementRequests).toHaveLength(1)
  await expect(manage).toBeFocused()
  await expect(label(page, '搜索编号或客户')).toHaveValue('product-management-test')
  await page.goto('/product-lines')
  await expect(page.getByRole('heading', { name: '页面不存在', exact: true })).toBeVisible()
})

test('empty-lines', { tag: '@空目录仅手动新增，取消返回目录，保存失败保留输入，删除末条不自动新增' }, async ({ page }) => {
  await loginAdmin(page)
  const items: { id: string; name: string; description: string }[] = []
  let attempts = 0
  await page.route((url) => url.pathname === '/api/product-lines', async (route) => {
    if (route.request().method() === 'POST') {
      if (++attempts === 1) return route.fulfill({ status: 500, json: {} })
      items.push({ id: randomUUID(), ...route.request().postDataJSON() })
      return route.fulfill({ status: 201, json: items[0] })
    }
    return route.fulfill({ json: { items, page: 1, total: items.length, requestToken: 'fixture' } })
  })
  await page.goto(listPath)
  await button(page, '产品线管理').click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  const create = page.getByRole('dialog', { name: '新增产品线', exact: true })
  const name = create.getByRole('textbox', { name: '产品线名称' })
  const empty = catalog.getByText('暂无产品线', { exact: true })
  const add = catalog.getByRole('button', { name: '新增产品线' })
  await expect(empty).toBeVisible()
  await expect(name).toHaveCount(0)
  await add.click()
  await expect(name).toBeFocused()
  await create.getByRole('button', { name: '取消' }).click()
  await expect(add).toBeFocused()
  await expect(name).toHaveCount(0)
  await add.click()
  await name.fill('终端管理')
  const save = create.getByRole('button', { name: '保存', exact: true })
  await save.click()
  await expect(create.getByRole('alert')).toContainText('保存产品线失败')
  await expect(name).toHaveValue('终端管理')
  await save.click()
  await expect(catalog.getByRole('button', { name: '终端管理' })).toBeVisible()
  await expect(catalog.getByRole('searchbox')).toBeVisible()
  await expect(name).toHaveCount(0)
  expect(attempts).toBe(2)
  const held = Promise.withResolvers<void>()
  let deletes = 0
  await page.route(`**/api/product-lines/${items[0].id}`, async (route) => {
    expect(route.request().method()).toBe('DELETE')
    deletes++
    await held.promise
    items.length = 0
    return route.fulfill({ status: 204 })
  })
  await catalog.getByRole('button', { name: '终端管理' }).click()
  await deleteProductLine(page).click()
  await productLineDeletion(page).getByRole('button', { name: '确认', exact: true }).click()
  try {
    const busy = page.locator('[role="dialog"][aria-busy="true"]').filter({ hasText: '终端管理' })
    await expectCatalogLayer(page, busy)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(busy).toBeVisible()
  } finally { held.resolve() }
  await expect(empty).toBeVisible()
  await expect(productLineDetails(page)).toHaveCount(0)
  await expect(name).toHaveCount(0)
  await expect(add).toBeEnabled()
  await expect(add).toBeFocused()
  expect(deletes).toBe(1)
})

test('line-editor', { tag: '@产品线整行打开详情，编辑与放弃确认共用第二层，保留目录滚动、搜索和焦点' }, async ({ page }) => {
  await loginAdmin(page)
  const items = [
    ...Array.from({ length: 12 }, (_, i) => ({ id: randomUUID(), name: `设备系列${i}`, description: '' })),
    { id: randomUUID(), name: '终端管理', description: '设备策略' },
    { id: randomUUID(), name: '数据备份', description: '异地恢复' },
  ]
  await page.route((url) => url.pathname === '/api/product-lines', (route) => {
    const search = new URL(route.request().url()).searchParams.get('search') ?? ''
    const matches = items.filter((item) => item.name.includes(search) || item.description.includes(search))
    return route.fulfill({ json: { items: matches, page: 1, total: matches.length, requestToken: 'fixture' } })
  })
  const path = `${listPath}&q=original`
  await page.setViewportSize({ width: 1440, height: 800 })
  await page.goto(path)
  await button(page, '产品线管理').click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  const search = catalog.getByRole('searchbox', { name: '搜索名称或描述' })
  const editor = page.getByRole('dialog', { name: '编辑产品线', exact: true })
  const name = editor.getByRole('textbox', { name: '产品线名称' })
  const first = catalog.getByRole('button', { name: '终端管理' })
  const second = catalog.getByRole('button', { name: '数据备份' })
  await search.fill('没有匹配')
  await expect(catalog.getByText('没有匹配的产品线')).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await expect(first).toBeVisible()
  const width = (await catalog.boundingBox())!.width
  await expect(catalog.getByRole('listitem').first().getByRole('button')).toHaveCount(1)
  await expect(catalog.getByRole('button', { name: /编辑产品线|删除产品线/ })).toHaveCount(0)
  await expect(first).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(first.locator('[data-record-title]')).toHaveText('终端管理')
  await first.scrollIntoViewIfNeeded()
  const viewport = catalog.locator('[data-scrollarea-viewport]')
  const scrollTop = await viewport.evaluate((node) => node.scrollTop)
  expect(scrollTop).toBeGreaterThan(0)
  await first.getByText('设备策略').click()
  const details = productLineDetails(page)
  const edit = details.getByRole('button', { name: '编辑产品线' })
  await expect(details.getByText('终端管理', { exact: true })).toBeVisible()
  await expect(details.getByText('设备策略', { exact: true })).toBeVisible()
  await expectCatalogLayer(page, details)
  await expect(editor).toHaveCount(0)
  await edit.click()
  await expectCatalogLayer(page, editor)
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('终端管理')
  const background = page.locator('[role="dialog"][inert]').filter({ hasText: '产品线管理' })
  expect((await background.boundingBox())!.width).toBeCloseTo(width, 1)
  await name.fill('未保存的名称')
  const description = editor.getByRole('textbox', { name: '描述', exact: true })
  await description.fill('未保存的描述')
  await page.keyboard.press('Escape')
  const discard = page.getByRole('dialog', { name: '有未保存内容' })
  await expectCatalogLayer(page, discard)
  await page.keyboard.press('Escape')
  await expectCatalogLayer(page, editor)
  await expect(description).toBeFocused()
  await expect(description).toHaveValue('未保存的描述')
  await expect(name).toHaveValue('未保存的名称')
  await editor.getByRole('button', { name: '取消' }).click()
  await discard.getByRole('button', { name: '放弃修改' }).click()
  await expect(edit).toBeFocused()
  await expect(details.getByText('终端管理', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(first).toBeFocused()
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(1)
  await expect(viewport).toHaveJSProperty('scrollTop', scrollTop)
  await search.fill('恢复')
  await expect(catalog.getByText('找到 1 条产品线')).toBeVisible()
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await second.press('Enter')
  await expect(details.getByText('异地恢复', { exact: true })).toBeVisible()
  await edit.click()
  await expect(name).toHaveValue('数据备份')
  await expect(background).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(edit).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(second).toBeFocused()
  await expect(search).toHaveValue('恢复')
  await expect(first).toHaveCount(0)
  await expect(page).toHaveURL((url) => url.pathname + url.search === path)
  await page.keyboard.press('Escape')
  await expect(button(page, '产品线管理')).toBeFocused()

  // Another session cleared the catalog. A fresh read must not restore the last edit.
  items.length = 0
  await button(page, '产品线管理').click()
  await expect(catalog.getByText('暂无产品线', { exact: true })).toBeVisible()
  const create = page.getByRole('dialog', { name: '新增产品线', exact: true })
  await expect(create).toHaveCount(0)
  await catalog.getByRole('button', { name: '新增产品线' }).click()
  await expect(create.getByRole('textbox', { name: '产品线名称' })).toHaveValue('')
  await expect(create.getByRole('textbox', { name: '描述', exact: true })).toHaveValue('')
  await expect(background).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(create).toHaveCount(0)
  items.push({ id: randomUUID(), name: '恢复后的目录', description: '' })
  await page.keyboard.press('Escape')
  await button(page, '产品线管理').click()
  const restored = catalog.getByRole('button', { name: '恢复后的目录' })
  await expect(restored).toBeVisible()
  await expect(create).toHaveCount(0)

  // A missing edit target keeps its draft, but discarding must not resurrect its details.
  await page.route(`**/api/product-lines/${items[0].id}`, (route) => {
    expect(route.request().method()).toBe('PUT')
    items.length = 0
    return route.fulfill({ status: 404, json: {} })
  })
  await restored.click()
  await edit.click()
  await name.fill('失效记录的草稿')
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('该产品线已不存在。')
  await expect(name).toHaveValue('失效记录的草稿')
  await page.keyboard.press('Escape')
  await discard.getByRole('button', { name: '放弃修改' }).click()
  await expect(catalog.getByRole('button', { name: '新增产品线' })).toBeFocused()
  await expect(catalog.getByText('暂无产品线', { exact: true })).toBeVisible()
  await expect(details).toHaveCount(0)
})

test('line-lifecycle', { tag: '@产品线可新增、处理重名、编辑和删除，工单筛选同步更新' }, async ({ page }) => {
  await loginAdmin(page)
  const name = `000-目录-${randomUUID().slice(0, 8)}`
  const renamed = `${name}-新名称`
  await page.goto(listPath)
  await expect(button(page, '新增服务工单')).toBeEnabled()
  const add = () => dialog(page).getByRole('button', { name: '新增产品线', exact: true }).click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  const row = (name: string) => catalog.getByRole('button', { name, exact: true })
  const details = productLineDetails(page)
  const edit = details.getByRole('button', { name: '编辑产品线' })
  const productName = () => dialog(page).getByRole('textbox', { name: '产品线名称', exact: true })
  const save = () => dialog(page).getByRole('button', { name: '保存', exact: true }).click()
  await button(page, '产品线管理').click()
  await add()
  await expect(productName()).toBeFocused()
  await save()
  await expect(productName()).toBeFocused()
  await expectFieldError(productName())
  await productName().fill(`  ${name}  `)
  await dialog(page).getByLabel('描述', { exact: true }).fill('说明第一行\n说明第二行')
  await save()
  await expect(row(name)).toContainText('说明第二行')
  await add()
  await productName().fill(name)
  await save()
  await expect(dialog(page).getByText('已存在同名产品线。')).toBeVisible()
  await expect(productName()).toBeFocused()
  await expectFieldError(productName(), '已存在同名产品线。')
  await expect(productName()).toHaveValue(name)
  const create = page.getByRole('dialog', { name: '新增产品线', exact: true })
  const discard = page.getByRole('dialog', { name: '有未保存内容' })
  await create.getByRole('button', { name: '取消', exact: true }).click()
  await expectCatalogLayer(page, discard)
  await discard.getByRole('button', { name: '继续编辑' }).click()
  await expectCatalogLayer(page, create)
  await expect(productName()).toBeFocused()
  await expectFieldError(productName(), '已存在同名产品线。')
  await create.getByRole('button', { name: '取消', exact: true }).click()
  await discard.getByRole('button', { name: '放弃修改' }).click()
  await expect(catalog.getByRole('button', { name: '新增产品线' })).toBeFocused()
  await row(name).click()
  await expect(details.getByText('说明第二行')).toHaveText('说明第一行\n说明第二行')
  await edit.click()
  await productName().fill(renamed)
  await save()
  await expect(details.getByText(renamed, { exact: true })).toBeVisible()
  await expect(edit).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(row(renamed)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(catalog).toBeHidden()
  const filter = page.getByRole('combobox', { name: '产品线', exact: true })
  await filter.click()
  await filter.fill(renamed)
  await page.getByRole('option', { name: renamed, exact: true }).click()
  await expect(page).toHaveURL(/productLineId=/)
  await button(page, '产品线管理').click()
  await row(renamed).click()
  await deleteProductLine(page).click()
  await expectCatalogLayer(page, productLineDeletion(page))
  await expect(productLineDeletion(page)).toContainText(`确定删除「${renamed}」`)
  await productLineDeletion(page).getByRole('button', { name: '取消', exact: true }).click()
  await expect(deleteProductLine(page)).toBeFocused()
  await expect(details.getByText(renamed, { exact: true })).toBeVisible()
  await deleteProductLine(page).click()
  await productLineDeletion(page).getByRole('button', { name: '确认', exact: true }).click()
  await expect(catalog).toBeVisible()
  await expect(details).toHaveCount(0)
  await expect(row(renamed)).toHaveCount(0)
  await expect(page).not.toHaveURL(/productLineId=/)
})

test('line-delete-conflict', { tag: '@产品线被工单引用时保留记录并提示删除冲突' }, async ({ page }) => {
  const f = await fixture(page)
  await f.create()
  await page.goto(listPath)
  await button(page, '产品线管理').click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  await catalog.getByRole('searchbox').fill(f.product.name)
  const row = catalog.getByRole('button', { name: f.product.name, exact: true })
  await row.click()
  await deleteProductLine(page).click()
  await productLineDeletion(page).getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByText('该产品线已被服务工单引用，无法删除。')).toBeVisible()
  await expect(deleteProductLine(page)).toBeEnabled()
  await expect(deleteProductLine(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(row).toBeFocused()
})

test('line-pagination', { tag: '@产品线管理加载失败可重试，删除最后一页末条后返回前一页' }, async ({ page }) => {
  await loginAdmin(page)
  let readFails = true
  let deleted = false
  const first = { id: randomUUID(), name: '首页产品线', description: '' }
  const last = { id: randomUUID(), name: '末页产品线', description: '' }
  await page.route((url) => url.pathname === '/api/product-lines', (route) => {
    if (readFails) return route.fulfill({ status: 500, json: {} })
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    return route.fulfill({ json: { page: number, total: deleted ? 30 : 31, requestToken: 'fixture',
      items: number === 1 ? [first] : deleted ? [] : [last] } })
  })
  await page.route(`**/api/product-lines/${last.id}`, (route) => {
    expect(route.request().method()).toBe('DELETE')
    deleted = true
    return route.fulfill({ status: 204 })
  })
  await page.goto(listPath)
  await button(page, '产品线管理').click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  await expect(catalog.getByRole('alert')).toContainText('产品线加载失败')
  readFails = false
  await catalog.getByRole('button', { name: '重试', exact: true }).click()
  await expect(catalog.getByText(first.name, { exact: true })).toBeVisible()
  await catalog.getByRole('button', { name: '2', exact: true }).click()
  await catalog.getByRole('button', { name: last.name, exact: true }).click()
  await deleteProductLine(page).click()
  await productLineDeletion(page).getByRole('button', { name: '确认', exact: true }).click()
  await expect(catalog.getByText(first.name, { exact: true })).toBeVisible()
  await expect(catalog.getByText('共 30 条产品线', { exact: true })).toBeVisible()
})

test('empty-refresh', { tag: '@工单已确认空列表在同条件复核期间保持原节点和高度' }, async ({ page }) => {
  await loginAdmin(page)
  let hold = false
  let release!: () => void
  const pending = new Promise<void>((resolve) => { release = resolve })
  await page.route((url) => url.pathname === root, async (route) => {
    if (hold) await pending
    await route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 30, businessToday: '2026-12-13', requestToken: 'fixture' } })
  })
  await page.goto(listPath)
  const list = page.getByRole('region', { name: '工单列表' })
  await expect(list).toContainText('暂无服务工单')
  const original = (await list.elementHandle())!
  const height = (await list.boundingBox())!.height
  hold = true
  try {
    const requested = page.waitForRequest((request) => new URL(request.url()).pathname === root)
    await button(page, '刷新').click()
    await requested
    await expect(page.locator('[aria-busy="true"]').filter({ has: list })).toBeVisible()
    await expect(list).toContainText('暂无服务工单')
    expect((await list.boundingBox())!.height).toBeCloseTo(height)
  } finally {
    release()
  }
  await expect(page.locator('[aria-busy="true"]').filter({ has: list })).toHaveCount(0)
  expect(await original.evaluate((el) => el.isConnected)).toBe(true)
})

test('list-retry', { tag: '@工单列表刷新失败保留旧记录，共享重试恢复读取' }, async ({ page }) => {
  const f = await fixture(page)
  const { api } = await f.create()
  const { ticket } = await (await page.request.get(api)).json() as TicketDetailsData
  let failed = false
  await page.route((url) => url.pathname === root, (route) => {
    if (failed && route.request().method() === 'GET') return route.fulfill({ status: 500, json: {} })
    return route.continue()
  })
  await page.goto(listPath)
  const row = page.getByRole('listitem').filter({ hasText: ticket.displayNumber })
  await expect(row).toBeVisible()
  failed = true
  await button(page, '刷新').click()
  const error = page.getByRole('alert').filter({ has: page.getByRole('button', { name: '重试', exact: true }) })
  await expect(error).toBeVisible()
  await expect(row).toBeVisible()
  failed = false
  await error.getByRole('button', { name: '重试', exact: true }).click()
  await expect(error).toBeHidden()
  await expect(row).toBeVisible()
})

test('line-options', { tag: '@产品线加载失败、重试和候选满 30 项时，筛选及故障处理按输入框对齐' }, async ({ page }) => {
  await loginAdmin(page)
  const options = Array.from({ length: 30 }, (_, i) => ({ id: randomUUID(), name: `候选产品线${i}` }))
  let failed = true
  await page.route((url) => url.pathname === '/api/product-lines/options', (route) =>
    failed ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: options }))
  await page.goto(listPath)
  const filters = page.getByRole('region', { name: '筛选工单' })
  const search = filters.getByLabel('搜索编号或客户')
  const status = filters.getByRole('combobox', { name: '状态' })
  const product = filters.getByRole('combobox', { name: '产品线' })
  const more = button(page, '更多筛选')
  await expectFieldError(product, /选项加载失败/)
  const toolbar = [search, status, product, more, button(page, '刷新'), button(page, '产品线管理'), button(page, '新增服务工单')]
  await expectCenteredRow(...toolbar)
  await page.setViewportSize({ width: desktopMinWidth, height: 900 })
  await expectCenteredRow(...toolbar)
  failed = false
  await filters.getByRole('button', { name: '重试' }).click()
  const hint = '最多显示 30 项，可继续输入缩小范围。'
  await expect(product).toHaveAccessibleDescription(hint)
  await expectCenteredRow(search, status, product, more)
  await button(page, '新增服务工单').click()
  await dialog(page).getByRole('combobox', { name: '工单类型' }).press('Enter')
  await page.getByRole('option', { name: '故障处理', exact: true }).click()
  const field = dialog(page).getByLabel('产品线', { exact: true })
  await expect(field).toHaveAccessibleDescription(hint)
  await expectCenteredRow(field, dialog(page).getByLabel('问题类型', { exact: true }))
})

test('combobox-validation', { tag: '@工单必填组合框支持键盘选择、失焦校验，空提交和关联失效定位到当前表单首错' }, async ({ page }) => {
  const f = await fixture(page)
  const writes: unknown[] = []
  await page.route((url) => url.pathname === root, (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    writes.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { code: 'reference_invalid', fieldErrors: { 'faultHandling.productLineId': ['invalid'] } } })
  })
  await page.goto(listPath)
  await expect(page.getByRole('combobox', { name: '产品线', exact: true })).toHaveJSProperty('required', false)
  await button(page, '新增服务工单').first().click()
  const editor = page.getByRole('dialog', { name: '新增服务工单', exact: true })
  const combo = (name: string) => editor.getByRole('combobox', { name, exact: true })
  const customer = combo('客户名称'), contact = combo('联系人'), type = combo('工单类型')
  const product = combo('产品线'), level = combo('问题类型')
  const submit = editor.getByRole('button', { name: '创建并开始跟进' })
  const chooseRemote = async (input: Locator, name: string) => {
    // Invalid fields do not open on focus. Open the options before typing the query.
    await input.press('ArrowDown')
    await expect(input).toHaveAttribute('aria-expanded', 'true')
    await input.fill(name)
    await expect(page.getByRole('option')).toHaveCount(1)
    await expect(page.getByRole('option')).toContainText(name)
    await input.press('ArrowDown')
    await input.press('Enter')
    await expect(input).not.toHaveAttribute('aria-invalid', 'true')
    await input.press('Tab')
    await expect(input).toHaveValue(name)
  }
  await expect(contact).toBeDisabled()
  await expect(contact).toHaveAttribute('data-path', 'contactId')
  await expect(contact).toHaveJSProperty('required', false)
  await expect(contact).not.toHaveAttribute('aria-required', 'true')
  await customer.fill('未选中的搜索词')
  await customer.press('Tab')
  await expect(type).toBeFocused()
  await expectFieldError(customer)
  await expect(type).not.toHaveAttribute('aria-invalid', 'true')
  await submit.press('Enter')
  await expect(customer).toBeFocused()
  await expectFieldError(type)
  await expect(product).toHaveCount(0)
  await expect(level).toHaveCount(0)
  await chooseRemote(customer, f.customer.shortName)
  await expect(contact).toBeEnabled()
  await submit.press('Enter')
  await expect(type).toBeFocused()
  await type.press('Enter')
  await expect(page.getByRole('option', { name: '故障处理', exact: true })).toBeVisible()
  await type.press('ArrowDown')
  await type.press('Enter')
  for (const [field, path] of [[customer, 'customerId'], [type, 'type'], [product, 'faultHandling.productLineId'], [level, 'faultHandling.problemLevel']] as const) {
    await expect(field).toHaveJSProperty('required', true)
    await expect(field).toHaveAttribute('aria-required', 'true')
    await expect(field).toHaveAttribute('data-path', path)
  }
  await expect(product).not.toHaveAttribute('aria-invalid', 'true')
  await product.press('Tab')
  await expect(level).toBeFocused()
  await expectFieldError(product)
  await expect(level).not.toHaveAttribute('aria-invalid', 'true')
  await submit.press('Enter')
  await expect(product).toBeFocused()
  await expectFieldError(level)
  await chooseRemote(product, f.product.name)
  await submit.press('Enter')
  await expect(level).toBeFocused()
  expect(writes).toEqual([])
  await pick(page, '问题类型', /^P1\s*数据丢失/)
  await submit.press('Enter')
  await expectFieldError(product, /请检查此字段的值与格式。/)
  await expect(product).toBeFocused()
  await expect(product).toHaveValue(f.product.name)
  await expect(customer).toHaveValue(f.customer.shortName)
  await expect(level).toHaveValue(/^P1-数据丢失/)
  expect(writes).toEqual([{ ...f.input, startDate: f.businessToday, contactId: null }])
})

for (const scheme of ['light', 'dark'] as const) {
  test(`lifecycle-${scheme}`, { tag: `@工单创建、当天跟进、完结历史及编号删除：${scheme}` }, async ({ page }, testInfo) => {
    const f = await fixture(page)
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    const existing = await f.create()
    const existingDetails = await (await page.request.get(existing.api)).json() as TicketDetailsData
    await page.goto(listPath)
    await expect(page.getByText('按创建时间倒序')).toHaveCount(0)
    const row = page.getByRole('listitem').filter({ hasText: existingDetails.ticket.displayNumber })
    await expect(row.getByRole('link', { name: f.customer.shortName })).toHaveAttribute('href', existing.path)
    const levelCell = row.getByRole('group', { name: '问题等级', exact: true })
    await expect(levelCell.getByText('数据丢失或损坏（配置/日志/文件/快照/元数据）')).toBeVisible()
    expect(await levelCell.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await page.screenshot({ path: testInfo.outputPath('01-list.png'), animations: 'disabled', fullPage: true })
    await button(page, '新增服务工单').first().click()
    await expect(dialog(page).getByLabel('问题标题')).toHaveCount(0)
    await expect(dialog(page).getByLabel('问题描述')).toHaveCount(0)
    await expect(dialog(page).getByLabel('工单类型', { exact: true })).toHaveValue('')
    const baseFields = dialog(page).getByRole('region', { name: '基本信息' })
    await expect(baseFields.getByText('基本信息', { exact: true })).toHaveCSS('clip', 'rect(0px, 0px, 0px, 0px)')
    await expect(dialog(page).locator('[data-drag-handle]')).toHaveCSS('border-bottom-width', '0px')
    await expect(dialog(page).getByRole('button', { name: '创建并开始跟进' }).locator('..')).toHaveCSS('border-top-width', '0px')
    await expect(baseFields.getByRole('combobox', { name: '客户名称' })).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)')
    for (const [index, name] of ['客户名称', '联系人', '工单类型'].entries())
      await expect(baseFields.getByRole('combobox').nth(index)).toHaveAccessibleName(name)
    await expect(baseFields.getByRole('button', { name: '开始时间' })).toBeVisible()
    await expect(dialog(page).getByLabel('联系人', { exact: true })).toBeDisabled()
    await expect(dialog(page).getByLabel('产品线', { exact: true })).toHaveCount(0)
    await expect(dialog(page).getByLabel('问题类型', { exact: true })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('02-editor.png'), animations: 'disabled' })
    await pick(page, '客户名称', new RegExp(f.customer.shortName))
    await pick(page, '联系人', /甲联系人/)
    await expect(dialog(page).getByLabel('联系人', { exact: true })).toHaveValue(/甲联系人/)
    await pick(page, '客户名称', f.other.fullName)
    await expect(dialog(page).getByLabel('联系人', { exact: true })).toHaveValue('')
    await expect(dialog(page).getByText('客户已变更，原联系人已清空。')).toBeVisible()
    await expectCenteredRow(baseFields.getByLabel('客户名称', { exact: true }), baseFields.getByLabel('联系人', { exact: true }))
    await expect(dialog(page).getByRole('button', { name: '手动输入日期' })).toHaveCount(0)
    await dialog(page).getByRole('button', { name: '开始时间', exact: true }).click()
    const calendar = page.locator('[data-dates-dropdown]')
    const previousMonth = dayOffset(`${f.businessToday.slice(0, 7)}-01`, -1).slice(0, 7)
    const [year, month] = previousMonth.split('-').map(Number)
    await calendar.locator('[data-level-control]').click()
    if (year !== Number(f.businessToday.slice(0, 4))) {
      await calendar.locator('[data-level-control]').click()
      if (year % 10 === 9) {
        await calendar.getByRole('combobox', { name: '年份范围' }).click()
        await calendar.getByRole('option', { name: `${year - 9}–${year}年` }).click()
      }
      await calendar.getByRole('button', { name: String(year), exact: true }).click()
    }
    await calendar.getByRole('button', { name: `${month}月`, exact: true }).click()
    await button(page, `${previousMonth}-01`).click()
    await dialog(page).getByRole('button', { name: '创建并开始跟进' }).click()
    await expect(dialog(page).getByText('此项为必填项。', { exact: true })).toBeVisible()
    await dialog(page).getByLabel('工单类型', { exact: true }).click()
    await expect(page.getByRole('option')).toHaveCount(1)
    await page.getByRole('option', { name: '故障处理', exact: true }).click()
    const faultFields = dialog(page).getByRole('region', { name: '故障处理' })
    await expect(faultFields.getByText('故障处理', { exact: true })).toHaveCSS('clip', 'rect(0px, 0px, 0px, 0px)')
    await expect(faultFields).toHaveCSS('border-top-width', '0px')
    await expect(faultFields.getByRole('combobox').nth(0)).toHaveAccessibleName('产品线')
    await expect(faultFields.getByRole('combobox').nth(1)).toHaveAccessibleName('问题类型')
    await dialog(page).getByRole('button', { name: '创建并开始跟进' }).click()
    await expect(faultFields.getByText('此项为必填项。', { exact: true })).toHaveCount(2)
    await pick(page, '产品线', f.product.name)
    await faultFields.getByLabel('问题类型', { exact: true }).click()
    await expect(page.getByRole('option')).toHaveCount(9)
    const level = page.getByRole('option', { name: /^P1\s*数据丢失/ })
    await expect(level.getByText('P1', { exact: true })).toBeVisible()
    await expect(level.getByText(/数据丢失或损坏/)).toHaveCSS('white-space', 'nowrap')
    await level.click()
    await dialog(page).screenshot({ path: testInfo.outputPath('02-fault-fields.png'), animations: 'disabled' })
    await dialog(page).getByRole('button', { name: '创建并开始跟进' }).click()
    await expect(page).toHaveURL(/\/reports\/service-tickets\/[\da-f-]{36}$/)
    await expect(newRecord(page)).toBeVisible()
    await newRecord(page).getByRole('button', { name: '取消' }).click()
    await expect(page.getByRole('heading', { name: f.other.fullName })).toBeVisible()
    await expect(page.getByText('完结工单前须至少记录一条跟进。')).toBeVisible()
    const api = `${root}/${new URL(page.url()).pathname.split('/').at(-1)}`
    for (const [offset, content] of [[-2, '初步确认受影响范围，采集现场日志并复现。'], [-1, '远程核对配置和日志，定位部分终端未接收策略。']] as const) {
      const snapshot = await (await page.request.get(api)).json() as TicketDetailsData
      const response = await page.request.post(`${api}/follow-ups`, { headers: { ...f.headers, 'If-Match': snapshot.etag, 'Idempotency-Key': randomUUID() },
        data: { content, followUpDate: dayOffset(f.businessToday, offset), timeSlots: ['morning'], handlingMethod: 'remote' } })
      expect(response.ok(), await response.text()).toBe(true)
    }
    await page.reload()
    await expect(page.getByText('远程核对配置和日志，定位部分终端未接收策略。')).toBeVisible()
    await expect(newRecord(page)).toHaveCount(0)
    await openRecord(page)
    await expect(label(page, '跟进日期')).toBeVisible()
    await page.getByRole('radio', { name: '现场', exact: true }).check()
    await expect(label(page, '交通工时（小时）')).toHaveJSProperty('required', true)
    await expect(label(page, '交通工时（小时）')).toHaveValue('')
    await label(page, '交通工时（小时）').fill('24')
    await page.getByRole('radio', { name: '远程', exact: true }).check()
    await expect(label(page, '交通工时（小时）')).toHaveCount(0)
    await page.getByRole('radio', { name: '现场', exact: true }).check()
    await expect(label(page, '交通工时（小时）')).toHaveValue('24')
    await page.getByRole('checkbox', { name: '上午', exact: true }).check()
    await label(page, '跟进内容').fill('当天现场检查')
    await page.screenshot({ path: testInfo.outputPath('03-active.png'), animations: 'disabled', fullPage: true })
    await button(page, '保存跟进').click()
    await expect(newRecord(page)).toHaveCount(0)
    const saved = page.getByRole('listitem').filter({ hasText: '当天现场检查' })
    await expect(saved).toContainText('24 小时')
    await expect(saved).toBeFocused()
    await openRecord(page)
    await expect(label(page, '跟进日期')).not.toContainText(f.businessToday.replace(/-(\d+)-(\d+)/, '年$1月$2日'))
    await label(page, '跟进日期').click()
    const todayCell = button(page, f.businessToday)
    await expect(todayCell).toBeDisabled()
    await expect(todayCell.locator('[data-status="submitted"]')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(newRecord(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(button(page, '新增工作记录')).toBeEnabled()
    await expect(label(page, '跟进内容')).toHaveCount(0)
    await button(page, '完结工单').click()
    const completion = dialog(page).getByLabel('完结说明', { exact: true })
    await expect(completion).toHaveJSProperty('required', true)
    await dialog(page).getByRole('button', { name: '确认完结' }).click()
    await expect(completion).toBeFocused()
    await expectFieldError(completion)
    await completion.fill('第一轮结论')
    await dialog(page).getByRole('button', { name: '确认完结' }).click()
    // A matching textarea is not proof that the completed detail has rendered.
    await expect(page.getByRole('dialog', { name: '完结工单' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: '完结说明' }).getByText('第一轮结论', { exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('04-completed.png'), animations: 'disabled', fullPage: true,
      style: '.mantine-Notification-root { visibility: hidden; }' })
    await button(page, '工单操作').click()
    await expect(page.getByRole('menuitem', { name: '编辑工单', exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(label(page, '跟进内容')).toHaveCount(0)
    await expect(button(page, '新增工作记录')).toHaveCount(0)
    await button(page, '重新打开工单').click()
    await expect(dialog(page).getByLabel('重新打开原因', { exact: true })).toHaveJSProperty('required', true)
    await dialog(page).getByLabel('重新打开原因', { exact: true }).fill('现场回访')
    await dialog(page).getByRole('button', { name: '确认重新打开' }).click()
    await expect(button(page, '重新打开工单')).toHaveCount(0)
    await expect(button(page, '新增工作记录')).toBeEnabled()
    await expect(page.getByRole('region', { name: '完结说明' })).toHaveCount(0)
    await expect(page.getByText(/今天已记录跟进|查看今天记录|补录其他日期|录入人及时间|查看处理历史/)).toHaveCount(0)
    const history = await page.request.get(`${api}/history`)
    expect((await history.json()).items.map((event: { details: string }) => event.details)).toEqual(['现场回访', '第一轮结论'])
    await page.setViewportSize({ width: desktopMinWidth, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: testInfo.outputPath('05-desktop-min.png'), animations: 'disabled', fullPage: true,
      style: '.mantine-Notification-root { visibility: hidden; }' })
    const number = (await page.getByRole('button', { name: /^复制工单编号 ST-/ }).textContent())!.trim()
    await button(page, '工单操作').click()
    await page.getByRole('menuitem', { name: '删除工单', exact: true }).click()
    await expect(dialog(page).getByLabel('输入完整工单编号确认')).toHaveJSProperty('required', true)
    await dialog(page).getByLabel('输入完整工单编号确认').fill('ST-000000')
    await expect(dialog(page).getByRole('button', { name: '永久删除', exact: true })).toBeDisabled()
    await dialog(page).getByLabel('输入完整工单编号确认').fill(number.toLowerCase())
    await dialog(page).getByRole('button', { name: '永久删除', exact: true }).click()
    await expect(page).toHaveURL(listPath)
    expect((await page.request.get(`/api/customers/${f.other.id}`)).ok()).toBe(true)
    const products = await page.request.get(`/api/product-lines/options?selectedId=${f.product.id}`)
    expect(await products.json()).toEqual(expect.arrayContaining([expect.objectContaining({ id: f.product.id })]))
  })
}

test('deep-links', { tag: '@筛选地址、分页、返回和详情深链接可恢复' }, async ({ page }) => {
  const f = await fixture(page)
  const rows: Awaited<ReturnType<typeof f.create>>[] = []
  for (let i = 0; i < 31; i++) rows.push(await f.create())
  await page.goto(listPath)
  await label(page, '搜索编号或客户').fill(f.suffix)
  await expect(page).toHaveURL(new RegExp(`q=${f.suffix}`))
  await expect(page.getByText('共 31 条 · 每页 30 条')).toBeVisible()
  await page.getByRole('button', { name: '2', exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  const row = page.getByRole('listitem').filter({ hasText: f.customer.shortName })
  await expect(row).toHaveCount(1)
  const link = row.getByRole('link', { name: f.customer.shortName })
  const path = await link.getAttribute('href')
  expect(rows.some((ticket) => ticket.path === path)).toBe(true)
  const [tab] = await Promise.all([page.context().waitForEvent('page'), link.click({ modifiers: ['ControlOrMeta'] })])
  try {
    await expect(tab).toHaveURL(path!)
    await expect(page).toHaveURL(/page=2/)
  } finally { await tab.close() }
  await link.press('Enter')
  await expect(page).toHaveURL(path!)
  await page.reload()
  await expect(page.getByRole('heading', { name: f.customer.shortName, exact: true })).toBeVisible()
  await page.getByRole('link', { name: /返回工单列表/ }).click()
  await expect(page).toHaveURL(/q=.+&page=2/)
  await expect(row).toHaveCount(1)
  await button(page, '更多筛选').click()
  for (const control of [label(page, '搜索编号或客户'), page.getByRole('combobox', { name: '问题等级', exact: true }), button(page, '起始日期'), button(page, '截止日期')]) {
    await expect(control).toHaveCSS('height', '40px')
    await expect(control).toHaveCSS('border-radius', '8px')
  }
  await page.goto(`${listPath}&startFrom=2026-12-30&startTo=2026-12-01`)
  await expect(page.getByRole('alert').filter({ hasText: '截止日期不能早于起始日期' })).toBeVisible()
  await expectFieldError(button(page, '截止日期'), /截止日期不能早于起始日期/)
})

test('followup-version', { tag: '@补录历史跟进后可继续登记今天，不沿用提交前的工单版本' }, async ({ page }) => {
  const f = await fixture(page)
  const ticket = await f.create()
  await page.goto(ticket.path)
  await openRecord(page)
  const date = label(page, '跟进日期')
  const slots = ['上午', '下午', '晚上'].map((name) => page.getByRole('checkbox', { name, exact: true }))
  await expectCenteredRow(date, ...slots)
  await button(page, '手动输入日期').click()
  await expect(date).toHaveJSProperty('required', true)
  await expect(date).toHaveAccessibleDescription(/格式：年-月-日/)
  await expectCenteredRow(date, ...slots)
  await date.fill(dayOffset(f.businessToday, -1))
  for (const text of ['补录昨日处理情况', '继续填写今日处理情况']) {
    await page.getByRole('checkbox', { name: '上午', exact: true }).check()
    await page.getByRole('radio', { name: '远程', exact: true }).check()
    await label(page, '跟进内容').fill(text)
    await button(page, '保存跟进').click()
    await expect(page.getByRole('listitem').filter({ hasText: text })).toBeFocused()
    await openRecord(page)
  }
  await button(page, '手动输入日期').click()
  await date.fill(dayOffset(f.businessToday, -2))
  const afternoon = page.getByRole('checkbox', { name: '下午' })
  const onSite = page.getByRole('radio', { name: '现场' })
  await afternoon.check()
  await onSite.check()
  await label(page, '交通工时（小时）').fill('3')
  await label(page, '跟进内容').fill('补录草稿')
  await page.keyboard.press('Escape')
  await button(page, '继续编辑').click()
  await expect(label(page, '跟进内容')).toHaveValue('补录草稿')
  await newRecord(page).getByRole('button', { name: '取消' }).click()
  await button(page, '保留输入并关闭').click()
  await expect(newRecord(page)).toHaveCount(0)
  await openRecord(page)
  await button(page, '恢复输入').click()
  await button(page, '手动输入日期').click()
  await expect(date).toHaveValue(dayOffset(f.businessToday, -2))
  await expect(afternoon).toBeChecked()
  await expect(onSite).toBeChecked()
  await expect(label(page, '交通工时（小时）')).toHaveValue('3')
  await expect(label(page, '跟进内容')).toHaveValue('补录草稿')
})

test('create-history', { tag: '@新增弹窗后退时可保留输入，保存后编辑工单仍需核对陈旧版本' }, async ({ page }) => {
  const f = await fixture(page)
  const ticket = await f.create()
  await page.goto(listPath)
  const link = page.getByRole('region', { name: '工单列表' }).getByRole('link', { name: f.customer.shortName })
  await link.click()
  await openRecord(page)
  await label(page, '跟进内容').fill('待保留的协作记录')
  await page.evaluate(() => window.history.back())
  await dialog(page).getByRole('button', { name: '保留本次输入并离开' }).click()
  await expect(page).toHaveURL(listPath)
  await link.click()
  await expect(page).toHaveURL(ticket.path)
  await openRecord(page)
  await expect(page.getByRole('alert').filter({ hasText: '有上次保留的输入' })).toBeVisible()
  await button(page, '恢复输入').click()
  await expect(label(page, '跟进内容')).toHaveValue('待保留的协作记录')
  await expect(label(page, '跟进内容')).toHaveJSProperty('required', true)
  const morning = page.getByRole('checkbox', { name: '上午' })
  const remote = page.getByRole('radio', { name: '远程' })
  await expect(morning).toHaveJSProperty('required', false)
  await expect(morning).toHaveAccessibleDescription('请至少选择一个时间段。')
  await expect(remote).toHaveJSProperty('required', true)
  await button(page, '保存跟进').click()
  await expect(morning).toBeFocused()
  await expectFieldError(morning, '请至少选择一个时间段。')
  await expectCenteredRow(label(page, '跟进日期'), morning)
  await morning.press('Space')
  await button(page, '保存跟进').click()
  await expect(remote).toBeFocused()
  await expectFieldError(remote)
  await remote.press('Space')
  await expect(remote).toBeChecked()
  await button(page, '保存跟进').click()
  await expect(page.getByRole('listitem').filter({ hasText: '待保留的协作记录' })).toBeFocused()
  await button(page, '工单操作').click()
  await page.getByRole('menuitem', { name: '编辑工单', exact: true }).click()
  await expect(dialog(page).getByLabel('问题标题', { exact: true })).toHaveCount(0)
  await expect(dialog(page).getByLabel('问题描述', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: '待保留的协作记录' })).toHaveCount(1)
  await expect(dialog(page).getByLabel('客户名称', { exact: true })).toHaveValue(f.customer.shortName)
  await expect(dialog(page).getByLabel('联系人', { exact: true })).toHaveValue(/甲联系人/)
  await expect(dialog(page).getByLabel('产品线', { exact: true })).toHaveValue(f.product.name)
  await pick(page, '问题类型', /^P2\s*产品功能效果不达预期/)
  await dialog(page).getByLabel('客户名称', { exact: true }).fill(f.other.fullName)
  await page.getByRole('option', { name: f.other.fullName, exact: true }).click()
  const snapshot = await (await page.request.get(ticket.api)).json() as TicketDetailsData
  const write = await page.request.put(ticket.api, { data: { ...f.input, faultHandling: { ...f.input.faultHandling, problemLevel: 'p3_analysis' } }, headers: {
    ...f.headers, 'If-Match': snapshot.etag, 'Idempotency-Key': randomUUID(),
  } })
  expect(write.ok(), await write.text()).toBe(true)
  const saveReferences = async () => {
    await page.getByRole('dialog', { name: '编辑工单' }).getByRole('button', { name: '保存修改', exact: true }).click()
    await page.getByRole('dialog', { name: '确认变更关联资料' }).getByRole('button', { name: '保存修改', exact: true }).click()
  }
  await saveReferences()
  await expect(dialog(page).getByText('记录已被更新，本次修改未保存。')).toBeVisible()
  await expect(dialog(page).getByLabel('问题类型', { exact: true })).toHaveValue(/^P2-/)
  await dialog(page).getByRole('button', { name: '核对最新记录' }).click()
  await expect(dialog(page).getByText('对业务影响有限的排查或分析类问题', { exact: true })).toBeVisible()
  const comparison = dialog(page).getByRole('table')
  await expect(comparison.getByRole('columnheader')).toHaveText(['字段', '我的输入', '最新记录'])
  const customer = comparison.getByRole('row').filter({ hasText: '客户名称' })
  await expect(customer.getByRole('cell')).toContainText([f.other.fullName, f.customer.fullName])
  await expect(comparison.getByRole('row').filter({ hasText: '未选择联系人' })).toContainText('甲联系人 · 黎工')
  await expect(comparison.getByRole('row').filter({ hasText: '产品线' }).getByRole('cell')).toContainText([f.product.name, f.product.name])
  await expect(comparison.getByRole('rowheader').filter({ hasText: '有差异' })).toContainText(['客户名称', '联系人', '问题类型'])
  await expect(comparison.getByText('有差异', { exact: true })).toHaveCount(3)
  const badges = comparison.getByRole('row').filter({ hasText: '问题类型' }).locator('.mantine-Badge-root')
  await expect(badges).toHaveCount(3)
  for (const badge of await badges.all()) await expect(badge).toHaveCSS('height', '20px')
  await expect(comparison).not.toContainText(/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/i)
  await dialog(page).getByRole('button', { name: '以最新版本为基准继续编辑' }).click()
  await expect(dialog(page).getByLabel('客户名称', { exact: true })).toHaveValue(f.other.fullName)
  await saveReferences()
  await expect(page.getByText('产品功能效果不达预期或关键配件硬件故障', { exact: true })).toBeVisible()
})

async function mockTicketWithFollowUp(page: Page) {
  await loginAdmin(page)
  const id = randomUUID(), followUpId = randomUUID(), day = '2026-04-10'
  const api = `${root}/${id}`
  const detail: TicketDetailsData = {
    ticket: {
      id, number: '42', displayNumber: 'ST-000042', version: '2', type: 'fault', startDate: '2026-04-01',
      customerId: randomUUID(), customerName: '示例企业', customerFullName: '名称很长的示例企业服务与信息技术有限公司', contact: null,
      faultHandling: { productLineId: randomUUID(), productLineName: '跨区域终端管理与企业信息技术服务产品线', problemLevel: 'p1_data_loss' },
      creatorName: '测试用户', createdAt: '2026-04-01T08:00:00Z', modifiedAt: '2026-04-01T08:00:00Z', modifiedByName: null,
      completedAt: null, completionDetails: null,
    },
    requestToken: 'fixture', etag: 'v2', businessToday: day, followUpCount: 1, earliestFollowUpDate: day, todayFollowUpId: followUpId, completedByName: null,
  }
  const item = { id: followUpId, authorName: '测试用户', createdAt: '2026-04-10T08:00:00Z', modifiedAt: null, modifiedByName: null,
    followUpDate: day, content: '检查设备', timeSlots: ['morning'], handlingMethod: 'remote', travelHours: null }
  await page.route((url) => url.pathname === root, (route) => route.fulfill({ json: {
    items: [detail.ticket], total: 1, page: 1, pageSize: 30, businessToday: day, requestToken: 'fixture',
  } }))
  await page.route((url) => url.pathname === api, (route) => route.fulfill({ json: detail }))
  await page.route((url) => url.pathname === `${api}/follow-ups/dates`, (route) => route.fulfill({ json: {
    items: [{ date: day, followUpId }], ticketVersion: detail.ticket.version, businessToday: day,
  } }))
  await page.route((url) => url.pathname === `${api}/follow-ups`, (route) => route.fulfill({ json: {
    items: [item], total: 1, page: 1, pageSize: 30, ticketVersion: detail.ticket.version,
  } }))
  return { path: `/reports/service-tickets/${id}`, followUpApi: `${api}/follow-ups/${followUpId}`, detail, item }
}

test('advanced-filters', { tag: '@高级筛选收起后保留条件摘要，可单独移除和清空并恢复焦点' }, async ({ page }) => {
  await mockTicketWithFollowUp(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await page.goto(`${listPath}&status=active&priority=P1&startFrom=2026-04-01&startTo=2026-04-10`)
  const filters = page.getByRole('region', { name: '筛选工单' })
  await expect(filters.getByText('日期', { exact: true })).toBeVisible()
  await button(page, '收起筛选').click()
  const more = button(page, '更多筛选')
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(button(page, '起始日期')).toHaveCount(0)
  for (const summary of ['问题等级 · P1', '起始日期 · 2026-04-01', '截止日期 · 2026-04-10']) {
    await expect(filters.getByText(summary)).toBeVisible()
  }
  await button(page, '移除筛选：起始日期').press('Enter')
  await expect(page).toHaveURL(`${listPath}&status=active&priority=P1&startTo=2026-04-10`)
  await expect(more).toBeFocused()
  await more.click()
  await expect(button(page, '截止日期')).toContainText('2026年04月10日')
  await button(page, '清空筛选').click()
  await expect(page).toHaveURL(listPath)
  await expect(label(page, '搜索编号或客户')).toBeFocused()
  await expect(button(page, '清空筛选')).toBeHidden()
})

test('list-layout', { tag: '@工单列表的产品线、日期与状态同排，窄容器等级通栏，详情等级跨列且时间完整' }, async ({ page }) => {
  const { detail } = await mockTicketWithFollowUp(page)
  await page.goto(listPath)
  const row = page.getByRole('listitem').filter({ hasText: detail.ticket.displayNumber })
  const link = row.getByRole('link')
  await expect(link).toHaveCount(1)
  await expect(link).toHaveAccessibleName(`查看 ${detail.ticket.displayNumber} · ${detail.ticket.customerName}`)
  await expect(link.getByText(/数据丢失或损坏/)).toBeVisible()
  const title = link.locator('[data-record-title]')
  await expect(title).toHaveText(detail.ticket.customerName)
  await expect(link.locator(':scope > svg')).toHaveCount(0)
  const field = (name: string) => link.getByRole('group', { name, exact: true })
  await button(page, '产品线管理').hover()
  const initial = await title.evaluate((node) => getComputedStyle(node).color)
  await field('产品线').hover()
  await expect(title).not.toHaveCSS('color', initial)
  const fields = ['产品线', '日期', '状态', '问题等级'].map(field)
  await page.setViewportSize({ width: 1440, height: 844 })
  await expectCenteredRow(...fields)
  const header = page.getByRole('region', { name: '工单列表' })
  await expect(header.getByText('日期', { exact: true }).first()).toBeVisible()
  expect((await field('问题等级').boundingBox())!.x).toBeLessThan((await field('日期').boundingBox())!.x)
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await expectCenteredRow(...fields)
  expect(await row.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  for (const width of [1024, 900]) {
    await header.evaluate((node, size) => { node.style.maxWidth = `${size}px` }, width)
    const [product, date, status, level] = await Promise.all(fields.map(async (cell) => (await cell.boundingBox())!))
    expect(product.y).toBe(date.y)
    expect(date.y).toBe(status.y)
    expect(product.x + product.width).toBeLessThan(date.x)
    expect(date.x + date.width).toBeLessThan(status.x)
    expect(level.y).toBeGreaterThanOrEqual(Math.max(product.y + product.height, date.y + date.height, status.y + status.height))
    expect(level.x).toBeCloseTo(product.x, 0)
    expect(level.x + level.width).toBeCloseTo(status.x + status.width, 0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  await field('产品线').click()
  await expect(page.getByRole('heading', { name: detail.ticket.customerName, exact: true })).toBeVisible()
  await expect(page.getByText(detail.ticket.customerFullName, { exact: true })).toBeVisible()
  const summary = page.locator('dl[aria-label="工单基础信息"]')
  await expect(summary.getByText(/数据丢失或损坏/)).toBeVisible()
  for (const width of [desktopMinWidth, 1440, 1920]) {
    await page.setViewportSize({ width, height: 844 })
    const level = (await summary.getByText('问题等级', { exact: true }).boundingBox())!
    const product = (await summary.getByText('产品线', { exact: true }).boundingBox())!
    expect(level.width).toBeGreaterThan(product.width)
    await expect(summary.locator('time')).toHaveCSS('white-space', 'nowrap')
    await expect(page.getByRole('region', { name: '处理历史' })).toHaveCount(0)
    await expect(label(page, '跟进内容')).toHaveCount(0)
    const records = (await page.getByRole('region', { name: /跟进记录/ }).boundingBox())!
    expect(records.width).toBeCloseTo((await summary.boundingBox())!.width, 0)
    await expect(button(page, '新增工作记录')).toBeEnabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  await page.getByRole('tab', { name: '日报', exact: true }).click()
  await expect(page).toHaveURL('/reports')
  await expectReportPanel(page)
})

test('followup-conflict', { tag: '@跟进冲突按列核对本地化差异，载入最新记录不重提' }, async ({ page }) => {
  const { detail, path, followUpApi, item } = await mockTicketWithFollowUp(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  let writes = 0
  await page.route((url) => url.pathname === followUpApi, (route) => {
    if (route.request().method() === 'PUT') {
      writes++
      detail.ticket.version = '3'
      detail.etag = 'v3'
      return route.fulfill({ status: 409, json: { code: 'ticket_version_mismatch' } })
    }
    return route.fulfill({ json: { item: { ...item, content: '远程检查设备' }, ticketVersion: '3', page: 1, businessToday: detail.businessToday } })
  })
  await page.goto(path)
  await button(page, `跟进操作 ${item.followUpDate}`).click()
  await page.getByRole('menuitem', { name: '编辑跟进', exact: true }).click()
  await dialog(page).getByRole('checkbox', { name: '下午' }).check()
  await dialog(page).getByRole('radio', { name: '现场' }).check()
  await dialog(page).getByLabel('交通工时（小时）', { exact: true }).fill('2')
  await button(page, '保存修改').click()
  await button(page, '核对最新记录').click()
  const comparison = dialog(page).getByRole('table')
  const cells = (name: string) => comparison.getByRole('row').filter({ hasText: name }).getByRole('cell')
  await expect(cells('处理方式')).toContainText(['现场', '远程'])
  await expect(cells('时间段')).toContainText(['上午 / 下午', '上午'])
  await expect(cells('交通工时')).toContainText(['2 小时', '不适用'])
  await expect(cells('跟进内容')).toContainText([item.content, '远程检查设备'])
  await expect(comparison.getByText('有差异', { exact: true })).toHaveCount(4)
  await expect(comparison.getByRole('row').filter({ hasText: '跟进日期' })).not.toContainText('有差异')
  await expect(comparison).not.toContainText(/on_site|remote|morning|afternoon/)
  const method = cells('处理方式')
  await expect(method).toHaveCount(2)
  const [mine, latest] = await expectCenteredRow(method.first(), method.last())
  expect(mine.x + mine.width).toBeLessThanOrEqual(latest.x)
  for (const [name, cell] of [['我的输入', mine], ['最新记录', latest]] as const) {
    const header = comparison.getByRole('columnheader', { name, exact: true })
    await expect(header).toBeVisible()
    expect((await header.boundingBox())!.x).toBeCloseTo(cell.x, 0)
  }
  await button(page, '舍弃输入并载入最新记录').click()
  await expect(dialog(page).getByLabel('跟进内容', { exact: true })).toHaveValue('远程检查设备')
  await expect(dialog(page).getByRole('radio', { name: '远程' })).toBeChecked()
  await expect(dialog(page).getByRole('checkbox', { name: '下午' })).not.toBeChecked()
  await expect(button(page, '保存修改')).toBeDisabled()
  expect(writes).toBe(1)
})

test('followup-paging', { tag: '@跟进深链接定位末页，编辑后移动到新页，删除释放日期' }, async ({ page }) => {
  const f = await fixture(page)
  const ticket = await f.create()
  let oldest: string | null = null
  for (let i = 31; i >= 1; i--) {
    const snapshot = await (await page.request.get(ticket.api)).json() as TicketDetailsData
    const response = await page.request.post(`${ticket.api}/follow-ups`, { headers: { ...f.headers, 'If-Match': snapshot.etag,
      'Idempotency-Key': randomUUID() }, data: { content: `补录-${i}`, followUpDate: dayOffset(f.businessToday, -i), timeSlots: ['morning'], handlingMethod: 'remote' } })
    expect(response.ok(), await response.text()).toBe(true)
    if (i === 31) oldest = ((await response.json()) as OperationReceipt).followUpId
  }
  expect(oldest).toBeTruthy()
  const oldestDay = dayOffset(f.businessToday, -31)
  await page.goto(`${ticket.path}?followUpId=${oldest}`)
  const row = page.getByRole('listitem').filter({ hasText: '补录-31' })
  await expect(row).toBeFocused()
  await expect(page.getByRole('list', { name: '跟进记录', exact: true }).getByRole('listitem')).toHaveCount(1)
  const jump = page.getByRole('combobox', { name: '按日期定位' })
  await openRecord(page)
  await label(page, '跟进内容').fill('跨页核对')
  await newRecord(page).getByRole('button', { name: '取消' }).click()
  await button(page, '保留输入并关闭').click()
  const recent = dayOffset(f.businessToday, -1)
  await jump.fill(recent)
  await page.getByRole('option', { name: recent, exact: true }).click()
  await expect(page.getByRole('listitem').filter({ hasText: recent })).toBeFocused()
  await jump.fill(oldestDay)
  await jump.press('ArrowDown')
  await jump.press('Enter')
  await expect(row).toBeFocused()
  await openRecord(page)
  await button(page, '恢复输入').click()
  await expect(label(page, '跟进内容')).toHaveValue('跨页核对')
  await newRecord(page).getByRole('button', { name: '取消' }).click()
  await button(page, '放弃修改').click()
  await row.getByRole('button', { name: `跟进操作 ${oldestDay}`, exact: true }).click()
  await page.getByRole('menuitem', { name: '编辑跟进', exact: true }).click()
  const morning = dialog(page).getByRole('checkbox', { name: '上午' })
  await morning.uncheck()
  await dialog(page).getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(morning).toBeFocused()
  await expectFieldError(morning, '请至少选择一个时间段。')
  await morning.press('Space')
  await dialog(page).getByLabel('跟进日期', { exact: true }).click()
  await expect(button(page, oldestDay)).toBeEnabled()
  await page.keyboard.press('Escape')
  await dialog(page).getByRole('button', { name: '手动输入日期', exact: true }).click()
  await dialog(page).getByLabel('跟进日期', { exact: true }).fill(f.businessToday)
  await dialog(page).getByRole('button', { name: '保存修改', exact: true }).click()
  await expect(row).toBeFocused()
  await expect(row).toContainText(f.businessToday)
  await expect(page.getByRole('list', { name: '跟进记录', exact: true }).getByRole('listitem')).toHaveCount(30)
  await row.getByRole('button', { name: `跟进操作 ${f.businessToday}`, exact: true }).click()
  await page.getByRole('menuitem', { name: '删除跟进', exact: true }).click()
  await dialog(page).getByRole('button', { name: '永久删除', exact: true }).click()
  await expect(row).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '跟进记录 (30)' })).toBeVisible()
})

test('lost-response', { tag: '@响应丢失后重载只查询原操作，重复提交不产生第二条跟进' }, async ({ page }) => {
  const f = await fixture(page)
  const ticket = await f.create()
  await page.goto(ticket.path)
  let writes = 0
  let reveal = false
  let key: string | undefined
  await page.route('**/api/service-tickets/operations/*', (route) => reveal ? route.continue() : route.fulfill({ status: 404, json: {} }))
  await page.route('**/api/service-tickets/*/follow-ups', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    writes++
    key = route.request().headers()['idempotency-key']
    expect(key).toMatch(/^[\da-f-]{36}$/)
    const result = await route.fetch()
    expect(result.ok()).toBe(true)
    await route.abort('failed')
  })
  await openRecord(page)
  await page.getByRole('radio', { name: '远程' }).check()
  await page.getByRole('checkbox', { name: '下午' }).check()
  await label(page, '跟进内容').fill('收到回执前的正文')
  await button(page, '保存跟进').evaluate((node) => {
    node.closest('form')!.requestSubmit(); node.closest('form')!.requestSubmit()
  })
  await expect(page.getByText('提交结果待确认', { exact: true })).toBeVisible()
  await expect(label(page, '跟进内容')).toHaveValue('收到回执前的正文')
  expect(writes).toBe(1)
  expect(await page.evaluate(() => sessionStorage.getItem('service-ticket:pending'))).not.toContain('收到回执前的正文')
  page.on('dialog', (prompt) => prompt.accept())
  await page.reload()
  await expect(page.getByText('提交结果待确认', { exact: true })).toBeVisible()
  await expect(button(page, '重试原请求')).toHaveCount(0)
  reveal = true
  await button(page, '查询回执').click()
  await expect(page.getByText('提交结果待确认', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: '收到回执前的正文' })).toBeVisible()
  const list = await (await page.request.get(`${ticket.api}/follow-ups`)).json() as FollowUpList
  expect(list.total).toBe(1)
  expect(writes).toBe(1)
})

test('operation-recovery', { tag: '@刷新后只有操作引用，明确终结未应用操作才重新解锁' }, async ({ page }) => {
  const f = await fixture(page)
  const ticket = await f.create()
  let operation: string | undefined
  await page.route('**/api/service-tickets/*/follow-ups', (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    operation = route.request().headers()['idempotency-key']
    return route.abort('failed')
  })
  await page.goto(ticket.path)
  await openRecord(page)
  await page.getByRole('radio', { name: '远程' }).check()
  await page.getByRole('checkbox', { name: '上午' }).check()
  await label(page, '跟进内容').fill('未传给服务端')
  await button(page, '保存跟进').click()
  await expect(page.getByText('提交结果待确认', { exact: true })).toBeVisible()
  page.on('dialog', (prompt) => prompt.accept())
  await page.reload()
  await expect(button(page, '新增工作记录')).toBeDisabled()
  await expect(button(page, '重试原请求')).toHaveCount(0)
  await button(page, '核对并结束等待').click()
  await expect(page.getByText('原操作已终结且未应用，可重新提交。')).toBeVisible()
  await openRecord(page)
  await expect(label(page, '跟进内容')).toHaveValue('')
  await expect(button(page, '保存跟进')).toBeEnabled()
  const receipt = await (await page.request.get(`${root}/operations/${operation}`)).json() as OperationReceipt
  expect(receipt.outcome).toBe('not_applied')
})
