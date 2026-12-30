import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectMounted, loginAdmin } from './helpers'

test('login-cookie', { tag: '@内置管理员登录生成正确的 Cookie，用户详情不可停用或删除自己' }, async ({ page }) => {
  await loginAdmin(page)
  const cookies = await page.context().cookies()
  expect(cookies.some((cookie) => cookie.name === 'Platform_Token')).toBeTruthy()

  await expectMounted(page, '/admin/users')
  const identity = /^小沙鳄Crocodile\s*（xiaoshae）$/
  await page.getByRole('cell', { name: identity }).getByRole('button', { name: identity }).click()
  const details = page.getByRole('dialog', { name: identity })
  await expect(details.getByRole('switch', { name: '激活' })).toBeDisabled()
  await expect(details.getByRole('button', { name: '删除', exact: true })).toBeDisabled()
})

test('sidebar-groups', { tag: '@侧栏在公共导航与后台分组之间切换，并显示语言提示' }, async ({ page }) => {
  await loginAdmin(page)
  const sidebar = page.locator('[data-modal-workspace-sidebar]')
  const manage = sidebar.getByRole('button', { name: '管理', exact: true })
  const language = sidebar.getByRole('button', { name: '切换页面语言' })
  await language.hover()
  await expect(page.getByRole('tooltip', { name: '切换页面语言' })).toBeVisible()
  await language.click()
  await expect(page.getByRole('menuitem', { name: /简体中文/ })).toBeVisible()
  await page.keyboard.press('Escape')
  expect((await manage.boundingBox())!.y).toBeLessThan((await language.boundingBox())!.y)

  await manage.click()
  await expect(page).toHaveURL(/\/admin\/users$/)
  const organization = sidebar.getByRole('link', { name: '用户与组织' })
  const system = sidebar.getByRole('link', { name: '系统管理' })
  await expect(organization).toHaveAttribute('aria-current', 'location')
  const heading = page.getByRole('main').getByRole('heading', { level: 1 })
  await expect(heading).toHaveText('用户与组织')
  await expect(page.getByRole('tab')).toHaveText(['用户管理', '角色管理', '权限目录', '绩效组'])
  await expect(page.getByRole('heading', { name: '用户管理', exact: true })).toBeHidden()
  await system.hover()
  await expect(page.getByRole('tooltip', { name: '系统管理' })).toBeVisible()
  await system.click()
  await expect(page).toHaveURL(/\/admin\/logs$/)
  await expect(system).toHaveAttribute('aria-current', 'location')
  await expect(heading).toHaveText('系统管理')
  await expect(page.getByRole('tab')).toHaveText(['系统日志', '系统设置', '往来同步'])
  await page.getByRole('tab', { name: '系统设置' }).click()
  await expect(page).toHaveURL(/\/admin\/settings$/)
  await page.reload()
  await expect(system).toHaveAttribute('aria-current', 'location')
  await manage.click()
  await expect(page).toHaveURL('/reports')
  await expect(system).toHaveCount(0)
})

test('sidebar-history', { tag: '@管理切换保留两侧的最近页面，并复用侧栏' }, async ({ page }) => {
  await loginAdmin(page)
  const publicPage = '/reports?section=service-tickets#summary'
  await page.goto(publicPage)
  const sidebar = page.locator('[data-modal-workspace-sidebar]')
  const manage = sidebar.getByRole('button', { name: '管理', exact: true })
  const originalSidebar = await sidebar.elementHandle()
  await manage.click()
  await expect(page).toHaveURL(/\/admin\/users$/)
  const navigation = (await sidebar.boundingBox())!
  const group = (await sidebar.getByRole('link', { name: '用户与组织' }).boundingBox())!
  const heading = (await page.getByRole('heading', { name: '用户与组织', level: 1 }).boundingBox())!
  expect(group.width).toBeCloseTo(40)
  expect(Math.abs(group.y + group.height / 2 - navigation.y - navigation.height / 2)).toBeLessThan(
    navigation.height / 4
  )
  expect(heading.x).toBeGreaterThan(navigation.x + navigation.width + 20)
  await page.getByRole('tab', { name: '权限目录' }).click()
  await sidebar.getByRole('link', { name: '系统管理' }).click()
  await page.getByRole('tab', { name: '系统设置' }).click()
  await manage.click()
  await expect(page).toHaveURL(publicPage)
  expect(await originalSidebar!.evaluate((element) => element.isConnected)).toBe(true)

  await page.reload()
  await manage.click()
  await expect(page).toHaveURL(/\/admin\/settings$/)
  await sidebar.getByRole('link', { name: '用户与组织' }).click()
  await expect(page).toHaveURL(/\/admin\/permissions$/)

  await loginAdmin(page)
  await manage.click()
  await expect(page).toHaveURL(/\/admin\/users$/)
})

test('user-toolbar', { tag: '@用户管理同排搜索、状态和刷新在桌面及宽屏临界范围内对齐' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const search = page.getByRole('textbox', { name: '搜索姓名、用户名、邮箱、手机号或职位' })
  const status = page.getByRole('combobox', { name: '全部状态' })
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  for (const width of [1440, desktopMinWidth]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(search).toBeVisible()
    const y = (await search.boundingBox())!.y
    for (const control of [search, status, refresh]) {
      await expect(control).toHaveCSS('height', '40px')
      await expect(control).toHaveCSS('border-radius', '8px')
      expect(Math.abs((await control.boundingBox())!.y - y)).toBeLessThan(1)
    }
  }
})

test('settings-fields', { tag: '@系统设置文本与文件字段对齐，不随帮助文字和长文件名改变' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/settings')
  const name = page.getByRole('textbox', { name: '平台名称', exact: true })
  const logo = page.getByRole('button', { name: '平台 Logo', exact: true })
  const checkRow = async () => {
    await expect(name).toBeVisible()
    const y = (await name.boundingBox())!.y
    for (const field of [name, logo]) {
      await expect(field).toHaveCSS('height', '36px')
      await expect(field).toHaveCSS('border-radius', '8px')
      expect(Math.abs((await field.boundingBox())!.y - y)).toBeLessThan(1)
    }
  }
  await checkRow()
  await page.getByText('用于页面标题和系统展示', { exact: true }).evaluate((description) => {
    description.textContent = '用于页面标题和系统展示。'.repeat(12)
  })
  await checkRow()
  await name.focus()
  await page.keyboard.press('Tab')
  await expect(logo).toBeFocused()
  const filename = `logo-${'long-name-'.repeat(12)}.png`
  await page.locator('input[type="file"]').setInputFiles({
    name: filename,
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/6X/e1sAAAAASUVORK5CYII=', 'base64'),
  })
  await expect(logo).toContainText(filename)
  await checkRow()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await checkRow()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.locator('main .mantine-ColorSwatch-root').last()).toBeInViewport({ ratio: 1 })
})

test('expired-session', { tag: '@登录失效后清除本标签页的导航记忆' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/admin/settings')
  const readHistory = () => page.evaluate(() => sessionStorage.getItem('platform-navigation-history'))
  await expect.poll(readHistory).toContain('/admin/settings')
  // A pending authenticated settings response can renew the cookie after it is cleared.
  await expect(page.getByLabel('平台名称', { exact: true })).toBeVisible()
  await page.context().clearCookies()
  await page.reload()
  await expect(page).toHaveURL(/\/account\/login\?from=/)
  await expect.poll(readHistory).toBeNull()
})

test('non-admin-access', { tag: '@普通用户直达后台不订阅管理接口和实时日志' }, async ({ page }) => {
  const reads: string[] = []
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: {
    role: 'User', userId: 'ordinary', userName: 'ordinary', permissions: [],
  } }))
  await page.route(/\/(?:api|hub)\/admin\//, (route) => {
    reads.push(new URL(route.request().url()).pathname)
    return route.fulfill({ status: 403 })
  })
  for (const path of ['roles', 'permissions', 'logs', 'settings', 'users']) {
    await page.goto(`/admin/${path}`)
    await expect(page).toHaveURL(/\/404$/)
    expect(reads).toEqual([])
  }
})

