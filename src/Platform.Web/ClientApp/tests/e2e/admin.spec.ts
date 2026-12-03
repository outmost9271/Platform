import { expect, test } from '@playwright/test'
import { expectMounted, loginAdmin } from './helpers'

test('内置管理员登录并生成正确的 Cookie', async ({ page }) => {
  await loginAdmin(page)
  const cookies = await page.context().cookies()
  expect(cookies.some((cookie) => cookie.name === 'YIIXCRM_Token')).toBeTruthy()

  await expectMounted(page, '/admin/users')
  await expect(page.getByRole('cell', { name: /小沙鳄Crocodile.*xiaoshae/ })).toBeVisible()
})

test('管理员可以查看和搜索内置权限目录', async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.getByRole('tab', { name: '权限目录' }).click()
  await expect(page).toHaveURL(/\/admin\/permissions$/)
  const table = page.getByRole('table')
  const response = await page.context().request.get('/api/admin/roles/permissions')
  expect(response.ok()).toBeTruthy()
  const codes: string[] = await response.json()
  expect(codes).toContain('posts.delete')
  await expect(table.locator('tbody tr')).toHaveCount(codes.length)
  for (const code of codes) await expect(table.getByRole('cell', { name: code, exact: true })).toBeVisible()

  const search = page.getByRole('textbox', { name: '搜索权限名称、权限码或模块' })
  await search.fill('删除文章')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table.getByRole('cell', { name: 'posts.delete', exact: true })).toBeVisible()
  await expect(page.getByText('共 1 项权限', { exact: true })).toBeVisible()
  await search.fill('permission-that-does-not-exist')
  await expect(table.getByText('没有匹配的权限')).toBeVisible()
  await expect(table.getByRole('button')).toHaveCount(0)
})

test('管理员可以新建角色、修改角色权限并删除角色', async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  await page.getByRole('tab', { name: '角色管理' }).click()
  await expect(page).toHaveURL(/\/admin\/roles$/)

  const name = `测试角色 ${Date.now()}`
  await page.getByRole('button', { name: '新建角色' }).click()
  const create = page.getByRole('dialog', { name: '新建角色' })
  await create.getByLabel('角色名称').fill(name)
  await create.getByRole('checkbox', { name: '创建文章' }).check()
  await create.getByRole('button', { name: '保存更改' }).click()
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toContainText('创建文章')

  await row.getByRole('button', { name: '编辑角色' }).click()
  const edit = page.getByRole('dialog', { name: '编辑角色' })
  await expect(edit.getByRole('checkbox', { name: '创建文章' })).toBeChecked()
  await edit.getByRole('checkbox', { name: '创建文章' }).uncheck()
  await edit.getByRole('checkbox', { name: '编辑文章' }).check()
  await edit.getByRole('button', { name: '保存更改' }).click()
  await expect(row).toContainText('编辑文章')
  await expect(row).not.toContainText('创建文章')

  await row.getByRole('button', { name: '删除角色' }).click()
  const remove = page.getByRole('dialog', { name: '删除角色' })
  await expect(remove).toContainText('已分配该角色的员工将失去此角色授予的权限')
  await remove.getByRole('button', { name: '确认' }).click()
  await expect(row).toHaveCount(0)
})

