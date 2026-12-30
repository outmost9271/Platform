import { expect, test, type Locator, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { customerOverview, expectMounted, loginAdmin, mockMember } from './helpers'

test('admin-resize', { tag: '@后台跨过最低桌面宽度后保留表单、焦点和树形下拉，宽度不足时无可操作入口' }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 560 })
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新增用户' }).click()
  const editor = page.getByRole('dialog', { name: '新增用户' })
  const name = editor.getByRole('textbox', { name: /^姓名/ })
  const notice = page.getByRole('heading', { name: '页面宽度不足' })
  const suspend = async (width: number) => {
    await page.setViewportSize({ width, height: 700 })
    await expect(notice).toBeVisible()
    await expect(notice).toBeFocused()
    await expect(page.locator('a:visible, button:visible, input:visible')).toHaveCount(0)
    await expect(page.locator('[role="dialog"]:visible, [role="listbox"]:visible')).toHaveCount(0)
    await expect(page.locator('body')).not.toHaveAttribute('data-scroll-locked', /.+/)
    await page.keyboard.press('Escape')
    await expect(notice).toBeFocused()
  }
  await expect(editor.getByRole('button', { name: /^关闭/ })).toBeVisible()
  await name.click()
  await name.fill('宽度切换验证')
  await suspend(desktopMinWidth - 1)
  await page.setViewportSize({ width: desktopMinWidth, height: 700 })
  await expect(notice).toBeHidden()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('宽度切换验证')

  const trigger = editor.getByRole('button', { name: '主属用户组', exact: true })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: '主属用户组' })
  const search = picker.getByRole('textbox', { name: '搜索用户组' })
  await search.fill('暂选查询')
  await suspend(390)
  await page.setViewportSize({ width: desktopMinWidth, height: 700 })
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('暂选查询')
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(name).toHaveValue('宽度切换验证')
  await suspend(desktopMinWidth - 1)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page).toHaveURL('/admin/users')
  await expect(notice).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(name).toHaveValue('宽度切换验证')
})

async function expectFocusHit(field: Locator) {
  await expect(field).toBeFocused()
  await expect.poll(() => field.evaluate((node) => {
    const rect = node.getBoundingClientRect()
    return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
  })).toBe(true)
}

test('contact-focus', { tag: '@矮屏联系人表单正反向 Tab 时焦点不被吸顶标题或吸底操作遮挡' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await mockMember({ page })
  const customer = { id: '11111111-1111-1111-1111-111111111111', fullName: '滚动验证客户', registrationStatus: 'normal' }
  await page.route('**/api/customers**', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/api/customers') return route.fulfill({ json: { items: [customer], total: 1, page: 1, requestToken: 'test' } })
    if (pathname.endsWith('/overview')) return route.fulfill({ json: customerOverview() })
    if (pathname.endsWith('/contacts')) return route.fulfill({ json: { items: [], total: 0, page: 1 } })
    return route.fulfill({ json: { customer, requestToken: 'test' } })
  })
  await page.goto('/customers')
  await page.getByRole('link', { name: customer.fullName }).click()
  await page.getByRole('tab', { name: /^联系人/ }).click()
  await page.getByRole('button', { name: '新增联系人' }).click()
  const dialog = page.getByRole('dialog', { name: '新增联系人' })
  const add = dialog.getByRole('button', { name: '添加电话' })
  await add.click()
  await add.focus()
  const fields = [
    dialog.getByLabel('邮箱 1', { exact: true }),
    dialog.getByRole('button', { name: '添加邮箱' }),
    dialog.getByRole('textbox', { name: '对我司态度' }),
    dialog.getByRole('textbox', { name: '备注' }),
  ]
  for (const field of [...fields, dialog.getByRole('button', { name: '取消' })]) {
    await page.keyboard.press('Tab')
    await expectFocusHit(field)
  }
  for (const field of [...fields.reverse(), add]) {
    await page.keyboard.press('Shift+Tab')
    await expectFocusHit(field)
  }
  await dialog.getByLabel('电话 1', { exact: true }).focus()
  for (const field of [
    dialog.getByLabel('职务'), dialog.getByLabel('称呼'), dialog.getByLabel('是否在职'),
    dialog.getByLabel('性别'), dialog.getByRole('textbox', { name: /^联系人姓名/ }),
  ]) {
    await page.keyboard.press('Shift+Tab')
    await expectFocusHit(field)
  }
})