test('slow-user-list', { tag: '@用户管理在慢请求和重复切换时不覆盖页面或移除已加载列表' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/roles')
  const sidebar = await page.locator('[data-modal-workspace-sidebar]').elementHandle()
  let release!: () => void
  let held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/api\/admin\/(?:departments\/tree|users)(?:\?|$)/, async (route) => {
    await held
    await route.continue()
  })
  await page.evaluate(() => {
    document.body.dataset.observedPageOverlays = '0'
    document.body.dataset.observedFalseZero = '0'
    new MutationObserver((mutations) => {
      if (/共\s*0\s*名用户/.test(document.querySelector('main')!.textContent ?? '')) {
        document.body.dataset.observedFalseZero = '1'
      }
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue
          if (node.matches('.mantine-LoadingOverlay-root') || node.querySelector('.mantine-LoadingOverlay-root')) {
            document.body.dataset.observedPageOverlays = '1'
          }
        }
      }
    }).observe(document.querySelector('main')!, { childList: true, subtree: true })
  })
  const user = page.getByRole('cell', { name: /^小沙鳄Crocodile\s*（xiaoshae）$/ })
  try {
    await page.getByRole('tab', { name: '用户管理' }).click()
    await expect(page.getByRole('tabpanel', { name: '用户管理', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: '权限目录' })).toBeEnabled()
    await expect(page.locator('table [aria-busy="true"]')).toBeVisible()
    await expect(page.locator('table .mantine-Loader-root')).toBeVisible()
    await expect(page.locator('main .mantine-Loader-root')).toHaveCount(1)
    await expect(page.locator('thead')).toContainText('主属用户组')
    const stats = page.getByRole('status').filter({ hasText: /共\s*\d+\s*名用户/ })
    await expect(stats).toHaveCount(0)
    await expect(page.getByText('当前范围内暂无用户')).toHaveCount(0)
    release()
    await expect(user).toBeVisible()
    await expect(stats).toHaveText(/共\s*[1-9]\d*\s*名用户/)
    held = new Promise<void>((resolve) => {
      release = resolve
    })
    for (const tab of ['权限目录', '角色管理', '权限目录']) {
      await page.getByRole('tab', { name: tab }).click()
      await page.getByRole('tab', { name: '用户管理' }).click()
      await expect(user).toBeVisible()
      await expect(stats).toHaveText(/共\s*[1-9]\d*\s*名用户/)
      expect(await sidebar!.evaluate((node) => node.isConnected)).toBe(true)
    }
    await expect(page.locator('body')).toHaveAttribute('data-observed-false-zero', '0')
    await expect(page.locator('body')).toHaveAttribute('data-observed-page-overlays', '0')
  } finally {
    release()
  }
})

test('group-owner-heading', { tag: '@用户范围标题只在用户组有负责人时显示姓名' }, async ({ page }) => {
  await loginAdmin(page)
  const request = page.context().request
  const profile = await request.get('/api/account/profile')
  expect(profile.ok()).toBeTruthy()
  const { userId, realName, userName } = await profile.json()
  const name = `负责人用户组 ${Date.now()}`
  const created = await request.post('/api/admin/departments', { data: { name, leaderId: userId } })
  expect(created.ok()).toBeTruthy()
  const { id } = await created.json()
  try {
    await expectMounted(page, '/admin/users')
    const header = page.locator('header').filter({ has: page.locator('#employee-scope-heading') })
    await expect(header.getByRole('heading', { name: '全部用户' })).toBeVisible()
    await expect(header.locator('p')).toHaveCount(0)
    const height = (await header.boundingBox())!.height
    await page.getByRole('button', { name: '未分配', exact: true }).click()
    await expect(header.getByRole('heading', { name: '未分配' })).toBeVisible()
    await expect(header.locator('p')).toHaveCount(0)
    await page.getByText(name, { exact: true }).click()
    await expect(header.getByRole('heading', { name })).toBeVisible()
    await expect(header.locator('p')).toHaveText(`${realName} (${userName})`)
    expect((await header.boundingBox())!.height).toBeCloseTo(height, 0)
  } finally {
    await request.delete(`/api/admin/departments/${id}`)
  }
})

test('role-root-pending', { tag: '@角色根组未就绪时只在表内反馈，不能提前新建角色或角色组' }, async ({ page }) => {
  await loginAdmin(page)
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/admin/role-groups', async (route) => {
    await gate.promise
    await route.fulfill({ json: [{ id: 'root', name: '顶层', parentId: null }] })
  })
  await page.route('**/api/admin/roles', (route) => route.fulfill({ json: [] }))
  await page.goto('/admin/roles')
  const create = page.getByRole('button', { name: '新建角色', exact: true })
  try {
    await expect(page.locator('table [aria-busy="true"]')).toBeVisible()
    await expect(page.locator('main .mantine-Skeleton-root')).toHaveCount(0)
    await expect(create).toBeDisabled()
    await expect(page.locator('button[aria-label="新建角色组"]:enabled')).toHaveCount(0)
    await expect(page.getByText('没有匹配的角色组')).toHaveCount(0)
    await expect(page.getByText('暂无业务角色')).toHaveCount(0)
  } finally {
    gate.resolve()
  }
  await expect(create).toBeEnabled()
  await expect(page.getByRole('button', { name: '新建角色组' })).toBeEnabled()
  await expect(page.getByText('暂无业务角色')).toBeVisible()
})

test('permission-retry', { tag: '@权限目录失败后保留表头和筛选，重试成功后按原词筛选' }, async ({ page }) => {
  await loginAdmin(page)
  await page.route('**/api/admin/roles/permissions', (route) => route.fulfill({ json: ['projects.access', 'projects.approve'] }))
  await page.route('**/api/admin/roles/permissions', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto('/admin/permissions')
  const table = page.getByRole('table')
  await expect(table.getByRole('alert')).toContainText('权限目录加载失败')
  await expect(table.locator('thead')).toContainText('权限码')
  await expect(page.getByText('暂无内置权限')).toHaveCount(0)
  const search = page.getByRole('textbox', { name: '搜索权限名称、权限码或模块' })
  await search.fill('报价审批')
  await table.getByRole('button', { name: '重试' }).click()
  await expect(search).toHaveValue('报价审批')
  await expect(table.getByText('projects.approve')).toBeVisible()
  await expect(table.getByText('projects.access')).toHaveCount(0)
  await expect(table.getByRole('alert')).toHaveCount(0)
})

test('permission-cache', { tag: '@权限目录回访失败保留同键记录，权限撤销后不得再显示缓存' }, async ({ page }) => {
  await loginAdmin(page)
  await page.clock.install()
  let status = 200
  await page.route('**/api/admin/roles/permissions', (route) =>
    route.fulfill({ status, json: status === 200 ? ['projects.approve'] : { status } }))
  await page.goto('/admin/permissions')
  const table = page.getByRole('table')
  const code = table.getByText('projects.approve')
  await expect(code).toBeVisible()
  await page.getByRole('tab', { name: '用户管理' }).click()
  await expect(page.getByRole('tabpanel', { name: '用户管理', exact: true })).toBeVisible()
  await page.clock.fastForward(3000)
  status = 503
  await page.getByRole('tab', { name: '权限目录' }).click()
  const retry = table.getByRole('button', { name: '重试' })
  await expect(retry).toBeVisible()
  await expect(code).toBeVisible()
  for (status of [403, 503]) {
    const response = page.waitForResponse((r) => r.url().endsWith('/api/admin/roles/permissions') && r.status() === status)
    await retry.click()
    await response
    await expect(retry).toBeEnabled()
    await expect(code).toHaveCount(0)
    await expect(page.getByText('共 1 项权限')).toHaveCount(0)
  }
})

test('permission-search', { tag: '@管理员可以查看和搜索内置权限目录' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.getByRole('tab', { name: '权限目录' }).click()
  await expect(page).toHaveURL(/\/admin\/permissions$/)
  const table = page.getByRole('table')
  const response = await page.context().request.get('/api/admin/roles/permissions')
  expect(response.ok()).toBeTruthy()
  const codes: string[] = await response.json()
  expect(codes.toSorted()).toEqual(['channels.access', 'performance.access', 'projects.access', 'projects.approve', 'salesOrders.access', 'suppliers.access'])
  await expect(page.getByText('共 6 项权限', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '权限目录', exact: true })).toBeHidden()
  await expect(table.getByRole('cell', { name: '渠道管理访问与维护' })).toBeVisible()
  await expect(table.getByRole('cell', { name: '供应商管理访问与维护' })).toBeVisible()
  await expect(table.getByRole('cell', { name: '绩效管理访问权限' })).toBeVisible()
  await expect(table.getByRole('cell', { name: '查看销售订单' })).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(codes.length)
  await expect(table.getByRole('columnheader', { name: '操作' })).toHaveCount(0)
  await expect(table.getByRole('button')).toHaveCount(0)
  for (const code of codes) await expect(table.getByRole('cell', { name: code, exact: true })).toBeVisible()

  const search = page.getByRole('textbox', { name: '搜索权限名称、权限码或模块' })
  await search.fill('报价审批')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.getByRole('cell', { name: 'projects.approve', exact: true })).toBeVisible()
  await expect(page.getByText('共 1 项权限', { exact: true })).toBeVisible()
  await search.fill('permission-that-does-not-exist')
  await expect(table.getByText('没有匹配的权限')).toBeVisible()
  await expect(table.getByRole('button')).toHaveCount(0)
})

