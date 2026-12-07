import { expect, test } from '@playwright/test'
import { expectMounted, loginAdmin } from './helpers'

test('首页、默认文章和关于页使用正确的平台默认内容', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await expectMounted(page, '/')
  const welcomePost = page.getByRole('heading', { name: 'Welcome to YIIXCRM!', exact: true }).locator('..')
  await expect(welcomePost.getByText('YIIXCRM 客户管理系统', { exact: true })).toBeVisible()
  await expect(page).toHaveTitle('YIIXCRM')
  await expect(page.locator('body')).not.toContainText('::CTF')
  await expect(page.getByRole('img', { name: 'YIIXCRM' }).first()).toBeVisible()
  const favicon = page.locator('link[rel="icon"]')
  await expect(favicon).toHaveAttribute('href', '/favicon.webp')
  const iconResponse = await page.request.get('/favicon.webp')
  expect(iconResponse.ok()).toBeTruthy()
  expect(iconResponse.headers()['content-type']).toContain('image/webp')
  await expect
    .poll(async () => {
      const databases = await page.evaluate<{ name?: string }[]>('indexedDB.databases()')
      return databases.map((database) => database.name)
    })
    .toContain('platform-cache')

  await welcomePost.getByRole('link', { name: /查看详情/ }).click()
  await expect(page).toHaveURL(/\/posts\/[\w-]{8}$/)
  await expect(page.locator('body')).toContainText('项目基于 AGPL-3.0 许可证。')

  await expectMounted(page, '/about')
  await expect(page.locator('body')).toContainText('客户管理系统')
  await expect(page.getByRole('img', { name: 'YIIXCRM' }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('配置接口不可用时仍显示默认标题与标语', async ({ page }) => {
  await page.route('**/api/config', (route) => route.fulfill({ status: 503, json: {} }))
  await expectMounted(page, '/')
  await expect(page).toHaveTitle('YIIXCRM')
  await expect(page.getByRole('heading', { name: /客户管理系统/ })).toBeVisible()
})

test('平台设置显示名称说明、标语、摘要和新图标', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await loginAdmin(page)
  await expectMounted(page, '/admin/settings')
  await expect(page.locator('body')).toContainText('用于页面标题和系统展示')
  await expect(page.locator('body')).not.toContainText('::CTF')

  await expect(page.getByLabel('平台名称')).toHaveValue('YIIXCRM')
  await expect(page.getByLabel('平台标语')).toHaveValue('客户管理系统')
  await expect(page.getByLabel('平台摘要')).toHaveValue('YIIXCRM 客户管理系统')
  await expect(page.getByRole('img', { name: 'YIIXCRM' }).first()).toBeVisible()
  expect(errors).toEqual([])
})
