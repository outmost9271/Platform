import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectMounted, loginAdmin } from './helpers'

test('default-brand', { tag: '@汇报页使用默认平台名称、标志和站点图标' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await expectMounted(page, '/reports')
  await expect(page).toHaveTitle('日报与周报 - YIIXCRM')
  await expect(page.locator('body')).not.toContainText('::CTF')
  await expect(page.locator('[data-modal-workspace-sidebar]').getByRole('img', { name: 'YIIXCRM' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('img', { name: 'YIIXCRM' })).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('汇报')
  const favicon = page.locator('link[rel="icon"]')
  await expect(favicon).toHaveAttribute('href', '/favicon.webp')
  const iconResponse = await page.request.get('/favicon.webp')
  expect(iconResponse.ok()).toBeTruthy()
  expect(iconResponse.headers()['content-type']).toContain('image/webp')
  expect(errors).toEqual([])
})

test('localized-actions', { tag: '@密码可见性与翻页图标提供本地化操作名' }, async ({ page }) => {
  await expectMounted(page, '/account/login')
  const visibility = page.getByRole('button', { name: '显示或隐藏密码' })
  await expect(visibility).toHaveAttribute('aria-pressed', 'false')
  await visibility.press('Space')
  await expect(visibility).toHaveAttribute('aria-pressed', 'true')

  await loginAdmin(page)
  await page.goto('/admin/logs')
  await expect(page.getByRole('button', { name: '上一页', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '下一页', exact: true })).toBeVisible()
})

test('compact-toolbar', { tag: '@最小桌面宽度下项目和线索的刷新与搜索框同行，工单空态不重复新增操作' }, async ({ page }) => {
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

test('brand-fallback', { tag: '@配置接口不可用时标题与侧栏仍显示默认品牌' }, async ({ page }) => {
  await page.route('**/api/config', (route) => route.fulfill({ status: 503, json: {} }))
  await expectMounted(page, '/reports')
  await expect(page).toHaveTitle('日报与周报 - YIIXCRM')
  await expect(page.getByRole('link', { name: 'YIIXCRM · 汇报', exact: true })).toHaveAttribute('href', '/reports')
})

test('branding-fields', { tag: '@平台设置保留名称说明、摘要和图标，不再提供标语和页脚字段' }, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  await loginAdmin(page)
  await expectMounted(page, '/admin/settings')
  await expect(page.locator('body')).toContainText('用于页面标题和系统展示')
  await expect(page.locator('body')).not.toContainText('::CTF')

  await expect(page.getByLabel('平台名称')).toHaveValue('YIIXCRM')
  await expect(page.getByLabel(/平台标语|页脚附加信息/)).toHaveCount(0)
  await expect(page.getByLabel('平台摘要')).toHaveValue('YIIXCRM 客户管理系统')
  await expect(page.getByRole('img', { name: 'YIIXCRM' }).first()).toBeVisible()
  expect(errors).toEqual([])
})
