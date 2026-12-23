import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { customerOverview } from './helpers'

test('showcase-readonly', { tag: '@展示页只渲染组件，读取业务选项和列表，表单不会写入' }, async ({ page }) => {
  const writes: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') && request.method() !== 'GET') writes.push(`${request.method()} ${path}`)
  })
  await page.route('**/api/service-tickets/options/customers**', (route) =>
    route.fulfill({ json: [{ id: 'customer', name: '接口返回的客户' }] })
  )
  await page.route('**/api/customers?*', (route) => route.fulfill({ json: {
    items: [{ id: 'customer', fullName: '客户列表接口数据', registrationStatus: 'revoked' }], total: 1, page: 1,
  } }))
  await page.route('**/api/customers/customer/contacts', (route) => route.fulfill({ json: {
    items: [{ id: 'contact', customerId: 'customer', name: '联系人接口数据', phones: ['13800138000'], emails: [],
      position: null, salutation: null, gender: null, isEmployed: null, attitude: null, notes: null }], total: 1, page: 1,
  } }))
  await page.goto('/ui-showcase.html?theme=dark')
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark')
  await expect(page.getByRole('combobox', { name: '工具栏筛选', exact: true })).toBeVisible()
  const multi = page.getByRole('combobox', { name: '表单多选', exact: true })
  await multi.fill('列表接口')
  const match = page.getByRole('option', { name: '客户列表接口数据', exact: true })
  await match.click()
  await expect(match).toHaveAttribute('data-checked', 'true')
  await expect(match.locator('svg')).toBeVisible()
  await multi.press('Escape')
  const remove = page.getByRole('button', { name: '移除「客户列表接口数据」' })
  await expect(remove).toBeVisible()
  await page.getByRole('button', { name: '清除选择', exact: true }).press('Enter')
  await expect(remove).toHaveCount(0)
  const longLabel = '用于检查长选项是否换行并且保留右侧图标空间的一条自定义展示文本'
  await page.getByRole('textbox', { name: '自填长选项（仅演示）', exact: true }).fill(longLabel)
  await page.getByRole('combobox', { name: '长选项与换行', exact: true }).click()
  await expect(page.getByRole('option', { name: longLabel, exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('客户名称', { exact: true }).click()
  await expect(page.getByRole('option', { name: '接口返回的客户' })).toBeVisible()
  const categories = page.getByRole('navigation', { name: '组件分类' })
  await categories.getByRole('link', { name: '列表与分页', exact: true }).click()
  await expect(page.getByRole('list', { name: '客户记录' })).toBeVisible()
  const customer = page.getByRole('listitem').filter({ hasText: '客户列表接口数据' })
  await expect(customer).toContainText('吊销')
  await customer.getByRole('link', { name: '客户列表接口数据' }).click()
  await expect(page.getByRole('heading', { name: '客户列表接口数据' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '联系人接口数据' }).click()
  const contact = page.getByRole('dialog', { name: '联系人接口数据' })
  await expect(contact).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(contact).toBeHidden()
  await page.getByRole('link', { name: '返回客户列表' }).click()
  await expect(customer).toBeVisible()
  await categories.getByRole('link', { name: '表单与弹窗', exact: true }).click()
  await page.getByRole('button', { name: '打开表单弹窗' }).click()
  const calendarDialog = page.getByRole('dialog', { name: '表单日期浮层' })
  await calendarDialog.getByLabel('弹窗表单日期').click()
  await expect(page.locator('[data-dates-dropdown]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(calendarDialog).toBeVisible()
  await expect(page.locator('[data-dates-dropdown]')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(calendarDialog).toBeHidden()
  await page.getByRole('button', { name: '打开演示表单' }).click()
  const dialog = page.getByRole('dialog', { name: '通用表单演示' })
  const title = dialog.getByRole('textbox', { name: /示例标题/ })
  await title.fill('只供演示')
  await page.setViewportSize({ width: desktopMinWidth - 1, height: 720 })
  await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  await expect(dialog).toBeHidden()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await expect(title).toHaveValue('只供演示')
  await expect(title).toBeFocused()
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('表单校验通过，未保存业务数据。')
  await page.getByRole('combobox', { name: '表单演示状态', exact: true }).click()
  await page.getByRole('option', { name: '保存失败', exact: true }).click()
  const inlineForm = page.getByRole('form', { name: '通用表单演示' })
  await inlineForm.getByRole('textbox', { name: /示例标题/ }).fill('失败时保留的标题')
  await inlineForm.getByRole('button', { name: '保存', exact: true }).click()
  await expect(inlineForm.getByRole('alert')).toContainText('保留已填写内容')
  await expect(inlineForm.getByRole('textbox', { name: /示例标题/ })).toHaveValue('失败时保留的标题')
  await categories.getByRole('link', { name: '加载、空态与错误', exact: true }).click()
  await page.getByRole('button', { name: '查看加载失败' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('status')).toBeVisible()
  expect(writes).toEqual([])
  await expect(page.locator('iframe')).toHaveCount(0)
})

for (const theme of ['light', 'dark', 'custom'] as const) {
  test(`shared-controls-${theme}`, { tag: `@共享下拉和客户状态跨页面一致：${theme}` }, async ({ page }) => {
    await page.addInitScript((theme) => {
      localStorage.setItem('mantine-color-scheme-value', theme === 'dark' ? 'dark' : 'light')
      localStorage.setItem('custom-theme', theme === 'custom' ? '#6655CC' : 'brand')
    }, theme)
    const customer = {
      id: 'status-customer',
      fullName: '状态一致性客户',
      shortName: null,
      registrationStatus: 'abnormal',
    }
    await page.route('**/api/customers**', (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname.endsWith('/overview')) return route.fulfill({ json: customerOverview() })
      if (pathname.endsWith('/contacts')) return route.fulfill({ json: { items: [], total: 0, page: 1 } })
      if (pathname === '/api/customers') return route.fulfill({ json: { items: [customer], total: 31, page: 1, requestToken: 'token' } })
      return route.fulfill({ json: { customer, requestToken: 'token' } })
    })
    await page.goto('/customers')
    const row = page.getByRole('listitem').filter({ hasText: customer.fullName })
    const listColor = await row.locator('.mantine-Badge-root').evaluate((node) => getComputedStyle(node).color)
    await expect(page.locator('.mantine-Pagination-root')).toBeVisible()
    await row.getByRole('link').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const basic = page.getByRole('region', { name: '基础信息', exact: true })
    await expect(basic.locator('.mantine-Badge-root')).toHaveCSS('color', listColor)
    await basic.getByRole('button', { name: '编辑基础信息' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
    const status = dialog.getByRole('combobox', { name: '状态' })
    for (const field of [dialog.getByRole('textbox', { name: '客户名称' }), status]) {
      await expect(field).toHaveCSS('height', '36px')
      await expect(field).toHaveCSS('border-radius', '8px')
    }
    await expect(status).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)')
    await status.click()
    const option = page.getByRole('option', { name: '正常', exact: true })
    const layout = await option.evaluate((node) => {
      const label = node.firstElementChild!.getBoundingClientRect()
      const slot = node.lastElementChild!.getBoundingClientRect()
      return { width: slot.width, gap: slot.left - label.right, right: slot.right }
    })
    expect(layout.width).toBeCloseTo(16)
    expect(layout.gap).toBeGreaterThanOrEqual(8)
    const check = page.getByRole('option', { name: '经营异常', exact: true }).locator(':scope > svg')
    await expect(check).toBeVisible()
    expect(await check.evaluate((node) => node.getBoundingClientRect().right)).toBeCloseTo(layout.right, 0)
    await option.click()
    await expect(status).toHaveValue('正常')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' })
    await discard.getByRole('button', { name: '放弃修改', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(basic.locator('.mantine-Badge-root')).toHaveText('经营异常')
    await expect(basic.locator('.mantine-Badge-root')).toHaveCSS('color', listColor)
  })
}

test('calendar-levels', { tag: '@日历内切换层级不提交，普通日期没有预设栏或外置翻页' }, async ({ page }) => {
  await page.goto('/ui-showcase.html?view=fixture&case=calendars&state=field')
  const date = page.getByRole('button', { name: '示例日期', exact: true })
  const popup = page.locator('[data-dates-dropdown]')
  const status = page.getByRole('status')
  await expect(date).toBeVisible()
  await expect(page.getByRole('button', { name: /上个月|下个月|上一年|下一年/ })).toHaveCount(0)
  await date.press('Enter')
  await expect(popup).toBeVisible()
  await expect(popup.locator('[data-preset]')).toHaveCount(0)
  await popup.locator('[data-level-control]').press('Enter')
  await expect(status).toHaveText('2026-12-08')
  await popup.getByRole('button', { name: '12月', exact: true }).click()
  await popup.getByRole('button', { name: '2026-12-07', exact: true }).press('Enter')
  await expect(popup).toBeHidden()
  await expect(status).toHaveText('2026-12-07')
  await expect(date).toBeFocused()
})

test('long-priority', { tag: '@长问题等级选项单行展示，保留等级徽标和右侧对勾' }, async ({ page }) => {
  const label = 'P1-产品关键功能不可用，但无业务影响，长选项仍需完整单行展示'
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'showcase-test-user' } }))
  await page.route('**/api/service-tickets**', (route) => {
    const path = new URL(route.request().url()).pathname
    return route.fulfill({
      json: path.endsWith('/problem-levels')
        ? [{ value: 'p1_key_function', label, priority: 'P1', groupLabel: 'P1' }]
        : path.includes('/options/')
          ? []
          : { items: [], total: 0, page: 1, requestToken: 'token', businessToday: '2026-12-11' },
    })
  })
  await page.goto('/reports?section=service-tickets')
  await page.getByRole('button', { name: '新增服务工单', exact: true }).first().click()
  const modal = page.getByRole('dialog', { name: '新增服务工单', exact: true })
  const type = modal.getByLabel('工单类型', { exact: true })
  await expect(type).toHaveValue('')
  const field = modal.getByLabel('问题类型', { exact: true })
  await expect(field).toHaveCount(0)
  await type.click()
  await page.getByRole('option', { name: '故障处理', exact: true }).click()
  await field.click()
  const option = page.getByRole('option', { name: /^P1\s*产品关键功能不可用/ })
  await expect(option.locator('.mantine-Badge-root')).toHaveText('P1')
  await expect(option.getByText(label.slice(3))).toHaveCSS('white-space', 'nowrap')
  const popup = page.getByRole('listbox')
  expect((await popup.boundingBox())!.width).toBeGreaterThan((await field.boundingBox())!.width)
  expect(await popup.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  const widths = await option.evaluate((node) => [...node.children].map((child) => child.getBoundingClientRect().width))
  expect(widths[0]).toBeGreaterThan(80)
  expect(widths[1]).toBeCloseTo(16)
  await option.click()
  await field.click()
  await expect(option.locator('svg')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(modal).toBeVisible()
})
