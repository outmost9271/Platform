import { expect, test, type Page } from '@playwright/test'
import { commonBreakpoints } from '../../src/shared/theme/breakpoints'
import { loginAdmin } from './helpers'

async function expectWidthNotice(page: Page) {
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  await expect(main.getByText('请使用更宽的设备浏览本页面', { exact: true })).toBeVisible()
  await expect(main.locator('#IconWiderScreenRequired')).toBeInViewport({ ratio: 1 })
  const offsets = await main.evaluate((notice) => {
    const bounds = notice.getBoundingClientRect()
    const icon = notice.querySelector('svg')!.getBoundingClientRect()
    const heading = notice.querySelector('h1')!.getBoundingClientRect()
    const text = notice.querySelector('p')!.getBoundingClientRect()
    const centerX = bounds.left + bounds.width / 2
    return [
      ...[icon, heading, text].map((rect) => Math.abs(rect.left + rect.width / 2 - centerX)),
      Math.abs((icon.top + text.bottom - innerHeight) / 2),
    ]
  })
  expect(Math.max(...offsets), '插图和文字应作为一组居中').toBeLessThanOrEqual(1)
  await expect(page.locator('nav:visible, header:visible, a:visible, button:visible, input:visible, textarea:visible, [role=dialog]:visible')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('narrow-entry', { tag: '@首次在宽度不足的窗口访问任何入口都只显示原提示，业务不挂载、不发请求' }, async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (/^\/(api|hub)\//i.test(path)) requests.push(path)
  })
  const paths = [
    '/', '/account/login', '/account/register', '/account/recovery', '/account/verify?token=test',
    '/account/confirm', '/account/pending', '/account/reset', '/account/profile', '/reports',
    '/customers?customer=example', '/channels', '/suppliers', '/projects', '/projects/new', '/projects/example',
    '/reports?section=service-tickets', '/reports/service-tickets/example',
    '/admin/users', '/admin/settings', '/404', '/missing-page', '/ui-showcase.html', '/ui-showcase.html?view=fixture',
  ]
  const widths = [320, 390, 768, 1024, 1080, 1200, 1280, 1365]
  for (const [index, path] of paths.entries()) {
    await page.setViewportSize({ width: widths[index % widths.length], height: 560 })
    await page.goto(path)
    await expectWidthNotice(page)
    await expect(page).toHaveURL(path)
    await expect(page.locator('[data-modal-workspace-sidebar], form, [data-testid=showcase-ready]')).toHaveCount(0)
  }
  await page.reload()
  await expectWidthNotice(page)
  expect(requests).toEqual([])
  await page.setViewportSize({ width: 1366, height: 720 })
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await expect(page.getByTestId('showcase-ready')).toHaveCount(0)
  expect(new URL(page.url()).searchParams.get('from')).toBe('/ui-showcase.html?view=fixture')
})

test('restore-deep-link', { tag: '@直接打开深链接后增宽进入原页面，反复缩放不重建编辑器、不清空输入' }, async ({ page }) => {
  await loginAdmin(page)
  const url = '/projects/new'
  await page.setViewportSize({ width: 1365, height: 720 })
  await page.goto(url)
  await expectWidthNotice(page)
  await page.reload()
  await expectWidthNotice(page)
  await page.setViewportSize({ width: 1366, height: 720 })
  const field = page.getByRole('dialog', { name: '新建项目' }).getByLabel('项目名称')
  await expect(field).toBeEditable()
  await field.fill('调整窗口时保留')
  for (const width of [1365, 1080, 390]) {
    await page.setViewportSize({ width, height: 560 })
    await expectWidthNotice(page)
    await page.keyboard.press('Tab')
    await expect(field).toBeHidden()
    await page.setViewportSize({ width: 1366, height: 720 })
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('调整窗口时保留')
    await expect(page).toHaveURL(url)
    await expect(page.locator('[data-modal-workspace-sidebar]')).toHaveCount(1)
  }
})

for (const role of ['User', 'Admin']) {
  test(`short-sidebar-${role}`, { tag: `@矮窗口可逐项聚焦侧栏并打开账号菜单：${role}` }, async ({ page }) => {
    await page.route('**/api/account/profile', (route) =>
      route.fulfill({ json: { userId: 'navigation-user', userName: '导航测试', role, permissions: [] } })
    )
    await page.goto('/reports')
    const sidebar = page.locator('[data-modal-workspace-sidebar]')
    const account = sidebar.getByRole('button', { name: '账号菜单' })
    const links = sidebar.locator('a[href], button')
    await account.click()
    await expect(page.getByRole('menuitem', { name: '用户信息' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sidebar.getByRole('button', { name: '管理', exact: true })).toHaveCount(role === 'Admin' ? 1 : 0)
    await expect(sidebar.getByRole('link', { name: '往来单位' })).toHaveCount(1)
    await expect(sidebar.locator('a[href="/channels"]')).toHaveCount(0)
    await expect(sidebar.getByRole('link', { name: '项目管理' })).toHaveCount(role === 'Admin' ? 1 : 0)
    await expect(sidebar.getByRole('link', { name: '市场计划' })).toHaveCount(1)
    for (const [width, height] of [[1366, 390], [1366, 480], [1366, 560]]) {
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
  })
}

for (const path of ['/customers', '/channels', '/suppliers', '/reports', '/admin/users', '/projects', '/reports?section=service-tickets']) {
  test(`desktop-${path.slice(1).replace(/\W+/g, '-')}`, { tag: `@桌面临界宽度和常用分辨率：${path}` }, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await loginAdmin(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    for (const [name, value] of Object.entries(commonBreakpoints)) {
      expect(await page.evaluate((key) => getComputedStyle(document.documentElement)
        .getPropertyValue(`--mantine-breakpoint-${key}`).trim(), name)).toBe(value)
    }
    await page.setViewportSize({ width: 1365, height: 768 })
    await expectWidthNotice(page)
    for (const [width, height] of [[1366, 768], [1367, 560], [1407, 900], [1409, 900], [1440, 900], [1920, 1080], [2560, 1440]]) {
      await page.setViewportSize({ width, height })
      await expect(page.locator('[data-modal-workspace-sidebar]')).toHaveCSS('width', '65px')
      await expect(page.getByRole('button', { name: '打开导航菜单' })).toHaveCount(0)
      await expect(page.getByRole('main')).toBeVisible()
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), {
        message: `${path}:${width}px横向溢出`,
      }).toBeLessThanOrEqual(1)
    }
    expect(errors).toEqual([])
  })
}