test('role-lifecycle', { tag: '@管理员可以新建角色、修改角色权限并删除角色' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.getByRole('tab', { name: '角色管理' }).click()
  await expect(page).toHaveURL(/\/admin\/roles$/)
  await expect(page.getByRole('tabpanel', { name: '角色管理', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '角色管理', exact: true })).toBeHidden()

  const name = `测试角色 ${Date.now()}`
  await page.getByRole('button', { name: '新建角色', exact: true }).click()
  const create = page.getByRole('dialog', { name: '新建角色' })
  await expect(create.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await create.getByLabel('角色名称').fill(name)
  await create.getByRole('checkbox', { name: '项目管理访问与维护' }).check()
  await create.getByRole('button', { name: '保存更改' }).click()
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toContainText('项目管理访问与维护')

  await expect(page.getByRole('columnheader', { name: '操作' })).toHaveCount(0)
  await expect(row.getByRole('button')).toHaveCount(1)
  await row.click()
  const details = page.getByRole('dialog', { name, exact: true })
  await expect(details).toContainText('项目管理访问与维护')
  await details.getByRole('button', { name: '编辑角色' }).click()
  const edit = page.getByRole('dialog', { name: '编辑角色' })
  const access = edit.getByRole('checkbox', { name: '项目管理访问与维护' })
  await expect(access).toBeChecked()
  await access.uncheck()
  await edit.getByRole('checkbox', { name: '报价审批' }).check()
  await edit.getByRole('button', { name: '保存更改' }).click()
  await expect(edit).toBeHidden()
  await expect(details).toContainText('报价审批')
  await expect(details).not.toContainText('项目管理访问与维护')
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await expect(row).toContainText('报价审批')
  await expect(row).not.toContainText('项目管理访问与维护')

  await row.getByRole('button', { name, exact: true }).press('Enter')
  await details.getByRole('button', { name: '删除角色' }).click()
  const remove = page.getByRole('dialog', { name: '删除角色' })
  await expect(remove.locator('[data-form-actions]')).toHaveCount(0)
  await expect(remove).toContainText('已分配该角色的用户将失去此角色授予的权限')
  await remove.getByRole('button', { name: '确认' }).click()
  await expect(remove).toBeHidden()
  await expect(details).toBeHidden()
  await expect(row).toHaveCount(0)
})

test('role-assignment', { tag: '@管理员可以给同一个用户分配和撤销业务角色' }, async ({ page }) => {
  await loginAdmin(page)
  const request = page.context().request
  const userName = `grant${Date.now().toString(36)}`.slice(0, 15)
  const created = await request.post('/api/admin/users', {
    data: [{ userName, email: `${userName}@example.local`, password: 'Grant!12345' }],
  })
  expect(created.ok()).toBeTruthy()
  const { data } = await (await request.get(`/api/admin/users?keyword=${userName}`)).json()
  const userId = data.find((user: { userName: string }) => user.userName === userName).id
  const roles: { id: string; name: string }[] = []
  try {
    for (const suffix of ['甲', '乙']) {
      const response = await request.post('/api/admin/roles', {
        data: { name: `${userName}${suffix}`, permissions: [] },
      })
      expect(response.ok()).toBeTruthy()
      roles.push(await response.json())
    }
    await expectMounted(page, '/admin/users')
    await page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位').fill(userName)
    const row = page.getByRole('row').filter({ hasText: `${userName}@example.local` })
    await row.getByRole('button', { name: userName }).click()
    const details = page.getByRole('dialog', { name: userName })
    await expect(details.getByRole('button', { name: '分配角色' })).toHaveCount(0)
    await details.getByRole('button', { name: '编辑用户' }).click()
    const rolesSection = page.getByRole('dialog', { name: '编辑用户' }).getByRole('region', { name: '业务角色' })
    const [first, second] = roles.map((role) => rolesSection.getByRole('switch', { name: role.name }))
    await first.click()
    await expect(first).toBeChecked()
    await second.click()
    await expect(second).toBeChecked()
    const grants = async () => (await request.get(`/api/admin/roles/users/${userId}`)).json()
    expect(await grants()).toEqual(expect.arrayContaining(roles.map((role) => role.id)))
    await first.click()
    await expect(first).not.toBeChecked()
    await expect(second).toBeChecked()
    expect(await grants()).toEqual([roles[1].id])
  } finally {
    await Promise.all(roles.map(({ id }) => request.delete(`/api/admin/roles/${id}`)))
    await request.delete(`/api/admin/users/${userId}`)
  }
})

test('user-edit', { tag: '@管理员可以搜索并编辑用户' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await loginAdmin(page)

  const userName = `e2e${Date.now().toString(36)}`.slice(0, 15)
  const response = await page.context().request.post('/api/Admin/Users', {
    data: [{ userName, email: `${userName}@example.local`, password: 'P@ssw0rd!123' }],
  })
  expect(response.ok()).toBeTruthy()

  await expectMounted(page, '/admin/users')
  const search = page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位')
  const row = page.getByRole('row').filter({ hasText: `${userName}@example.local` })
  await search.fill(userName)
  await search.press('Enter')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(row).toBeVisible()

  const details = page.getByRole('dialog', { name: userName })
  const edit = details.getByRole('button', { name: '编辑用户' })
  await row.getByRole('button', { name: userName }).click()
  await edit.click()
  const dialog = page.getByRole('dialog', { name: '编辑用户' })
  await dialog.getByLabel('姓名', { exact: true }).fill('浏览器测试用户')
  const activeSwitch = dialog.getByRole('switch', { name: '激活' })
  await expect(activeSwitch).toBeChecked()
  await activeSwitch.uncheck()
  await dialog.getByRole('button', { name: '保存更改' }).click()
  await expect(dialog).toBeHidden()
  await expect(details).toHaveAccessibleName(`浏览器测试用户（${userName}）`)
  await expect(details.getByRole('switch', { name: '激活' })).not.toBeChecked()
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await expect(row).toContainText('未激活')

  await page.reload()
  await search.fill(userName)
  await search.press('Enter')
  await expect(row).toContainText('浏览器测试用户')
  await row.getByRole('button', { name: `浏览器测试用户（${userName}）` }).click()
  await edit.click()
  await expect(activeSwitch).not.toBeChecked()
  expect(errors).toEqual([])
})

test('user-activation', { tag: '@激活请求锁定当前详情且不改变操作按钮样式，失败后恢复原状态，不影响其他用户' }, async ({ page }) => {
  await loginAdmin(page)
  const prefix = `act${Date.now().toString(36)}`
  const names = [`${prefix}a`, `${prefix}b`]
  const response = await page.context().request.post('/api/admin/users', {
    data: names.map((userName) => ({ userName, email: `${userName}@example.local`, password: 'Active!1234' })),
  })
  expect(response.ok()).toBeTruthy()
  const people = await page.context().request.get(`/api/admin/users?keyword=${prefix}`)
  const { data } = await people.json()
  const firstId = data.find((user: { userName: string }) => user.userName === names[0]).id

  const firstRequest = Promise.withResolvers<void>()
  await page.route(`**/api/admin/users/${firstId}`, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    await firstRequest.promise
    await route.fulfill({ status: 400, json: { message: '模拟激活失败' } })
  })

  await expectMounted(page, '/admin/users')
  await page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位').fill(prefix)
  // Inspect the per-row busy state even while the dialog owns the focus trap.
  const [first, second] = names.map((name) => page.locator('tbody tr').filter({ hasText: `${name}@example.local` }))
  const [firstDetails, secondDetails] = names.map((name) => page.getByRole('dialog', { name }))
  const firstSwitch = firstDetails.getByRole('switch', { name: '激活' })
  const secondSwitch = secondDetails.getByRole('switch', { name: '激活' })
  const actions = firstDetails.locator('button[aria-label="编辑用户"], button[aria-label$="重置密码"], button[aria-label="删除"]')
  const readButtonStyles = () =>
    actions.evaluateAll((buttons) =>
      buttons.map((button) => {
        const { backgroundColor, color, opacity } = getComputedStyle(button)
        return [button.hasAttribute('disabled'), backgroundColor, color, opacity]
      })
    )
  // Both users may already be on page one. Wait for the debounced search before measuring.
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await first.getByRole('button').click()
  await expect(firstSwitch).toBeChecked()
  const before = await readButtonStyles()
  expect(before).toHaveLength(3)
  try {
    await firstSwitch.press('Space')
    await expect(firstDetails).toHaveAttribute('aria-busy', 'true')
    await expect(first).toHaveAttribute('aria-busy', 'true')
    await expect(second).not.toHaveAttribute('aria-busy')
    expect(await readButtonStyles()).toEqual(before)
    await page.keyboard.press('Escape')
    await expect(firstDetails).toBeVisible()
  } finally {
    firstRequest.resolve()
  }
  await expect(firstDetails).not.toHaveAttribute('aria-busy')
  await expect(firstSwitch).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(firstDetails).toBeHidden()
  await expect(first).not.toHaveAttribute('aria-busy')
  await expect(first).toContainText('已激活')
  await second.getByRole('button').click()
  await expect(secondSwitch).toBeChecked()
  await secondSwitch.press('Space')
  await expect(secondSwitch).not.toBeChecked()
  await expect(secondDetails).not.toHaveAttribute('aria-busy')
  await page.keyboard.press('Escape')
  await expect(second).toContainText('未激活')
  await expect(first).toContainText('已激活')
})

test('activation-filter', { tag: '@按激活状态筛选时切换开关会更新列表' }, async ({ page }) => {
  await loginAdmin(page)
  const userName = `filter${Date.now().toString(36)}`.slice(0, 15)
  const response = await page.context().request.post('/api/admin/users', {
    data: [{ userName, email: `${userName}@example.local`, password: 'Filter!1234' }],
  })
  expect(response.ok()).toBeTruthy()
  await expectMounted(page, '/admin/users')
  await page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位').fill(userName)
  const status = page.getByRole('combobox', { name: '全部状态' })
  const row = page.getByRole('row').filter({ hasText: `${userName}@example.local` })
  await status.click()
  await page.getByRole('option', { name: '已激活', exact: true }).click()
  await expect(row).toContainText('已激活')
  await row.getByRole('button', { name: userName }).click()
  const details = page.getByRole('dialog', { name: userName })
  await details.getByRole('switch', { name: '激活' }).press('Space')
  await expect(details).toBeHidden()
  await expect(row).toHaveCount(0)
  await status.click()
  await page.getByRole('option', { name: '未激活', exact: true }).click()
  await expect(row).toContainText('未激活')
  await expect(details).toHaveCount(0)
})