async function mockTickets(page: Page) {
  const today = '2026-12-03'
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'dialog-test' } }))
  await page.route('**/api/product-lines/options**', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/service-tickets**', (route) => route.fulfill({
    json: route.request().url().includes('/options/') ? [] : { items: [], total: 0, page: 1, requestToken: 'test', businessToday: today },
  }))
}

test('scroll-lock', { tag: '@表单和叠加确认框锁定背景滚动时，主页面和工具栏宽度保持稳定' }, async ({ page }) => {
  await mockTickets(page)
  await page.goto('/reports?section=service-tickets')
  const add = page.getByRole('button', { name: '新增服务工单', exact: true })
  await expect(add).toBeEnabled()
  // 空工单列表也要覆盖背景出现纵向滚动条的情况。
  await page.locator('main').evaluate((main) => { main.style.minHeight = '150vh' })
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(page.viewportSize()!.height)
  const body = page.locator('body')
  const measure = () => page.locator('main, [data-workspace-toolbar]').evaluateAll((nodes) => nodes.flatMap((node) => {
    const { left, width } = node.getBoundingClientRect()
    return [left, width]
  }))
  const baseline = await measure()
  await add.click()
  await expect(body).toHaveAttribute('data-scroll-locked', '1')
  expect(await measure()).toEqual(baseline)
  const editor = page.getByRole('dialog', { name: '新增服务工单' })
  await editor.getByLabel('工单类型', { exact: true }).click()
  await page.getByRole('option', { name: '故障处理' }).click()
  await editor.getByRole('button', { name: '取消', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '有未保存内容' })
  await expect(body).toHaveAttribute('data-scroll-locked', '2')
  expect(await measure()).toEqual(baseline)
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(body).not.toHaveAttribute('data-scroll-locked', /.+/)
  expect(await measure()).toEqual(baseline)
})

test('ticket-escape', { tag: '@新增工单按 Escape 依次关闭下拉、请求放弃、返回编辑，保留所选类型' }, async ({ page }) => {
  await mockTickets(page)
  await page.goto('/reports?section=service-tickets')
  await page.getByRole('button', { name: '新增服务工单', exact: true }).first().click()
  const editor = page.getByRole('dialog', { name: '新增服务工单' })
  const type = editor.getByLabel('工单类型', { exact: true })
  const option = page.getByRole('option', { name: '故障处理' })
  const confirm = page.getByRole('dialog', { name: '有未保存内容' })
  await type.click()
  await option.click()
  await type.click()
  await expect(option).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(option).toBeHidden()
  await expect(confirm).toHaveCount(0)
  await expect(type).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirm.getByRole('button', { name: '继续编辑' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirm).toBeHidden()
  await expect(type).toBeFocused()
  await expect(type).toHaveValue('故障处理')
  await editor.getByRole('button', { name: /^关闭/ }).click()
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(confirm).toBeHidden()
  await expect(type).toHaveValue('故障处理')
})

test('product-line-escape', { tag: '@产品线保留专用关闭名称，删除确认替换详情且可逐层返回' }, async ({ page }) => {
  await mockTickets(page)
  await page.route('**/api/product-lines?*', (route) => route.fulfill({
    json: { items: [{ id: 'line', name: '测试产品线', description: '' }], total: 1, page: 1, requestToken: 'test' },
  }))
  await page.goto('/reports?section=service-tickets')
  await page.getByRole('button', { name: '产品线管理' }).click()
  const catalog = page.getByRole('dialog', { name: '产品线管理' })
  await catalog.getByRole('button', { name: '测试产品线' }).click()
  const record = page.getByRole('dialog', { name: '产品线', exact: true })
  const remove = record.getByRole('button', { name: '删除产品线' })
  await remove.click()
  const confirm = page.getByRole('dialog', { name: '删除产品线' })
  await expect(confirm.getByRole('button', { name: /^关闭/ })).toBeVisible()
  await expect(record).toHaveCount(0)
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(confirm).toBeHidden()
  await expect(remove).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(record).toBeHidden()
  await catalog.getByRole('button', { name: '关闭产品线窗口', exact: true }).click()
  await expect(catalog).toBeHidden()
})
