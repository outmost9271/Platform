import { expect, type Locator, type Page, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectMounted, loginAdmin } from './helpers'

const centerY = (locator: Locator) => locator.evaluate((element) => {
  const { top, height } = element.getBoundingClientRect()
  return top + height / 2
})

const accounts = [
  { userName: 'sales-east', realName: '李明', identity: '李明（sales-east）' },
  { userName: 'sales-west', realName: '李明', identity: '李明（sales-west）' },
  { userName: 'only-login', realName: null, identity: 'only-login' },
  { userName: 'same', realName: ' same ', identity: 'same' },
]

async function mockUsers(page: Page) {
  const data = [
    ...accounts.map(({ userName, realName }) => ({
      id: userName, userName, realName, active: true, role: 'User',
      email: `${userName}-${'long-address-'.repeat(5)}@example.test`, position: '高级业务顾问'.repeat(10),
    })),
    { id: 'builtin', userName: 'protected-account', role: 'Admin', active: true, isBuiltInAdministrator: true },
  ]
  await page.route('**/api/admin/users?*', (route) => route.fulfill({ json: { data, length: data.length, total: data.length } }))
  await page.route('**/api/admin/users/**', (route) => route.abort())
  await page.route('**/api/admin/departments/tree', (route) => route.fulfill({ json: [] }))
}