test('user-optional-fields', { tag: '@新增用户时可留空选填项并选择不激活，编辑时可以清空手机号' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const userName = `opt${Date.now().toString(36)}`.slice(0, 15)
  await page.getByRole('button', { name: '新增用户' }).click()
  const create = page.getByRole('dialog', { name: '新增用户' })
  await expect(create.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await expect(create.getByRole('textbox', { name: /^邮箱/ })).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)')
  await create.getByRole('textbox', { name: /^姓名/ }).fill('选填项测试')
  await create.getByRole('textbox', { name: /^用户名/ }).fill(userName)
  await create.getByRole('textbox', { name: /^邮箱/ }).fill(`${userName}@example.local`)
  for (const field of await create.locator('.mantine-PasswordInput-input').all()) {
    await expect(field).toHaveCSS('height', '36px')
    await expect(field).toHaveCSS('border-radius', '8px')
  }
  await expect(create.locator('.mantine-PasswordInput-input')).toHaveCount(2)
  const password = create.getByLabel(/^密码/)
  const confirmation = create.getByLabel(/^确认密码/)
  await password.fill('Optional!123')
  await confirmation.fill('Different!123')
  await expect(confirmation).toHaveAttribute('data-invalid', 'true')
  expect(Math.abs((await password.boundingBox())!.y - (await confirmation.boundingBox())!.y)).toBeLessThan(1)
  await confirmation.fill('Optional!123')
  const activation = create.getByRole('switch', { name: '激活' })
  await expect(activation).toBeChecked()
  await activation.uncheck()
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/admin/users', async (route) => {
    await gate.promise
    await route.continue()
  }, { times: 1 })
  try {
    await create.getByRole('button', { name: '确认', exact: true }).click()
    await expect(create.getByRole('button', { name: '关闭窗口' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(create).toHaveAttribute('aria-busy', 'true')
  } finally {
    gate.resolve()
  }
  await expect(create).toBeHidden()

  await page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位').fill(userName)
  const row = page.getByRole('row').filter({ hasText: `${userName}@example.local` })
  await expect(row).toContainText('未分配')
  await expect(row).toContainText('未激活')
  await row.getByRole('button', { name: userName }).click()
  const details = page.getByRole('dialog', { name: userName })
  const edit = page.getByRole('dialog', { name: '编辑用户' })
  const save = edit.getByRole('button', { name: '保存更改' })
  await details.getByRole('button', { name: '编辑用户' }).click()
  await edit.getByLabel('手机号').fill('13800138000')
  await save.click()
  await expect(edit).toBeHidden()
  await expect(details).toContainText('13800138000')
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await expect(row).toContainText('13800138000')

  await row.getByRole('button', { name: userName }).click()
  await details.getByRole('button', { name: '编辑用户' }).click()
  await edit.getByLabel('手机号').fill('')
  await save.click()
  await expect(edit).toBeHidden()
  await expect(details).not.toContainText('13800138000')
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await expect(row).not.toContainText('13800138000')
  await expect(row).toContainText('未激活')
})

test('late-group-root', { tag: '@用户组根节点迟到只补默认上级，不重置已输入字段' }, async ({ page }) => {
  await loginAdmin(page)
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/admin/departments/tree', async (route) => {
    await gate.promise
    await route.fulfill({ json: [{ id: 'root', name: '总部', parentId: null }] })
  })
  await page.goto('/admin/users')
  const dialog = page.getByRole('dialog', { name: '新建用户组' })
  const field = dialog.getByRole('textbox', { name: '用户组名称' })
  try {
    await page.getByRole('button', { name: '新建用户组' }).click()
    await field.fill('等待上级')
    await dialog.getByLabel('排序', { exact: true }).fill('12')
  } finally {
    gate.resolve()
  }
  await expect(dialog.getByRole('button', { name: '上级用户组' })).toHaveText('总部')
  await expect(field).toHaveValue('等待上级')
  await expect(dialog.getByLabel('排序', { exact: true })).toHaveValue('12')
})

test('group-submit', { tag: '@提交用户组时锁定表单但不改变字段样式，失败后可继续编辑' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const { promise, resolve } = Promise.withResolvers<void>()
  await page.route('**/api/admin/departments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await promise
    await route.fulfill({ status: 400, json: { message: '模拟保存失败' } })
  })

  await page.getByRole('button', { name: '新建用户组' }).click()
  const dialog = page.getByRole('dialog', { name: '新建用户组' })
  await expect(dialog.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  const name = dialog.getByRole('textbox', { name: '用户组名称' })
  const leader = dialog.getByRole('combobox', { name: '用户组负责人' })
  for (const field of [name, leader, dialog.getByLabel('排序', { exact: true })]) {
    await expect(field).toHaveCSS('height', '36px')
    await expect(field).toHaveCSS('border-radius', '8px')
  }
  await name.fill('提交状态回归')
  const fields = await Promise.all(
    [name, leader].map(async (field) => {
      const element = await field.elementHandle()
      if (!element) throw new Error('Expected the dialog field to be mounted')
      return element
    })
  )
  const readColors = () =>
    Promise.all(
      fields.map((field) =>
        field.evaluate((input) => {
          const { backgroundColor, borderColor, color, opacity } = getComputedStyle(input)
          return { backgroundColor, borderColor, color, opacity }
        })
      )
    )
  const confirm = dialog.getByRole('button', { name: '确认', exact: true })
  await confirm.focus()
  await fields[0].evaluate(async (input) => {
    await Promise.allSettled(input.getAnimations().map((animation) => animation.finished))
  })
  const before = await readColors()
  try {
    await confirm.click()
    await expect(dialog.locator('[inert]')).toHaveCount(1)
    expect(await readColors()).toEqual(before)
    await expect(dialog.getByRole('button', { name: '关闭窗口' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveAttribute('aria-busy', 'true')
  } finally {
    resolve()
  }
  await expect(dialog.locator('[inert]')).toHaveCount(0)
  await expect(name).toBeEditable()
  await expect(name).toHaveValue('提交状态回归')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('group-picker', { tag: '@用户组下拉先选中再展开，确认才应用，并可取消或选未分配' }, async ({ page }) => {
  await loginAdmin(page)
  const departments = [
    { id: 'root', name: '测试总部', parentId: null },
    { id: 'sales', name: '测试销售部', parentId: 'root' },
    { id: 'east', name: '测试华东组', parentId: 'sales' },
    { id: 'product', name: '测试产品部', parentId: 'root' },
  ]
  await page.route('**/api/admin/departments/tree', (route) => route.fulfill({ json: departments }))
  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新增用户' }).click()
  const form = page.getByRole('dialog', { name: '新增用户' })
  const trigger = form.getByRole('button', { name: '主属用户组', exact: true })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: '主属用户组' })
  const tree = picker.getByRole('tree')
  const sales = tree.locator('[role="treeitem"][data-value="sales"]')
  const salesLabel = sales.getByText('测试销售部', { exact: true })
  const confirm = picker.getByRole('button', { name: '确认', exact: true })
  const unassigned = picker.getByRole('button', { name: '未分配', exact: true })
  await salesLabel.click()
  await expect(sales).toHaveAttribute('aria-selected', 'true')
  await expect(tree.getByText('测试华东组')).toBeHidden()
  await expect(trigger).toHaveText('未分配')
  await salesLabel.click()
  await expect(tree.getByText('测试华东组')).toBeVisible()
  await salesLabel.click()
  await expect(tree.getByText('测试华东组')).toBeHidden()
  await picker.getByRole('textbox', { name: '搜索用户组' }).fill('华东组')
  await expect(tree.getByText('测试总部')).toBeVisible()
  await expect(tree.getByText('测试销售部')).toBeVisible()
  await expect(tree.getByText('测试产品部')).toHaveCount(0)
  const leaf = tree.getByText('测试华东组', { exact: true })
  await leaf.click()
  await leaf.click()
  await expect(tree.locator('[role="treeitem"][aria-selected="true"]')).toHaveText('测试华东组')
  await confirm.click()
  await expect(trigger).toHaveText('测试华东组')
  await trigger.click()
  await unassigned.click()
  await expect(unassigned).toHaveAttribute('aria-pressed', 'true')
  await expect(trigger).toHaveText('测试华东组')
  await picker.getByRole('button', { name: '取消', exact: true }).click()
  await expect(trigger).toHaveText('测试华东组')
  await trigger.click()
  await expect(unassigned).toHaveAttribute('aria-pressed', 'false')
  await unassigned.click()
  await confirm.click()
  await expect(trigger).toHaveText('未分配')
  await trigger.click()
  await picker.getByRole('textbox', { name: '搜索用户组' }).press('Escape')
  await expect(picker).toBeHidden()
  await expect(form).toBeVisible()
  await trigger.click()
  await tree.locator('[role="treeitem"][data-value="root"]').focus()
  await page.keyboard.press('Escape')
  await expect(picker).toBeHidden()
  await expect(form).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(form).toBeHidden()
})

test('group-toggle', { tag: '@侧栏再次点击当前用户组时只展开或收起，不切换用户范围' }, async ({ page }) => {
  await loginAdmin(page)
  await page.route('**/api/admin/departments/tree', (route) =>
    route.fulfill({
      json: [
        { id: 'root', name: '测试总部', parentId: null },
        { id: 'sales', name: '测试销售部', parentId: 'root' },
        { id: 'east', name: '测试华东组', parentId: 'sales' },
      ],
    })
  )
  await page.route('**/api/admin/users?*', (route) => route.fulfill({ json: { data: [], length: 0, total: 0 } }))
  await expectMounted(page, '/admin/users')
  const sidebar = page.getByRole('complementary', { name: '用户组' })
  const sales = sidebar.getByText('测试销售部', { exact: true })
  const child = sidebar.getByText('测试华东组', { exact: true })
  const employeeScope = page.getByRole('region', { name: '测试销售部' })
  await sales.click()
  await expect(employeeScope).toBeVisible()
  await expect(child).toBeHidden()
  await sales.click()
  await expect(child).toBeVisible()
  await expect(employeeScope).toBeVisible()
  await sales.click()
  await expect(child).toBeHidden()
  await expect(employeeScope).toBeVisible()
})

test('group-picker-scroll', { tag: '@用户组下拉不改变对话框尺寸，较矮窗口也能滚到最后一项' }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 560 })
  await loginAdmin(page)
  const departments = [
    { id: 'root', name: '测试总部', parentId: null, sortOrder: 0 },
    ...Array.from({ length: 24 }, (_, i) => ({
      id: `team-${i + 1}`,
      name: i === 0 ? '初始测试小组' : `测试小组 ${i + 1}`,
      parentId: 'root',
      sortOrder: i + 1,
    })),
  ]
  await page.route('**/api/admin/departments/tree', (route) => route.fulfill({ json: departments }))
  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新增用户' }).click()
  const form = page.getByRole('dialog', { name: '新增用户' })
  const trigger = form.getByRole('button', { name: '主属用户组', exact: true })
  const picker = page.getByRole('dialog', { name: '主属用户组', exact: true })
  const scrollLayout = () =>
    form.evaluate((element) => ({
      width: element.clientWidth,
      height: element.clientHeight,
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
    }))
  await trigger.click()
  await picker.getByText('初始测试小组', { exact: true }).click()
  await picker.getByRole('button', { name: '确认', exact: true }).click()
  await expect(picker).toBeHidden()
  const closed = await scrollLayout()
  await trigger.click()
  await expect(picker).toBeVisible()
  expect(await scrollLayout()).toEqual(closed)
  const thumb = picker.locator('.mantine-ScrollArea-thumb')
  await expect(thumb).toBeVisible()
  await picker.getByText('测试小组 2', { exact: true }).hover()
  const rowGap = await picker.locator('[role="treeitem"][aria-selected="true"]').evaluate((item) => {
    const selectedRow = item.firstElementChild!
    const hoveredRow = item.nextElementSibling!.firstElementChild!
    return hoveredRow.getBoundingClientRect().top - selectedRow.getBoundingClientRect().bottom
  })
  expect(rowGap).toBeGreaterThanOrEqual(4)
  const selectedEdges = () =>
    picker.locator('[role="treeitem"][aria-selected="true"] > div').evaluate((row) => ({
      row: row.getBoundingClientRect().right,
      check: row.querySelector('svg:last-child')!.getBoundingClientRect().right,
    }))
  const edges = await selectedEdges()
  const thumbLeft = await thumb.evaluate((element) => element.getBoundingClientRect().left)
  expect(thumbLeft - edges.row).toBeGreaterThanOrEqual(12)
  expect(thumbLeft - edges.row).toBeLessThanOrEqual(16)
  expect(edges.row - edges.check).toBeGreaterThanOrEqual(10)
  expect(edges.row - edges.check).toBeLessThanOrEqual(12)
  const search = picker.getByRole('textbox', { name: '搜索用户组' })
  await search.fill('初始测试小组')
  await expect(thumb).toBeHidden()
  expect(await selectedEdges()).toEqual(edges)
  await search.clear()
  await expect(thumb).toBeVisible()
  expect(await selectedEdges()).toEqual(edges)
  const last = picker.getByText('测试小组 24', { exact: true })
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
  await last.click()
  await picker.getByRole('button', { name: '确认', exact: true }).click()
  await expect(trigger).toHaveText('测试小组 24')
  await expect(picker).toBeHidden()
  expect(await scrollLayout()).toEqual(closed)
})

