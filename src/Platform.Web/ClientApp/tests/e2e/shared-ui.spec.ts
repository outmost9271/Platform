import { expect, test } from '@playwright/test'
import { customerOverview } from './helpers'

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
      const last = node.lastElementChild!
      return { width: last.getBoundingClientRect().width, columns: getComputedStyle(node).gridTemplateColumns }
    })
    expect(layout.width).toBeCloseTo(16)
    expect(layout.columns.split(' ')).toHaveLength(2)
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
