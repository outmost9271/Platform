import { expect, test, type Page } from '@playwright/test'

const sidebar = (page: Page) => page.locator('[data-modal-workspace-sidebar]')
async function recheck(page: Page) {
  // Move beyond SWR's just-completed request dedupe window before simulating reconnect.
  await page.clock.fastForward(3000)
  await page.evaluate(() => { window.dispatchEvent(new Event('online')) })
}
const admin = { userId: 'admin-a', userName: '最初的管理员', role: 'Admin', avatar: '/old-avatar.png' }

test('guest-entry', { tag: '@匿名直达站内页面只进入登录，不挂载侧栏或请求业务数据' }, async ({ page }) => {
  const business: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname.toLowerCase()
    if (/^\/(api|hub)\//.test(path) && !['/api/config', '/api/captcha', '/api/account/profile'].includes(path)) {
      business.push(path)
    }
  })
  for (const path of ['/', '/reports', '/customers?customer=123&tab=contacts#record', '/admin/users',
    '/account/profile', '/missing-page', '/ui-showcase.html?view=fixture', '/ui-showcase.html']) {
    await page.goto(path)
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    const url = new URL(page.url())
    expect(url.pathname).toBe('/account/login')
    expect(url.searchParams.get('from')).toBe(['/', '/reports', '/missing-page'].includes(path) ? null : path)
    await expect(sidebar(page)).toHaveCount(0)
    await expect(page.locator('[role=tablist], [data-testid=showcase-ready]')).toHaveCount(0)
  }
  expect(business).toEqual([])
})

test('identity-retry', { tag: '@身份未定或复核失败时不挂载工作台，重试后可恢复' }, async ({ page }) => {
  await page.clock.install()
  const initial = Promise.withResolvers<void>()
  let status = 200
  await page.route('**/api/account/profile', async (route) => {
    await initial.promise
    await route.fulfill({ status, json: status === 200 ? admin : {} })
  })
  await page.route('**/api/admin/roles/permissions', (route) => route.fulfill({ json: ['projects.access', 'projects.approve'] }))
  await page.goto('/admin/permissions')
  const nav = sidebar(page)
  const group = nav.getByRole('link', { name: '用户与组织' })
  const unexpectedItems = nav.locator('a[href="/customers"], a[href^="/admin/"], [data-admin-toggle], img[src="/old-avatar.png"]')
  const heading = page.getByRole('tab', { name: '权限目录', exact: true })
  try {
    await expect(page.locator('[aria-busy=true]')).toBeVisible()
    await expect(nav).toHaveCount(0)
    await expect(heading).toHaveCount(0)
  } finally {
    initial.resolve()
  }
  await expect(group).toHaveAttribute('aria-current', 'location')
  await expect(heading).toBeVisible()
  status = 503
  await recheck(page)
  const retry = page.getByRole('main').getByRole('button', { name: '重试' })
  await expect(retry).toBeVisible()
  await expect(heading).toHaveCount(0)
  await expect(unexpectedItems).toHaveCount(0)
  status = 200
  await retry.click()
  await expect(heading).toBeVisible()
  await expect(group).toHaveAttribute('aria-current', 'location')
})

for (const status of [401, 403]) {
  test(`profile-${status}`, { tag: `@资料接口 ${status} 撤下旧身份和授权，但保留同账号工单回执引用` }, async ({ page }) => {
    await page.clock.install()
    let expired = false
    await page.route('**/api/account/profile', (route) =>
      route.fulfill(expired ? { status, json: {} } : { json: admin })
    )
    await page.route((url) => url.pathname === '/api/service-tickets', (route) => route.fulfill({
      json: { items: [], total: 0, page: 1, pageSize: 30, requestToken: 'fixture', businessToday: '2026-12-11' },
    }))
    await page.goto('/reports?section=service-tickets')
    const create = page.getByRole('button', { name: '新增服务工单', exact: true })
    await expect(create).toBeEnabled()
    await expect(sidebar(page).getByRole('link', { name: '项目管理' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('platform-navigation-history'))).toContain('/reports')
    await page.evaluate(() => sessionStorage.setItem('service-ticket:pending', JSON.stringify({ owner: 'admin-a', items: [] })))
    expired = true
    await recheck(page)
    await expect(create).toHaveCount(0)
    await expect(sidebar(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    await expect(page).toHaveURL(`/account/login?from=${encodeURIComponent('/reports?section=service-tickets')}`)
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('platform-navigation-history'))).toBeNull()
    expect(await page.evaluate(() => sessionStorage.getItem('service-ticket:pending'))).toContain('admin-a')
  })
}

test('logout', { tag: '@账号菜单只登出一次并返回登录页，清理回执而不删除品牌和主题偏好' }, async ({ page }) => {
  let exits = 0
  await page.route('**/api/account/profile', (route) =>
    route.fulfill(exits ? { status: 401, json: {} } : { json: admin })
  )
  await page.route('**/api/account/logout', (route) => {
    exits++
    return route.fulfill({ status: 200 })
  })
  await page.route('**/api/config', (route) => route.fulfill({ json: { title: '会话测试' } }))
  await page.goto('/reports')
  await expect(page).toHaveTitle('日报 - 会话测试')
  await expect(sidebar(page).locator('[data-admin-toggle]')).toBeVisible()
  await page.evaluate(() => {
    sessionStorage.setItem('service-ticket:pending', JSON.stringify({ owner: 'admin-a', items: [] }))
    localStorage.setItem('custom-theme', 'brand')
  })
  await sidebar(page).getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '登出' }).click()
  await expect(page).toHaveURL('/account/login')
  await expect(page).toHaveTitle('登录 - 会话测试')
  await expect(page.getByRole('link', { name: '会话测试 · 汇报', exact: true })).toHaveCount(0)
  await expect(sidebar(page)).toHaveCount(0)
  expect(exits).toBe(1)
  expect(await page.evaluate(() => [sessionStorage.getItem('service-ticket:pending'),
    sessionStorage.getItem('platform-navigation-history'), localStorage.getItem('custom-theme')])).toEqual([null, null, 'brand'])
})

test('brand-cache', { tag: '@已确认的本地品牌在配置暂时不可用时仍用于页面标题和侧栏' }, async ({ page }) => {
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: admin }))
  await page.addInitScript(() => localStorage.setItem('client-config', JSON.stringify({ title: '上次的品牌' })))
  await page.route('**/api/config', (route) => route.fulfill({ status: 503, json: {} }))
  await page.goto('/reports')
  await expect(page).toHaveTitle('日报 - 上次的品牌')
  await expect(sidebar(page).getByRole('link', { name: '上次的品牌 · 汇报', exact: true })).toHaveAttribute('href', '/reports')
})
