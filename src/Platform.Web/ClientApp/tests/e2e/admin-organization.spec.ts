import { expect, type Page, test } from '@playwright/test'
import { expectMounted, loginAdmin } from './helpers'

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

test('同名用户按账号区分，缺少姓名或姓名相同时不重复，确认操作只查看后取消', async ({ page }) => {
  await loginAdmin(page)
  await mockUsers(page)
  await expectMounted(page, '/admin/users')
  const protectedRow = page.getByRole('row').filter({ hasText: 'protected-account' })
  await expect(protectedRow.getByRole('switch')).toBeDisabled()
  await expect(protectedRow.getByRole('button', { name: '删除', exact: true })).toBeDisabled()
  for (const { userName, identity } of accounts) {
    const row = page.getByRole('row').filter({ hasText: `${userName}-long-address` })
    const cell = row.getByRole('cell').first()
    await expect(cell.getByTitle(identity, { exact: true })).toBeVisible()
    expect((await cell.locator('p').allTextContents()).join('')).toBe(identity)
    for (const [action, message] of [
      [`为 ${identity} 重置密码`, `你确定重置用户 ${identity} 的密码吗？`],
      ['删除', `你确定要删除用户 ${identity} 吗？`],
    ]) {
      await row.getByRole('button', { name: action, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: action, exact: true })
      await expect(dialog.getByText(message, { exact: true })).toBeVisible()
      await dialog.getByRole('button', { name: '取消', exact: true }).click()
      await expect(dialog).toBeHidden()
    }
  }
})

test('用户长字段只在表格内横滚，首列、激活及行操作始终可见且键盘可达', async ({ page }) => {
  await loginAdmin(page)
  await mockUsers(page)
  await expectMounted(page, '/admin/users')
  const table = page.getByRole('table')
  const row = table.getByRole('row').filter({ hasText: 'sales-east' })
  const viewport = page.locator('[data-scrollarea-viewport]').filter({ has: table })
  const edit = row.getByRole('button', { name: '编辑用户' })
  await expect(edit).toBeVisible()
  for (const width of [1080, 1200, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await viewport.evaluate((el) => el.scrollWidth - el.clientWidth)
    if (width === 1080) expect(overflow).toBeGreaterThan(0)
    if (width === 1440) expect(overflow).toBeLessThanOrEqual(1)
    const cells = row.getByRole('cell')
    await viewport.evaluate((el) => { el.scrollLeft = 0 })
    const initialX = (await cells.nth(2).boundingBox())!.x
    for (const left of [0, overflow]) {
      await viewport.evaluate((el, offset) => { el.scrollLeft = offset }, left)
      expect((await cells.nth(2).boundingBox())!.x).toBeCloseTo(initialX - left, 0)
      for (const index of [0, 6, 7]) {
        const cell = cells.nth(index)
        await expect(cell).toBeInViewport({ ratio: 1 })
        expect(await cell.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })).toBe(true)
        expect((await cell.boundingBox())!.x).toBeCloseTo((await table.getByRole('columnheader').nth(index).boundingBox())!.x, 0)
      }
      await row.getByRole('switch').press('Tab')
      await expect(edit).toBeFocused()
      await expect(edit).toBeInViewport({ ratio: 1 })
    }
  }
})

const parent = '华东大区跨部门项目联合管理组'.repeat(3)
const child = '海外协作与交付组'.repeat(4)
const groups = [
  { id: 'root', name: '总部', parentId: null },
  { id: 'parent', name: parent, parentId: 'root' },
  { id: 'child', name: child, parentId: 'parent' },
]

async function mockOrganization(page: Page) {
  await page.route('**/api/admin/departments/tree', (route) => route.fulfill({ json: groups }))
  await page.route('**/api/admin/users?*', (route) => route.fulfill({ json: { data: [], total: 0, length: 0 } }))
  await page.route('**/api/admin/users/search*', (route) => route.fulfill({ json: { data: [], total: 0, length: 0 } }))
  await page.route('**/api/admin/role-groups', (route) => route.fulfill({ json: groups }))
  await page.route('**/api/admin/roles', (route) => route.fulfill({ json: [
    { id: 'a', name: '销售主管', groupId: 'child', permissions: [] },
    { id: 'b', name: '售后主管', groupId: 'child', permissions: [] },
    { id: 'c', name: '销售助理', groupId: null, permissions: [] },
  ] }))
}

for (const [path, group, all] of [['users', '用户组', '全部用户'], ['roles', '角色组', '全部角色']]) {
  test(`新建${group}使用选中实体作上级，全部和未分配回到根组`, async ({ page }) => {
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

test('角色树只计直属，列表按含下级范围和搜索计数，键盘与悬停可查完整路径', async ({ page }) => {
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
  await page.getByRole('table').getByText(child, { exact: true }).hover()
  await expect(page.getByRole('tooltip', { name: path })).toHaveCount(1)
  await sidebar.getByRole('button', { name: '未分配' }).click()
  await expect(status).toHaveText('匹配 1 个角色')
  await expect(page.getByRole('cell', { name: '销售助理' })).toBeVisible()
})
