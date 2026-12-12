import { expect, test } from '@playwright/test'
import { commonBreakpoints } from '../../src/utils/breakpoints'
import { loginAdmin } from './helpers'

test('临界宽度只有一套导航，移动菜单之后的焦点直接进入可见的标签栏', async ({ page }) => {
  await page.goto('/reports')
  const menu = page.getByRole('button', { name: '打开导航菜单', exact: true })
  const sidebar = page.locator('[data-modal-workspace-sidebar]')
  const brand = page.getByRole('heading', { name: 'YIIXCRM', exact: true })
  const selected = page.getByRole('tab', { name: '日报与周报', exact: true })
  const desktop = parseFloat(commonBreakpoints.sm) * 16
  for (const width of [576, 577, 600, desktop - 1, desktop, desktop + 1, 390]) {
    await page.setViewportSize({ width, height: 560 })
    if (width < desktop) {
      await expect(menu).toBeVisible()
      await expect(sidebar).toHaveCount(0)
      await expect(page.getByRole('main').getByRole('heading', { name: 'YIIXCRM' })).toHaveCount(0)
      await menu.press('Tab')
      await expect(selected).toBeFocused()
      await expect(selected).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Shift+Tab')
      await expect(menu).toBeFocused()
      if (width === desktop - 1) {
        await menu.click()
        await expect(page.getByRole('menuitem', { name: '汇报' })).toBeVisible()
      }
    } else {
      await expect(sidebar).toBeInViewport({ ratio: 1 })
      await expect(menu).toHaveCount(0)
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(sidebar.getByRole('link', { name: '汇报' })).toHaveAttribute('aria-current', 'location')
    }
    await expect(brand).toHaveCount(1)
    await expect(brand).toBeVisible()
  }
})

for (const role of ['User', 'Admin']) {
  test(`矮屏可逐项聚焦导航并打开账号菜单：${role}`, async ({ page }) => {
    await page.route('**/api/account/profile', (route) =>
      route.fulfill({ json: { userId: 'navigation-user', userName: '导航测试', role, permissions: [] } })
    )
    await page.goto('/')
    const sidebar = page.locator('[data-modal-workspace-sidebar]')
    const account = sidebar.getByRole('button', { name: '账号菜单' })
    const links = sidebar.locator('a[href], button')
    await account.click()
    await expect(page.getByRole('menuitem', { name: '用户信息' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sidebar.getByRole('button', { name: '管理', exact: true })).toHaveCount(role === 'Admin' ? 1 : 0)
    await expect(sidebar.getByRole('link', { name: '项目管理' })).toHaveCount(role === 'Admin' ? 1 : 0)
    for (const [width, height] of [[844, 390], [1366, 480], [1366, 560]]) {
      await page.setViewportSize({ width, height })
      await expect(account).toBeInViewport({ ratio: 1 })
      await links.first().focus()
      for (const [index, entry] of (await links.all()).entries()) {
        if (index > 0) await page.keyboard.press('Tab')
        await expect(entry).toBeFocused()
        await expect(entry).toBeInViewport({ ratio: 1 })
        expect(await entry.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        })).toBe(true)
      }
      await account.click()
      await expect(page.getByRole('menuitem', { name: '登出' })).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
    }
    await page.setViewportSize({ width: 390, height: 390 })
    await page.getByRole('button', { name: '打开导航菜单' }).click()
    await expect(page.getByRole('menuitem', { name: '项目管理' })).toHaveCount(role === 'Admin' ? 1 : 0)
    await expect(page.getByRole('menuitem', { name: '用户信息' })).toBeVisible()
    await page.getByRole('menuitem', { name: '清除缓存' }).scrollIntoViewIfNeeded()
    await expect(page.getByRole('menuitem', { name: '清除缓存' })).toBeInViewport({ ratio: 1 })
  })
}

for (const path of ['/customers', '/reports', '/admin/users']) {
  test(`通用断点临界宽度、窄屏及矮屏布局：${path}`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await loginAdmin(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    for (const [name, value] of Object.entries(commonBreakpoints)) {
      expect(
        await page.evaluate(
          (name) => getComputedStyle(document.documentElement).getPropertyValue(`--mantine-breakpoint-${name}`).trim(),
          name
        )
      ).toBe(value)
    }
    const widths = [
      320,
      1079,
      1081,
      ...Object.values(commonBreakpoints).flatMap((value) => {
        const width = parseFloat(value) * 16
        return [width - 1, width + 1]
      }),
    ]
    for (const width of widths) {
      await page.setViewportSize({ width, height: 560 })
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), {
          message: `${path}:${width}px横向溢出`,
        })
        .toBeLessThanOrEqual(1)
      await expect(page.locator('#root')).not.toBeEmpty()
    }
    expect(errors).toEqual([])
  })
}