test('管理员可以给同一个员工分配和撤销业务角色', async ({ page }) => {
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
      const response = await request.post('/api/admin/roles', { data: { name: `${userName}${suffix}`, permissions: [] } })
      expect(response.ok()).toBeTruthy()
      roles.push(await response.json())
    }
    await expectMounted(page, '/admin/users')
    await page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位').fill(userName)
    const row = page.getByRole('row').filter({ hasText: `${userName}@example.local` })
    await row.getByRole('button', { name: '分配角色' }).click()
    const dialog = page.getByRole('dialog', { name: '分配角色' })
    const [first, second] = roles.map((role) => dialog.getByRole('switch', { name: role.name }))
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

test('管理员可以搜索并编辑用户', async ({ page }) => {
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

  await row.getByRole('button', { name: '编辑用户' }).click()
  const dialog = page.getByRole('dialog', { name: '编辑用户' })
  await dialog.getByLabel('姓名', { exact: true }).fill('浏览器测试用户')
  const activeSwitch = dialog.getByRole('switch', { name: '激活' })
  await expect(activeSwitch).toBeChecked()
  await activeSwitch.uncheck()
  await dialog.getByRole('button', { name: '保存更改' }).click()
  await expect(dialog).toBeHidden()
  await expect(row.getByRole('switch')).not.toBeChecked()

  await page.reload()
  await search.fill(userName)
  await search.press('Enter')
  await expect(row).toContainText('浏览器测试用户')
  await row.getByRole('button', { name: '编辑用户' }).click()
  await expect(activeSwitch).not.toBeChecked()
  expect(errors).toEqual([])
})

test('切换员工激活状态时不改变操作按钮样式，也不阻塞其他员工', async ({ page }) => {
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
  const [first, second] = names.map((name) => page.getByRole('row').filter({ hasText: `${name}@example.local` }))
  const firstSwitch = first.locator('input[role="switch"]')
  const secondSwitch = second.getByRole('switch')
  const readButtonStyles = () =>
    page.locator('tbody button').evaluateAll((buttons) =>
      buttons.map((button) => {
        const { backgroundColor, color, opacity } = getComputedStyle(button)
        return [button.hasAttribute('disabled'), backgroundColor, color, opacity]
      })
    )
  await expect(firstSwitch).toBeChecked()
  await expect(secondSwitch).toBeChecked()
  const before = await readButtonStyles()
  try {
    await first.getByRole('switch').press('Space')
    await expect(first).toHaveAttribute('aria-busy', 'true')
    await expect(first.locator('td[inert]')).toHaveCount(2)
    expect(await readButtonStyles()).toEqual(before)
    await expect(secondSwitch).toBeEnabled()
    await secondSwitch.press('Space')
    await expect(secondSwitch).not.toBeChecked()
    await expect(first).toHaveAttribute('aria-busy', 'true')
  } finally {
    firstRequest.resolve()
  }
  await expect(first).not.toHaveAttribute('aria-busy')
  await expect(firstSwitch).toBeChecked()
  await expect(secondSwitch).not.toBeChecked()
})

test('按激活状态筛选时切换开关会更新列表', async ({ page }) => {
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
  await expect(row.getByRole('switch')).toBeChecked()
  await row.getByRole('switch').press('Space')
  await expect(row).toHaveCount(0)
  await status.click()
  await page.getByRole('option', { name: '未激活', exact: true }).click()
  await expect(row.getByRole('switch')).not.toBeChecked()
})

test('新增员工时可留空选填项并选择不激活，编辑时可以清空手机号', async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const userName = `opt${Date.now().toString(36)}`.slice(0, 15)
  await page.getByRole('button', { name: '新增员工' }).click()
  const create = page.getByRole('dialog', { name: '新增员工' })
  await create.getByLabel('姓名', { exact: true }).fill('选填项测试')
  await create.getByLabel('用户名', { exact: true }).fill(userName)
  await create.getByLabel('邮箱', { exact: true }).fill(`${userName}@example.local`)
  await create.getByLabel('密码', { exact: true }).fill('Optional!123')
  await create.getByLabel('确认密码', { exact: true }).fill('Optional!123')
  const activation = create.getByRole('switch', { name: '激活' })
  await expect(activation).toBeChecked()
  await activation.uncheck()
  await create.getByRole('button', { name: '确认', exact: true }).click()
  await expect(create).toBeHidden()

  await page.getByPlaceholder('搜索姓名、用户名、邮箱、手机号或职位').fill(userName)
  const row = page.getByRole('row').filter({ hasText: `${userName}@example.local` })
  await expect(row).toContainText('未分配')
  await expect(row.getByRole('switch')).not.toBeChecked()
  const edit = page.getByRole('dialog', { name: '编辑用户' })
  const save = edit.getByRole('button', { name: '保存更改' })
  await row.getByRole('button', { name: '编辑用户' }).click()
  await edit.getByLabel('手机号').fill('13800138000')
  await save.click()
  await expect(edit).toBeHidden()
  await expect(row).toContainText('13800138000')

  await row.getByRole('button', { name: '编辑用户' }).click()
  await edit.getByLabel('手机号').fill('')
  await save.click()
  await expect(edit).toBeHidden()
  await expect(row).not.toContainText('13800138000')
  await expect(row.getByRole('switch')).not.toBeChecked()
})

test('提交部门时锁定表单但不改变字段样式，失败后可继续编辑', async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const { promise, resolve } = Promise.withResolvers<void>()
  await page.route('**/api/admin/departments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await promise
    await route.fulfill({ status: 400, json: { message: '模拟保存失败' } })
  })

  await page.getByRole('button', { name: '新建部门' }).click()
  const dialog = page.getByRole('dialog', { name: '新建部门' })
  const name = dialog.getByRole('textbox', { name: '部门名称' })
  const leader = dialog.getByRole('combobox', { name: '部门负责人' })
  await name.fill('提交状态回归')
  const fields = await Promise.all([name.elementHandle(), leader.elementHandle()])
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
  } finally {
    resolve()
  }
  await expect(dialog.locator('[inert]')).toHaveCount(0)
  await expect(name).toBeEditable()
})