test('group-owner-change', { tag: '@用户组负责人选中后可直接再次展开并替换' }, async ({ page }) => {
  await loginAdmin(page)
  const userName = `lead${Date.now().toString(36)}`.slice(0, 15)
  const response = await page.context().request.post('/api/Admin/Users', {
    data: [{ userName, email: `${userName}@example.local`, password: 'LeaderTest!123' }],
  })
  expect(response.ok()).toBeTruthy()

  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新建用户组' }).click()
  const dialog = page.getByRole('dialog', { name: '新建用户组' })
  const leader = dialog.getByRole('combobox', { name: '用户组负责人' })
  await leader.fill(`${userName}@example.local`)
  await page.getByRole('option', { name: userName, exact: true }).click()
  await expect(leader).toHaveValue(userName)
  await expect(leader).toHaveAttribute('aria-expanded', 'false')

  await leader.click()
  await page.getByRole('option', { name: /xiaoshae/ }).click()
  await expect(leader).toHaveValue(/xiaoshae/)
  await expect(leader).toHaveAttribute('aria-expanded', 'false')
})

test('user-dialog-drag', { tag: '@用户对话框可以拖动标题栏并在重新打开时居中' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const open = page.getByRole('button', { name: '新增用户' })
  const dialog = page.getByRole('dialog', { name: '新增用户' })
  await open.click()
  const handle = dialog.locator('header[data-drag-handle]')
  await expect(handle).toHaveCSS('cursor', 'grab')
  await expect(handle.getByRole('button')).toHaveCSS('cursor', 'pointer')
  await expect(dialog).toHaveCSS('opacity', '1')
  await handle.evaluate(async (node) => {
    await Promise.allSettled(
      node
        .closest('[role="dialog"]')!
        .getAnimations()
        .map((animation) => animation.finished)
    )
  })
  const title = await handle.boundingBox()
  const before = await dialog.boundingBox()
  if (!title || !before) throw new Error('新增用户对话框未显示')

  await page.mouse.move(title.x + 10, title.y - 3)
  await page.mouse.move(title.x + 10, title.y + 6)
  await page.mouse.down()
  try {
    await page.mouse.move(title.x + 80, title.y + 26, { steps: 5 })
    await expect(dialog).toHaveAttribute('data-dragging', 'true')
    await expect(dialog).toHaveCSS('filter', 'none')
  } finally {
    await page.mouse.up()
  }
  await expect(dialog).not.toHaveAttribute('data-dragging', 'true')
  await expect.poll(async () => (await dialog.boundingBox())!.x).toBeGreaterThan(before.x + 20)

  await handle.getByRole('button').click()
  await expect(dialog).toBeHidden()
  await open.click()
  await expect.poll(async () => (await dialog.boundingBox())!.x).toBeCloseTo(before.x, 0)
  await handle.getByRole('button').click()
  await expect(dialog).toBeHidden()
})

test('dialog-bounds', { tag: '@对话框可以部分拖出工作区但不会覆盖左侧导航' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新增用户' }).click()
  const dialog = page.getByRole('dialog', { name: '新增用户' })
  const handle = dialog.locator('header[data-drag-handle]')
  await expect(handle).toBeVisible()
  const workspace = (await page.locator('[data-modal-drag-workspace]').boundingBox())!
  const sidebar = (await page.locator('[data-modal-workspace-sidebar]').boundingBox())!
  expect(workspace.x).toBeCloseTo(sidebar.x + sidebar.width, 0)
  const from = (await handle.boundingBox())!
  await page.mouse.move(from.x + from.width - 70, from.y + from.height / 2)
  await page.mouse.down()
  try {
    await page.mouse.move(1, from.y + from.height / 2, { steps: 12 })
    await expect(dialog).toHaveAttribute('data-dragging', 'true')
    await expect(dialog).toHaveCSS('filter', 'none')
  } finally {
    await page.mouse.up()
  }
  const moved = (await handle.boundingBox())!
  expect(moved.x).toBeLessThan(workspace.x)
  expect(moved.x + moved.width - workspace.x).toBeGreaterThanOrEqual(71)
  expect(
    await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-modal-workspace-sidebar]'), {
      x: sidebar.x + sidebar.width / 2,
      y: moved.y + moved.height / 2,
    })
  ).toBe(true)
})

