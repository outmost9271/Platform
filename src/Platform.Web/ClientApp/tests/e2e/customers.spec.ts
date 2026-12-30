import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { mockMember } from './helpers'

test.beforeEach(mockMember)

for (const scheme of ['light', 'dark'] as const) {
  test(`navigation-${scheme}`, { tag: `@客户导航和页面：${scheme}` }, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.setViewportSize({ width: desktopMinWidth, height: 844 })
    await page.route('**/api/customers?*', (route) => route.fulfill({ json: { items: [], page: 1, total: 0, requestToken: 'test' } }))
    await page.goto('/reports')
    const entry = page.getByRole('link', { name: '往来单位', exact: true })
    await expect(entry).toBeVisible()
    await entry.click()
    await expect(page).toHaveURL(/\/customers$/)
    const checkHeading = async () => {
      await expect(entry).toHaveAttribute('aria-current', 'location')
      await expect(entry).toBeInViewport({ ratio: 1 })
      const title = page.getByRole('heading', { level: 1 })
      await expect(title).toHaveCount(1)
      await expect(title).toHaveAccessibleName('往来单位')
      await expect(title).toBeVisible()
      await expect(page.getByRole('tablist', { name: '往来单位' })).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    }
    await checkHeading()
    await expect(page.getByRole('link', { name: '登录后查看和新增客户' })).toHaveCount(0)
    await expect(page).toHaveTitle(/^客户 - /)
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload()
    await checkHeading()
    await expect(page).toHaveTitle(/^客户 - /)
  })
}