test('部门下拉先选中再展开，确认才应用，并可取消或选未分配', async ({ page }) => {
  await loginAdmin(page)
  const departments = [
    { id: 'root', name: '测试总部', parentId: null },
    { id: 'sales', name: '测试销售部', parentId: 'root' },
    { id: 'east', name: '测试华东组', parentId: 'sales' },
    { id: 'product', name: '测试产品部', parentId: 'root' },
  ]
  await page.route('**/api/admin/departments/tree', (route) => route.fulfill({ json: departments }))
  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新增员工' }).click()
  const form = page.getByRole('dialog', { name: '新增员工' })
  const trigger = form.getByRole('button', { name: '主属部门', exact: true })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: '主属部门' })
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
  await picker.getByRole('textbox', { name: '搜索部门' }).fill('华东组')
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
  await picker.getByRole('textbox', { name: '搜索部门' }).press('Escape')
  await expect(picker).toBeHidden()
  await expect(form).toBeVisible()
})

test('侧栏再次点击当前部门时只展开或收起，不切换员工范围', async ({ page }) => {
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
  const sidebar = page.getByRole('complementary', { name: '组织架构' })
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

test('部门下拉不改变对话框尺寸，较矮窗口也能滚到最后一项', async ({ page }) => {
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
  await page.getByRole('button', { name: '新增员工' }).click()
  const form = page.getByRole('dialog', { name: '新增员工' })
  const trigger = form.getByRole('button', { name: '主属部门', exact: true })
  const picker = page.getByRole('dialog', { name: '主属部门', exact: true })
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
  const search = picker.getByRole('textbox', { name: '搜索部门' })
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

test('部门负责人选中后可直接再次展开并替换', async ({ page }) => {
  await loginAdmin(page)
  const userName = `lead${Date.now().toString(36)}`.slice(0, 15)
  const response = await page.context().request.post('/api/Admin/Users', {
    data: [{ userName, email: `${userName}@example.local`, password: 'LeaderTest!123' }],
  })
  expect(response.ok()).toBeTruthy()

  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: '新建部门' }).click()
  const dialog = page.getByRole('dialog', { name: '新建部门' })
  const leader = dialog.getByRole('combobox', { name: '部门负责人' })
  await leader.fill(`${userName}@example.local`)
  await page.getByRole('option', { name: userName, exact: true }).click()
  await expect(leader).toHaveValue(userName)
  await expect(leader).toHaveAttribute('aria-expanded', 'false')

  await leader.click()
  await page.getByRole('option', { name: /xiaoshae/ }).click()
  await expect(leader).toHaveValue(/xiaoshae/)
  await expect(leader).toHaveAttribute('aria-expanded', 'false')
})

test('员工对话框可以拖动标题栏并在重新打开时居中', async ({ page }) => {
  await loginAdmin(page)
  await expectMounted(page, '/admin/users')
  const open = page.getByRole('button', { name: '新增员工' })
  const dialog = page.getByRole('dialog', { name: '新增员工' })
  await open.click()
  const handle = dialog.getByRole('heading', { name: '新增员工' })
  await expect(handle).toHaveCSS('cursor', 'grab')
  await handle.hover()
  const title = await handle.boundingBox()
  const before = await dialog.boundingBox()
  if (!title || !before) throw new Error('新增员工对话框未显示')

  await page.mouse.move(title.x + 20, title.y + title.height / 2)
  await page.mouse.down()
  await page.mouse.move(title.x + 80, title.y + title.height / 2 + 20, { steps: 5 })
  await expect(dialog).toHaveCSS('filter', 'opacity(0.64)')
  await page.mouse.up()
  await expect(dialog).toHaveCSS('filter', 'none')
  await expect.poll(async () => (await dialog.boundingBox())!.x).toBeGreaterThan(before.x + 20)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await open.click()
  await expect.poll(async () => (await dialog.boundingBox())!.x).toBeCloseTo(before.x, 0)
})

test('管理员可以打开系统日志页面且无脚本错误', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await loginAdmin(page)
  await expectMounted(page, '/admin/logs')
  await expect(page).toHaveTitle('系统日志 - YIIXCRM')
  await expect(page.getByRole('cell', { name: '信息', exact: true })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'User successfully logged in' }).first()).toContainText(
    'xiaoshae'
  )
  expect(errors).toEqual([])
})