test('reset-dialogs', { tag: '@重置密码确认及结果对话框共用拖动行为且正文保持清晰' }, async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.route('**/api/admin/users/*/password', async (route) => {
    await route.fulfill({ json: 'mock-reset-password' })
  })
  await page.getByRole('table').getByRole('button').first().click()
  const details = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '编辑用户' }) })
  await details.getByRole('button', { name: /重置密码/ }).click()
  const dialog = page.getByRole('dialog', { name: /重置密码/ })
  const drag = async (target: typeof dialog) => {
    const handle = target.locator('header[data-drag-handle]')
    await expect(handle).toHaveCSS('cursor', 'grab')
    const title = (await handle.boundingBox())!
    await page.mouse.move(title.x + 12, title.y + title.height / 2)
    await page.mouse.down()
    try {
      await page.mouse.move(title.x + 65, title.y + title.height / 2 + 15, { steps: 5 })
      await expect(target).toHaveAttribute('data-dragging', 'true')
      await expect(target).toHaveCSS('filter', 'none')
    } finally {
      await page.mouse.up()
    }
    await expect(target).not.toHaveAttribute('data-dragging', 'true')
  }
  await drag(dialog)
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  const result = dialog.filter({ hasText: 'mock-reset-password' })
  await expect(result).toBeVisible()
  await drag(result)
  const content = await result.elementHandle()
  await page.keyboard.press('Escape')
  expect(await content!.evaluate((el) => !el.isConnected || !el.textContent?.includes('mock-reset-password'))).toBe(true)
  await expect(dialog).toBeHidden()
  await expect(details).toBeVisible()
  await expect(details).not.toContainText('mock-reset-password')
})

test('password-dialog', { tag: '@账号密码弹窗复用统一表单样式，关闭不提交' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/account/profile')
  const open = page.getByRole('button', { name: '更改密码', exact: true })
  await open.click()
  const modal = page.getByRole('dialog', { name: '更改密码', exact: true })
  await expect(modal.getByLabel(/^原密码/)).toBeVisible()
  await expect(modal.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await modal.getByRole('button', { name: '取消', exact: true }).click()
  await expect(modal).not.toBeVisible()
  await expect(open).toBeVisible()
})

test('directory-sync', { tag: '@管理员核对往来同步明细、跨批追溯，试算轮询后确认执行并查看冲突' }, async ({ page }) => {
  await loginAdmin(page)
  const id = '00000000-0000-0000-0000-000000000001'
  const previewId = '00000000-0000-0000-0000-000000000002'
  const startedAt = '2026-11-10T13:42:00Z'
  const sourceId = 'C+A/07'
  const writes: string[] = []
  const reads: URLSearchParams[] = []
  let polls = 0
  await page.route(/\/api\/admin\/directory-sync(?:[/?]|$)/, (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (request.method() === 'POST') {
      expect(request.headers()['x-csrf-token']).toBe('sync-fixture')
      const body = request.postDataJSON()
      const { mode } = body
      expect(body).toEqual({ mode })
      writes.push(mode)
      return mode === 'preview' ? route.fulfill({ status: 202, json: { id: previewId } })
        : route.fulfill({ status: 409, json: { message: '已有任务占用同步队列' } })
    }
    if (pathname.endsWith('/entries')) {
      reads.push(searchParams)
      const item = {
        runId: searchParams.get('runId') ?? id, rules: 'directory-v1', mode: searchParams.get('runId') === previewId ? 'preview' : 'apply',
        startedAt, kind: 'customer', sourceId, sourceCode: 'C-07',
        name: '核对样例', targetId: 'b', action: 'updated', reason: '名称有差异', sourceModifiedAt: null,
        changes: [{ field: '名称', before: '原名称', after: '新名称' }],
      }
      return route.fulfill({ json: { items: [item], total: 1, pageSize: 10 } })
    }
    const preview = writes.includes('preview')
    const running = preview && ++polls === 1
    const run = {
      id: preview ? previewId : id, rules: 'directory-v1', mode: preview ? 'preview' : 'apply', trigger: 'manual', startedAt,
      finishedAt: running ? null : '2026-11-10T13:42:10Z', status: running ? 'running' : 'succeeded', message: '',
      counts: [{ kind: 'customer', read: 1, created: 0, updated: 1, merged: 0, skipped: 0, unchanged: 0, conflict: 0, issues: 1, missing: 0 }],
    }
    return route.fulfill({ json: {
      configured: true, organizationEnabled: false, projectsEnabled: false, projectOwners: [],
      salesOrdersEnabled: false, salesOrderDepartment: '云信安销售部',
      intervalHours: 6, requestToken: 'sync-fixture', items: [run], total: 1, pageSize: 10,
    } })
  })

  await page.goto('/admin/directory-sync')
  await expect(page.getByRole('tab', { name: '往来同步' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('定时同步 · 每 6 小时')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: '提交范围' })).toHaveCount(0)
  await expect(page.getByText(/项目同步未启用.*负责人名单与人数/)).toBeVisible()
  await page.getByRole('combobox', { name: '处理结果' }).click()
  await page.getByRole('option', { name: '待核对', exact: true }).click()
  await page.getByRole('button', { name: '核对样例' }).click()
  expect(reads.at(-1)?.get('runId')).toBe(id)
  expect(reads.at(-1)?.get('action')).toBe('issues')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('row', { name: '名称 原名称 新名称' })).toBeVisible()
  await dialog.getByRole('button', { name: '追溯此条来源记录' }).click()
  await expect.poll(() => reads.at(-1)?.get('search')).toBe(sourceId)
  expect(reads.at(-1)?.get('kind')).toBe('customer')
  expect(reads.at(-1)?.has('runId')).toBe(false)
  expect(reads.at(-1)?.has('action')).toBe(false)

  await page.getByRole('button', { name: '试算', exact: true }).click()
  await expect(page.getByText('运行中', { exact: true })).toBeVisible()
  const apply = page.getByRole('main').getByRole('button', { name: '执行同步', exact: true })
  await expect(apply).toBeDisabled()
  await expect(apply).toBeEnabled({ timeout: 7000 })
  expect(reads.at(-1)?.get('runId')).toBe(previewId)
  await apply.click()
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(writes).toEqual(['preview'])
  await apply.click()
  await dialog.getByRole('button', { name: '执行同步' }).click()
  await expect(page.getByRole('alert')).toContainText('已有任务占用同步队列')
  expect(writes).toEqual(['preview', 'apply'])
})

