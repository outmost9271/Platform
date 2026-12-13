import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/utils/breakpoints'
import { expectMounted, loginAdmin } from './helpers'

test('首页、默认文章和关于页使用正确的平台默认内容', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await expectMounted(page, '/')
  const welcomePost = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'Welcome to YIIXCRM!', exact: true }),
  })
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

test('密码可见性与翻页图标提供本地化操作名', async ({ page }) => {
  await expectMounted(page, '/account/login')
  const visibility = page.getByRole('button', { name: '显示或隐藏密码' })
  await expect(visibility).toHaveAttribute('aria-pressed', 'false')
  await visibility.press('Space')
  await expect(visibility).toHaveAttribute('aria-pressed', 'true')
  // Only multi-page feeds render pagination controls.
  const posts = Array.from({ length: 11 }, (_, i) => ({
    id: String(i).padStart(8, '0'), title: `分页公告 ${i + 1}`, summary: '分页验证', time: 1700000000000,
  }))
  await page.route('**/api/posts', (route) => route.fulfill({ json: posts }))
  await page.goto('/posts')
  for (const name of ['首页', '上一页', '下一页', '末页']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: '末页', exact: true }).click()
  await expect(page.getByRole('heading', { name: '分页公告 11', exact: true })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(1)
  await loginAdmin(page)
  await page.goto('/admin/logs')
  await expect(page.getByRole('button', { name: '上一页', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '下一页', exact: true })).toBeVisible()
})

test('最小桌面宽度下项目和线索的刷新与搜索框同行，工单空态不重复新增操作', async ({ page }) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  for (const path of ['/projects', '/projects/leads']) {
    await page.goto(path)
    const search = page.getByRole('textbox', { name: /^搜索/ })
    const refresh = page.getByRole('button', { name: '刷新', exact: true })
    await expect(search).toBeVisible()
    await expect(refresh).toBeVisible()
    expect(Math.abs((await search.boundingBox())!.y - (await refresh.boundingBox())!.y)).toBeLessThan(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(desktopMinWidth)
  }
  await page.route(/\/api\/service-tickets(?:\?.*)?$/, (route) => route.fulfill({
    json: { items: [], total: 0, page: 1, requestToken: 'example', businessToday: '2026-12-11' },
  }))
  await page.goto('/reports?section=service-tickets')
  await expect(page.getByText('暂无服务工单', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '新增服务工单', exact: true })).toHaveCount(1)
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
