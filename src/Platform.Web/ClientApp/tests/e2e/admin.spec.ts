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
  await dialog.getByRole('button', { name: '保存更改' }).click()
  await expect(dialog).toBeHidden()

  await page.reload()
  await search.fill(userName)
  await search.press('Enter')
  await expect(row).toContainText('浏览器测试用户')
  expect(errors).toEqual([])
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