test('duplicate-names', { tag: '@同名用户按账号区分，缺少姓名或姓名相同时不重复，确认操作只查看后取消' }, async ({ page }) => {
  await loginAdmin(page)
  await mockUsers(page)
  await expectMounted(page, '/admin/users')
  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader', { name: '操作' })).toHaveCount(0)
  await table.getByRole('button', { name: 'protected-account', exact: true }).click()
  const protectedUser = page.getByRole('dialog', { name: 'protected-account', exact: true })
  await expect(protectedUser.getByRole('switch', { name: '激活' })).toBeDisabled()
  await expect(protectedUser.getByRole('button', { name: '删除', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(protectedUser).toBeHidden()
  for (const { userName, identity } of accounts) {
    const row = page.getByRole('row').filter({ hasText: `${userName}-long-address` })
    const trigger = row.getByRole('button', { name: identity, exact: true })
    await expect(row.getByRole('button')).toHaveCount(1)
    await expect(trigger).toHaveAttribute('title', identity)
    await expect(trigger).toHaveText(identity)
    await trigger.click()
    const details = page.getByRole('dialog', { name: identity, exact: true })
    await expect(details).toContainText(`${userName}-long-address`)
    for (const [action, message] of [
      [`为 ${identity} 重置密码`, `你确定重置用户 ${identity} 的密码吗？`],
      ['删除', `你确定要删除用户 ${identity} 吗？`],
    ]) {
      await details.getByRole('button', { name: action, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: action, exact: true })
      await expect(dialog.getByText(message, { exact: true })).toBeVisible()
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(dialog).toBeHidden()
      await expect(details).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(details).toBeHidden()
  }
})

test('user-table-scroll', { tag: '@用户长字段只在表格内横滚，首尾单元格与键盘均可打开同一用户详情' }, async ({ page }) => {
  await loginAdmin(page)
  await mockUsers(page)
  await expectMounted(page, '/admin/users')
  const table = page.getByRole('table')
  const row = table.getByRole('row').filter({ hasText: 'sales-east' })
  const viewport = page.locator('[data-scrollarea-viewport]').filter({ has: table })
  const trigger = row.getByRole('button', { name: accounts[0].identity })
  const details = page.getByRole('dialog', { name: accounts[0].identity })
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(row.getByRole('switch')).toHaveCount(0)
  await expect(row.getByRole('cell')).toHaveCount(7)
  const badge = row.locator('.mantine-Badge-root')
  await expect(badge).toHaveCSS('height', '20px')
  const fieldY = await centerY(row.getByRole('cell').nth(2).locator('p'))
  for (const item of [badge, row.getByRole('cell').last().locator('p')]) {
    expect(await centerY(item)).toBeCloseTo(fieldY, 0)
  }
  for (const [width, narrow] of [[desktopMinWidth, true], [desktopMinWidth, false], [1440, false]] as const) {
    await page.setViewportSize({ width, height: 900 })
    // Constrain just the table, without suspending the desktop.
    await viewport.evaluate((el, limit) => { el.style.maxWidth = limit }, narrow ? '700px' : '')
    const overflow = await viewport.evaluate((el) => el.scrollWidth - el.clientWidth)
    if (narrow) expect(overflow).toBeGreaterThan(0)
    if (width === 1440) expect(overflow).toBeLessThanOrEqual(1)
    const cells = row.getByRole('cell')
    await viewport.evaluate((el) => { el.scrollLeft = 0 })
    const initialX = (await cells.nth(2).boundingBox())!.x
    for (const [left, index] of [[0, 0], [overflow, 6]]) {
      await viewport.evaluate((el, offset) => { el.scrollLeft = offset }, left)
      expect((await cells.nth(2).boundingBox())!.x).toBeCloseTo(initialX - left, 0)
      const cell = cells.nth(index)
      await expect(cell).toBeInViewport({ ratio: 1 })
      const rect = (await cell.boundingBox())!
      expect(rect.x).toBeCloseTo((await table.getByRole('columnheader').nth(index).boundingBox())!.x, 0)
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
      await expect(details.getByRole('switch', { name: '激活' })).toBeChecked()
      await expect(details.getByRole('button', { name: '编辑用户' })).toBeEnabled()
      await page.keyboard.press('Escape')
      await expect(details).toBeHidden()
    }
  }
  await trigger.press('Tab')
  const next = table.getByRole('button', { name: accounts[1].identity })
  await expect(next).toBeFocused()
  await next.press('Enter')
  await expect(page.getByRole('dialog', { name: accounts[1].identity })).toBeVisible()
})

const parent = '华东大区跨部门项目联合管理组'.repeat(3)
const child = '海外协作与交付组'.repeat(4)
const groups = [
  { id: 'root', name: '总部', parentId: null },
  { id: 'parent', name: parent, parentId: 'root', leaderName: '区域负责人' },
  { id: 'child', name: child, parentId: 'parent' },
]

async function mockOrganization(page: Page) {
  await page.route('**/api/admin/departments/tree', (route) => route.fulfill({ json: groups }))
  await page.route('**/api/admin/users?*', (route) => route.fulfill({ json: { data: [], total: 0, length: 0 } }))
  await page.route('**/api/admin/users/search*', (route) => route.fulfill({ json: { data: [], total: 0, length: 0 } }))
  await mockRoles(page)
}

async function mockRoles(page: Page) {
  await page.route('**/api/admin/role-groups', (route) => route.fulfill({ json: groups }))
  await page.route('**/api/admin/roles', (route) => route.fulfill({ json: [
    { id: 'a', name: '销售主管', groupId: 'child', permissions: [] },
    { id: 'b', name: '售后主管', groupId: 'child', permissions: [] },
    { id: 'c', name: '销售助理', groupId: null, permissions: [] },
  ] }))
}

test('direct-grant', { tag: '@直接授权期间禁止关闭，取消编辑退场时授权区不先消失' }, async ({ page }) => {
  await loginAdmin(page)
  await mockUsers(page)
  await mockRoles(page)
  let granted = false
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/admin/roles/users/sales-east/assignment', (route) =>
    route.fulfill({ json: { direct: granted ? ['a'] : [], inherited: [], groups: [] } }))
  await page.route('**/api/admin/roles/users/sales-east/a', async (route) => {
    await gate.promise
    granted = true
    await route.fulfill({ status: 200 })
  })
  await page.goto('/admin/users')
  await page.getByRole('button', { name: accounts[0].identity }).click()
  const details = page.getByRole('dialog', { name: accounts[0].identity })
  await details.getByRole('button', { name: '编辑用户' }).click()
  const dialog = page.getByRole('dialog', { name: '编辑用户' })
  const region = dialog.getByRole('region', { name: '业务角色' })
  const role = region.getByRole('switch', { name: '销售主管' })
  try {
    await role.press('Space')
    await expect(dialog).toHaveAttribute('aria-busy', 'true')
    await expect(dialog.getByRole('button', { name: '关闭窗口' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveAttribute('data-dialog-layer', 'true')
  } finally {
    gate.resolve()
  }
  await expect(role).toBeChecked()
  await region.evaluate((section) => {
    const dialog = section.closest('[role="dialog"]')!
    const observer = new MutationObserver(() => {
      if (!dialog.isConnected) return observer.disconnect()
      if (!section.isConnected) document.body.dataset.lostAssignment = 'true'
    })
    observer.observe(dialog, { childList: true, subtree: true })
  })
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(details).toBeVisible()
  await expect(page.locator('body')).not.toHaveAttribute('data-lost-assignment', 'true')
  expect(granted).toBe(true)
})

test('user-layout', { tag: '@编辑用户时头像与两个输入框居中，继承说明和多行角色路径不推低开关' }, async ({ page }) => {
  await loginAdmin(page)
  await mockUsers(page)
  await mockRoles(page)
  await page.route('**/api/admin/roles/users/sales-east/assignment', (route) =>
    route.fulfill({ json: { direct: [], inherited: ['a'], groups: [] } }))
  await expectMounted(page, '/admin/users')
  await page.getByRole('button', { name: accounts[0].identity }).click()
  await page.getByRole('dialog', { name: accounts[0].identity }).getByRole('button', { name: '编辑用户' }).click()
  const dialog = page.getByRole('dialog', { name: '编辑用户' })
  const section = dialog.getByRole('region', { name: '业务角色' })
  await expect(section.getByText('已从用户组或角色组继承')).toBeVisible()
  const path = `总部 / ${parent} / ${child}`
  await expect(section.getByText(path, { exact: true })).toBeVisible()
  await expect.poll(async () => {
    const avatarY = await centerY(dialog.locator('.mantine-Avatar-root'))
    const nameY = await centerY(dialog.getByLabel('姓名', { exact: true }))
    const accountY = await centerY(dialog.getByRole('textbox', { name: /^用户名/ }))
    return Math.max(Math.abs(avatarY - nameY), Math.abs(avatarY - accountY))
  }).toBeLessThan(1)
  for (const name of ['销售主管', path]) {
    const item = section.locator('label').filter({ has: page.getByRole('switch', { name }) })
    const label = item.locator('.mantine-Switch-label')
    const firstLine = await label.evaluate((element) => {
      const { top, height } = element.getBoundingClientRect()
      const line = parseFloat(getComputedStyle(element).lineHeight)
      return { y: top + line / 2, lines: height / line }
    })
    if (name === path) expect(firstLine.lines).toBeGreaterThan(1.5)
    expect(await centerY(item.locator('.mantine-Switch-track'))).toBeCloseTo(firstLine.y, 0)
  }
})

for (const [path, group, all] of [['users', '用户组', '全部用户'], ['roles', '角色组', '全部角色']]) {
  test(`${path}-scope-layout`, { tag: `@${group}切换长短范围时双栏标题与搜索各自同排且不跳动` }, async ({ page }) => {
    await loginAdmin(page)
    await mockOrganization(page)
    await expectMounted(page, `/admin/${path}`)
    const sidebar = page.getByRole('complementary').filter({ has: page.getByRole('tree') })
    const sidebarTitle = sidebar.getByRole('heading', { level: 3 })
    const search = page.getByRole('textbox', { name: path === 'users' ? /搜索姓名/ : '搜索角色名称' })
    await expect(sidebarTitle).toBeVisible()
    for (const width of [desktopMinWidth, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const titleY = await centerY(sidebarTitle)
      const searchY = await centerY(search)
      for (const scope of [parent, '未分配', all]) {
        await sidebar.getByText(scope, { exact: true }).click()
        const title = page.getByRole('heading', { name: scope, exact: true, level: 3 })
        await expect(title).toBeVisible()
        if (path === 'users' && scope === parent) await expect(page.getByText('区域负责人', { exact: true })).toBeVisible()
        for (const heading of [sidebarTitle, title]) expect(await centerY(heading)).toBeCloseTo(titleY, 0)
        for (const field of [sidebar.getByRole('textbox'), search]) expect(await centerY(field)).toBeCloseTo(searchY, 0)
      }
    }
  })

  test(`${path}-parent`, { tag: `@新建${group}使用选中实体作上级，全部和未分配回到根组` }, async ({ page }) => {
    await loginAdmin(page)
    await mockOrganization(page)
    await expectMounted(page, `/admin/${path}`)
    const sidebar = page.getByRole('complementary').filter({ has: page.getByRole('tree') })
    const add = sidebar.getByRole('button', { name: `新建${group}`, exact: true })
    const dialog = page.getByRole('dialog', { name: `新建${group}` })
    for (const [scope, expected] of [['总部', '总部'], [parent, parent], ['未分配', '总部'], [all, '总部']]) {
      await sidebar.getByText(scope, { exact: true }).click()
      await add.click()
      await expect(dialog.getByRole('button', { name: `上级${group}` })).toHaveText(expected)
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(dialog).toBeHidden()
    }
  })
}

test('role-tree-counts', { tag: '@角色树只计直属，列表按含下级范围和搜索计数，键盘与悬停可查完整路径' }, async ({ page }) => {
  await loginAdmin(page)
  await mockOrganization(page)
  await expectMounted(page, '/admin/roles')
  const sidebar = page.getByRole('complementary', { name: '角色架构' })
  const status = page.getByRole('status').filter({ hasText: '个角色' })
  await expect(sidebar.getByText('数字为直属角色数，不含下级')).toBeVisible()
  await expect(status).toHaveText('匹配 3 个角色')
  const root = sidebar.locator('[role=treeitem][data-value=root]')
  const group = sidebar.locator('[role=treeitem][data-value=parent]')
  await root.press('ArrowDown')
  await expect(group).toBeFocused()
  await expect(page.getByRole('tooltip', { name: `总部 / ${parent}` })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(group.getByTitle('直属角色：0 个')).toHaveText('0')
  await expect(status).toHaveText('含下级，匹配 2 个角色')
  await page.keyboard.press('Enter')
  await sidebar.getByText(child, { exact: true }).hover()
  const path = `总部 / ${parent} / ${child}`
  await expect(page.getByRole('tooltip', { name: path })).toBeVisible()
  await page.getByRole('textbox', { name: '搜索角色名称' }).fill('销售')
  await expect(status).toHaveText('含下级，匹配 1 个角色')
  await expect(group.getByTitle('直属角色：0 个')).toHaveText('0')
  await expect(sidebar.getByTitle('直属角色：2 个')).toHaveText('2')
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1)
  await expect(page.getByRole('cell', { name: '销售主管' })).toBeVisible()
  const role = page.getByRole('row').filter({ hasText: '销售主管' })
  await expect(role.getByText(child, { exact: true })).toBeVisible()
  await role.hover()
  await expect(page.getByRole('tooltip', { name: path })).toHaveCount(1)
  await role.getByRole('button', { name: '销售主管' }).press('Enter')
  const details = page.getByRole('dialog', { name: '销售主管', exact: true })
  await expect(details.getByText(path, { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await sidebar.getByRole('button', { name: '未分配' }).click()
  await expect(status).toHaveText('匹配 1 个角色')
  await expect(page.getByRole('cell', { name: '销售助理' })).toBeVisible()
})
