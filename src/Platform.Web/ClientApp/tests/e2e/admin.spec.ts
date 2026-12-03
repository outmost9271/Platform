import { expect, test } from '@playwright/test'
import { expectMounted, loginAdmin } from './helpers'

test('内置管理员登录并生成正确的 Cookie', async ({ page }) => {
  await loginAdmin(page)
  const cookies = await page.context().cookies()
  expect(cookies.some((cookie) => cookie.name === 'YIIXCRM_Token')).toBeTruthy()

  await expectMounted(page, '/admin/users')
  await expect(page.getByRole('cell', { name: /小沙鳄Crocodile.*xiaoshae/ })).toBeVisible()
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

  await row.getByRole('button').first().click()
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
  await row.getByRole('button').first().click()
  await expect(activeSwitch).not.toBeChecked()
  expect(errors).toEqual([])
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
  await row.getByRole('button').first().click()
  await edit.getByLabel('手机号').fill('13800138000')
  await save.click()
  await expect(edit).toBeHidden()
  await expect(row).toContainText('13800138000')

  await row.getByRole('button').first().click()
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
  await expect(page.getByRole('row').filter({ hasText: 'User successfully logged in' }).first()).toContainText('xiaoshae')
  expect(errors).toEqual([])
})