test('directory-sync-organization', { tag: '@组织试算和执行按提交范围请求，历史与跨批明细按实际批次区分' }, async ({ page }) => {
  await loginAdmin(page)
  const count = { read: 1, created: 1, updated: 0, merged: 0, skipped: 0, unchanged: 0, conflict: 0, missing: 0, issues: 0 }
  const directory = {
    id: 'partners', rules: 'directory-v1', mode: 'apply', trigger: 'manual', status: 'succeeded', message: '',
    startedAt: '2026-11-10T13:42:00Z', finishedAt: '2026-11-10T13:42:10Z', counts: [{ ...count, kind: 'customer' }],
  }
  const organization = { ...directory, rules: 'organization-v1', counts: ['department', 'employee'].map((kind) => ({ ...count, kind })) }
  const runs = [directory]
  const writes: unknown[] = []
  let query = new URLSearchParams()
  await page.route(/\/api\/admin\/directory-sync(?:[/?]|$)/, (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (request.method() === 'POST') {
      const body = request.postDataJSON()
      writes.push(body)
      const id = `run-${writes.length}`
      runs.unshift({ ...(body.scope === 'organization' ? organization : directory), id, mode: body.mode })
      return route.fulfill({ status: 202, json: { id } })
    }
    if (pathname.endsWith('/entries')) {
      query = searchParams
      const items = runs.filter(({ id }) => !query.has('runId') || query.get('runId') === id)
        .flatMap(({ id, rules, mode, startedAt, counts }) => counts.map(({ kind }) => ({
          runId: id, rules, mode, startedAt, kind, sourceId: `${kind}+1`, sourceCode: null, name: `示例-${kind}`,
          action: 'created', reason: '', targetId: null, sourceModifiedAt: null,
          changes: kind === 'employee' ? [{ field: '所属部门', before: null, after: '示例部门' }] : [],
        }))).filter(({ kind }) => !query.has('kind') || query.get('kind') === kind)
      return route.fulfill({ json: { items, total: items.length, pageSize: 10 } })
    }
    return route.fulfill({ json: {
      configured: true, organizationEnabled: true, projectsEnabled: false, projectOwners: [],
      salesOrdersEnabled: false, salesOrderDepartment: '云信安销售部',
      intervalHours: 0, requestToken: 'sync-fixture', items: runs, total: runs.length, pageSize: 10,
    } })
  })

  await page.goto('/admin/directory-sync')
  const scope = page.getByRole('radiogroup', { name: '提交范围' })
  const views = page.getByRole('radiogroup', { name: '往来同步' })
  await expect(scope.getByRole('radio', { name: '往来档案' })).toBeChecked()
  await expect(page.getByRole('button', { name: '执行档案同步' })).toBeEnabled()
  await page.getByRole('button', { name: '试算档案' }).click()
  await expect(page.getByText('往来档案 · 试算')).toBeVisible()
  expect(writes).toEqual([{ mode: 'preview' }])
  await scope.getByText('组织架构').click()
  await expect(page.getByText('往来档案 · 试算')).toBeVisible()
  await page.getByRole('button', { name: '试算组织' }).click()
  await expect(page.getByText('组织架构 · 试算')).toBeVisible()
  expect(writes[1]).toEqual({ mode: 'preview', scope: 'organization' })
  const stats = page.getByRole('table', { name: '批次统计' })
  await expect(stats.getByRole('cell', { name: '部门' })).toBeVisible()
  await expect(stats.getByRole('cell', { name: '员工' })).toBeVisible()
  await views.getByText('历史批次').click()
  const history = page.getByRole('table', { name: '历史批次' })
  await expect(history.getByRole('row').filter({ hasText: 'run-1' })).toContainText('往来档案')
  await expect(history.getByRole('row').filter({ hasText: 'run-2' })).toContainText('组织架构')
  await views.getByText('跨批查询').click()
  const entries = page.getByRole('table', { name: '同步明细' })
  await expect(entries.getByRole('row').filter({ hasText: '示例-department' })).toContainText('组织架构')
  await expect(entries.getByRole('row').filter({ hasText: '示例-customer' }).first()).toContainText('往来档案')
  await page.getByRole('combobox', { name: '类型' }).click()
  await page.getByRole('option', { name: '员工', exact: true }).click()
  await expect.poll(() => query.get('kind')).toBe('employee')
  await entries.getByRole('button', { name: '示例-employee' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('组织架构', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('row', { name: '所属部门 — 示例部门' })).toBeVisible()
  await dialog.getByRole('button', { name: '追溯此条来源记录' }).click()
  await expect.poll(() => query.get('search')).toBe('employee+1')
  expect(query.get('kind')).toBe('employee')
  expect(query.has('runId')).toBe(false)
  await page.getByRole('button', { name: '执行组织同步' }).click()
  await expect(dialog).toContainText(/仅核对已配置的组织子树.*只新增未启用的普通账号.*不复制密码或权限.*调岗需人工核对/)
  expect(writes).toHaveLength(2)
  await dialog.getByRole('button', { name: '执行组织同步' }).click()
  await expect(page.getByText('组织架构 · 执行同步')).toBeVisible()
  expect(writes[2]).toEqual({ mode: 'apply', scope: 'organization' })
})

test('directory-sync-projects', { tag: '@项目同步只允许已核实的负责人，核对来源变动、跳过原因和客户渠道补关联' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await loginAdmin(page)
  const owners = Array.from({ length: 14 }, (_, i) => ({ id: `owner-${i}`, name: `示例负责人${i + 1}` }))
  let projectsEnabled = false
  let projectOwners = owners
  const writes: unknown[] = []
  const startedAt = '2026-11-10T13:42:00Z'
  const count = { read: 1, created: 0, updated: 0, merged: 0, skipped: 0, unchanged: 0, conflict: 0, missing: 0, issues: 0 }
  let mode = 'preview'
  let query = new URLSearchParams()
  await page.route(/\/api\/admin\/directory-sync(?:[/?]|$)/, (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (request.method() === 'POST') {
      const body = request.postDataJSON()
      writes.push(body)
      mode = body.mode
      return route.fulfill({ status: 202, json: { id: `projects-${mode}` } })
    }
    const batch = { rules: 'projects-v2', mode, startedAt }
    const id = `projects-${mode}`
    if (pathname.endsWith('/entries')) {
      query = searchParams
      const entry = { ...batch, runId: id, targetId: null, sourceModifiedAt: null, sourceCode: null }
      const items = [
        { ...entry, kind: 'project', sourceId: 'P+1', name: '项目样例', action: 'updated', reason: '',
          changes: [{ field: 'Name', before: '原名称', after: '新名称' }, { field: '来源阶段', before: '立项', after: '投标' }] },
        { ...entry, kind: 'project', sourceId: 'P+2', name: '跳过样例', action: 'skipped', reason: '客户来源不明确', changes: [] },
        { ...entry, kind: 'projectChannel', sourceId: 'C+1', name: '关联样例', action: 'created', reason: '', changes: [] },
      ].filter(({ kind }) => !query.has('kind') || query.get('kind') === kind)
      return route.fulfill({ json: { items, total: items.length, pageSize: 10 } })
    }
    const items = writes.length ? [{
      ...batch, id, trigger: 'manual', status: 'warning', finishedAt: '2026-11-10T13:42:10Z', message: '',
      counts: [{ ...count, kind: 'project', read: 2, updated: 1, skipped: 1, issues: 1 }, { ...count, kind: 'projectChannel', created: 1 }],
    }] : []
    return route.fulfill({ json: {
      configured: true, organizationEnabled: true, projectsEnabled, projectOwnerCount: owners.length, projectOwners,
      salesOrdersEnabled: false, salesOrderDepartment: '云信安销售部',
      intervalHours: 6, requestToken: 'sync-fixture', items, total: items.length, pageSize: 10,
    } })
  })

  await page.goto('/admin/directory-sync')
  const scope = page.getByRole('radiogroup', { name: '提交范围' })
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  await expect(page.getByText(/项目同步未启用/)).toBeVisible()
  await expect(scope.getByRole('radio', { name: '项目' })).toHaveCount(0)
  projectsEnabled = true
  await refresh.click()
  await scope.getByText('项目', { exact: true }).click()
  await expect(page.getByText(/仅限14位指定负责人/)).toBeVisible()
  const apply = page.getByRole('main').getByRole('button', { name: '执行项目同步' })
  expect(Math.abs((await apply.boundingBox())!.y - (await refresh.boundingBox())!.y)).toBeLessThan(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: '试算项目' }).click()
  await expect(page.getByText('项目 · 试算')).toBeVisible()
  expect(writes).toEqual([{ mode: 'preview', scope: 'projects' }])
  const stats = page.getByRole('table', { name: '批次统计' })
  await expect(stats.getByRole('cell', { name: '项目', exact: true })).toBeVisible()
  await expect(stats.getByRole('cell', { name: '客户渠道补关联' })).toBeVisible()
  const entries = page.getByRole('table', { name: '同步明细' })
  await expect(entries.getByRole('row').filter({ hasText: '关联样例' })).toContainText('客户渠道补关联')
  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: '跳过样例' }).click()
  await expect(dialog).toContainText('原因 · 客户来源不明确')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '项目样例' }).click()
  const changes = dialog.getByRole('table', { name: '来源字段变动' })
  await expect(changes.getByRole('row', { name: '名称 原名称 新名称' })).toBeVisible()
  await expect(changes.getByRole('row', { name: '来源阶段 立项 投标' })).toBeVisible()
  await dialog.getByRole('button', { name: '追溯此条来源记录' }).click()
  await expect.poll(() => query.get('search')).toBe('P+1')
  expect(query.get('kind')).toBe('project')
  expect(query.has('runId')).toBe(false)
  await apply.click()
  await expect(dialog).toContainText('仅限14位指定负责人')
  for (const { name } of owners) await expect(dialog).toContainText(name)
  await expect(dialog).toContainText(/现有项目管理.*保留原阶段.*按确切来源补齐客户与渠道的关联.*不生成本地审批或业绩/)
  await expect(dialog.getByRole('combobox')).toHaveCount(0)
  expect(writes).toHaveLength(1)
  await dialog.getByRole('button', { name: '执行项目同步' }).click()
  await expect(page.getByText('项目 · 执行同步')).toBeVisible()
  expect(writes[1]).toEqual({ mode: 'apply', scope: 'projects' })

  projectOwners = [...owners.slice(0, -1), owners[0]]
  await refresh.click()
  await expect(page.getByText(/项目同步未启用/)).toBeVisible()
  await expect(scope.getByRole('radio', { name: '项目' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '执行档案同步' })).toBeEnabled()
  await expect(page.getByText('项目 · 执行同步')).toBeVisible()
  expect(writes).toHaveLength(2)
})

test('sales-orders-web-only', { tag: '@只配置销售订单网页时只允许试算或执行订单' }, async ({ page }) => {
  await loginAdmin(page)
  const requests: unknown[] = []
  await page.route('**/api/admin/directory-sync**', route => {
    if (route.request().method() === 'POST') {
      requests.push(route.request().postDataJSON())
      return route.fulfill({ status: 409, json: { error: '请先连接销售订单网页' } })
    }
    return route.fulfill({ json: {
      configured: false, organizationEnabled: false, projectsEnabled: false, projectOwners: [], projectOwnerCount: 0,
      salesOrdersEnabled: true, salesOrderDepartment: '云信安销售部', intervalHours: 0, requestToken: 'orders-only',
      items: [], total: 0, pageSize: 30,
    } })
  })
  await page.goto('/admin/directory-sync')
  await expect(page.getByRole('button', { name: '执行销售订单同步' })).toBeEnabled()
  await expect(page.getByRole('button', { name: /试算档案|执行档案同步/ })).toHaveCount(0)
  await page.getByRole('button', { name: '试算销售订单' }).click()
  await expect(page.getByText('请先连接销售订单网页', { exact: true })).toBeVisible()
  expect(requests).toEqual([{ mode: 'preview', scope: 'sales-orders' }])
})

test('directory-sync-sales-orders-mode', { tag: '@全量校准仅限当前销售订单范围，提交前断线或失权不得写入' }, async ({ page }) => {
  await loginAdmin(page)
  let salesOrderConnected = true
  let denied = false
  const writes: unknown[] = []
  await page.route('**/api/admin/directory-sync**', (route) => {
    if (route.request().method() === 'POST') {
      writes.push(route.request().postDataJSON())
      return route.fulfill({ status: 409, json: { message: '已有任务占用同步队列' } })
    }
    if (denied) return route.fulfill({ status: 403 })
    return route.fulfill({ json: {
      configured: true, organizationEnabled: false, projectsEnabled: false, projectOwners: [], projectOwnerCount: 0,
      salesOrdersEnabled: true, salesOrderDepartment: '云信安销售部', salesOrderConnected,
      intervalHours: 0, requestToken: 'orders-mode', items: [], total: 0, pageSize: 30,
    } })
  })
  await page.goto('/admin/directory-sync')
  const scope = page.getByRole('radiogroup', { name: '提交范围' })
  const mode = page.getByRole('radiogroup', { name: '同步方式' })
  const preview = page.getByRole('button', { name: '试算销售订单' })
  const apply = page.getByRole('main').getByRole('button', { name: '执行销售订单同步' })
  const dialog = page.getByRole('dialog')
  const confirm = dialog.getByRole('button', { name: '执行销售订单同步' })
  await expect(scope.getByRole('radio', { name: '往来档案' })).toBeChecked()
  await expect(mode).toHaveCount(0)
  await scope.getByText('销售订单').click()
  await expect(mode.getByRole('radio', { name: '智能增量' })).toBeChecked()
  await expect(page.getByText(/每批核对完整清单.*需修复.*首次同步.*超过 24 小时.*重读全部详情.*复用已验证/)).toBeVisible()
  await mode.getByText('全量校准').click()
  await preview.click()
  await expect(page.getByRole('alert')).toContainText('已有任务占用同步队列')
  await apply.click()
  await expect(dialog).toContainText('同步方式 · 全量校准')
  await confirm.click()
  await expect(preview).toBeEnabled()
  expect(writes).toEqual(['preview', 'apply'].map((mode) => ({ mode, scope: 'sales-orders', fullScan: true })))

  await scope.getByText('往来档案').click()
  await expect(mode).toHaveCount(0)
  const directoryPreview = page.getByRole('button', { name: '试算档案' })
  await directoryPreview.click()
  await expect(directoryPreview).toBeEnabled()
  expect(writes[2]).toEqual({ mode: 'preview' })
  await scope.getByText('销售订单').click()
  await expect(mode.getByRole('radio', { name: '智能增量' })).toBeChecked()
  await apply.click()
  await expect(dialog).toContainText('同步方式 · 智能增量')
  salesOrderConnected = false
  await confirm.click()
  await expect(page.getByText(/请启动授权的网页连接器并刷新/)).toBeVisible()
  await expect(preview).toBeDisabled()
  await expect(apply).toBeDisabled()
  await scope.getByText('往来档案').click()
  await expect(page.getByRole('button', { name: '执行档案同步' })).toBeEnabled()
  await expect(page.getByText(/请启动授权的网页连接器并刷新/)).toHaveCount(0)
  await scope.getByText('销售订单').click()
  salesOrderConnected = true
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(preview).toBeEnabled()
  await mode.getByText('全量校准').click()
  denied = true
  await preview.click()
  await expect(page.getByText('登录已失效或没有管理员权限。')).toBeVisible()
  await expect(mode).toHaveCount(0)
  expect(writes).toHaveLength(3)
})

test('directory-sync-sales-orders', { tag: '@销售订单仅按固定直属范围试算和执行，支持明细对账与跨批追溯' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await loginAdmin(page)
  let salesOrdersEnabled = false
  let salesOrderConnected = true
  let salesOrderDepartment = '云信安销售部'
  const modes: string[] = []
  const writes: unknown[] = []
  let query = new URLSearchParams()
  await page.route(/\/api\/admin\/directory-sync(?:[/?]|$)/, (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    if (request.method() === 'POST') {
      const body = request.postDataJSON()
      writes.push(body)
      if (body.mode === 'apply' && !modes.includes('preview')) {
        return route.fulfill({ status: 409, json: { message: '请先对当前销售订单范围试算。' } })
      }
      modes.unshift(body.mode)
      return route.fulfill({ status: 202, json: { id: `orders-${body.mode}` } })
    }
    const runs = modes.map((mode) => ({
      id: `orders-${mode}`, rules: 'sales-orders-v1', mode, trigger: 'manual', status: 'succeeded', message: '全量校准，读取详情 1 笔',
      startedAt: '2026-11-10T13:42:00Z', finishedAt: '2026-11-10T13:42:10Z',
      counts: [{ kind: 'salesOrder', read: 1, created: 0, updated: 1, merged: 0, skipped: 0, unchanged: 0, conflict: 0, missing: 0, issues: 0 }],
    }))
    if (pathname.endsWith('/entries')) {
      query = searchParams
      const items = runs.filter(({ id }) => !query.has('runId') || query.get('runId') === id)
        .map(({ id, rules, mode, startedAt }) => ({
          runId: id, rules, mode, startedAt, kind: 'salesOrder', sourceId: 'SO+1', sourceCode: 'SO-001', name: '订单样例',
          action: 'updated', reason: '订单名称变更', targetId: 'order-1', sourceModifiedAt: null,
          changes: [{ field: 'Name', before: '原订单', after: '订单样例' }],
        }))
      return route.fulfill({ json: { items, total: items.length, pageSize: 10 } })
    }
    return route.fulfill({ json: {
      configured: true, organizationEnabled: true, projectsEnabled: true, projectOwnerCount: 1, projectOwners: [{ id: 'p', name: '项目负责人' }],
      salesOrdersEnabled, salesOrderDepartment, salesOrderConnected, intervalHours: 6, requestToken: 'sync-fixture',
      items: runs, total: runs.length, pageSize: 10,
    } })
  })

  await page.goto('/admin/directory-sync')
  const scope = page.getByRole('radiogroup', { name: '提交范围' })
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  await expect(page.getByText(/销售订单同步未配置.*云信安销售部/)).toBeVisible()
  await expect(scope.getByRole('radio', { name: '销售订单' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '试算档案' })).toBeEnabled()
  salesOrdersEnabled = true
  await refresh.click()
  await scope.getByText('销售订单').click()
  await expect(page.getByText(/云信安销售部直属负责人.*不含子部门或其他人/)).toBeVisible()
  await expect(page.getByText(/同一范围试算.*试算不写入订单/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const apply = page.getByRole('main').getByRole('button', { name: '执行销售订单同步' })
  const dialog = page.getByRole('dialog')
  await apply.click()
  await expect(dialog).toContainText(/云信安销售部直属负责人.*已不在范围内的订单不再展示/)
  await expect(dialog.getByRole('combobox')).toHaveCount(0)
  expect(writes).toHaveLength(0)
  await dialog.getByRole('button', { name: '执行销售订单同步' }).click()
  await expect(page.getByRole('alert')).toContainText('请先对当前销售订单范围试算。')
  await page.getByRole('button', { name: '试算销售订单' }).click()
  await expect(page.getByText('销售订单 · 试算')).toBeVisible()
  await expect(page.getByText('全量校准，读取详情 1 笔')).toBeVisible()
  await expect(page.getByRole('table', { name: '批次统计' }).getByRole('cell', { name: '销售订单' })).toBeVisible()
  await page.getByRole('combobox', { name: '类型' }).click()
  await page.getByRole('option', { name: '销售订单' }).click()
  await expect.poll(() => query.get('kind')).toBe('salesOrder')
  expect(query.get('runId')).toBe('orders-preview')
  await page.getByRole('button', { name: '订单样例' }).click()
  await expect(dialog).toContainText('SO-001')
  await expect(dialog.getByText('更新', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('row', { name: '名称 原订单 订单样例' })).toBeVisible()
  await dialog.getByRole('button', { name: '追溯此条来源记录' }).click()
  await expect.poll(() => query.get('search')).toBe('SO+1')
  expect(query.get('kind')).toBe('salesOrder')
  expect(query.has('runId')).toBe(false)
  const entries = page.getByRole('table', { name: '同步明细' })
  await expect(entries.getByRole('cell', { name: '销售订单', exact: true })).toBeVisible()
  await apply.click()
  await expect(dialog).toContainText(/重新读取来源并写入销售订单.*不受当前筛选限制/)
  await dialog.getByRole('button', { name: '执行销售订单同步' }).click()
  await expect(page.getByText('销售订单 · 执行同步')).toBeVisible()
  expect(writes).toEqual(['apply', 'preview', 'apply'].map((mode) => ({ mode, scope: 'sales-orders' })))

  salesOrderConnected = false
  await refresh.click()
  await expect(apply).toBeDisabled()
  await page.getByRole('radiogroup', { name: '往来同步' }).getByText('历史批次').click()
  const history = page.getByRole('table', { name: '历史批次' })
  const previewRun = history.getByRole('row').filter({ hasText: 'orders-preview' })
  await expect(previewRun).toContainText(/销售订单.*试算.*全量校准，读取详情 1 笔/)
  await expect(history.getByRole('row').filter({ hasText: 'orders-apply' })).toContainText(/销售订单.*执行同步/)
  await previewRun.getByRole('button').click()
  await expect(entries.getByRole('button', { name: '订单样例' })).toBeVisible()
  salesOrderDepartment = '其他部门'
  await refresh.click()
  await expect(scope.getByRole('radio', { name: '销售订单' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '执行档案同步' })).toBeEnabled()
  await expect(entries.getByRole('button', { name: '订单样例' })).toBeVisible()
})

test('system-logs', { tag: '@管理员可以打开系统日志页面且无脚本错误' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await loginAdmin(page)
  await expectMounted(page, '/admin/logs')
  await expect(page).toHaveTitle('系统日志 - YIIXCRM')
  await expect(page.getByRole('columnheader', { name: '信息', exact: true })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'User successfully logged in' }).first()).toContainText(
    'xiaoshae'
  )
  expect(errors).toEqual([])
})
