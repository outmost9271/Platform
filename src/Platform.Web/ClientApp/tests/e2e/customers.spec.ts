import { expect, test } from '@playwright/test'

for (const scheme of ['light', 'dark'] as const) {
  test(`客户导航和页面：${scheme}`, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.goto('/')
    const entry = page.getByRole('link', { name: '客户管理', exact: true })
    await expect(entry).toBeVisible()
    await entry.click()
    await expect(page).toHaveURL(/\/customers$/)
    await expect(entry).toHaveAttribute('aria-current', 'location')
    await expect(page.getByRole('tab', { name: '客户', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('heading', { name: '客户', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: '登录后查看和新增客户' })).toBeVisible()
    await expect(page).toHaveTitle(/^客户 - /)
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
    await page.reload()
    await expect(page.getByRole('tab', { name: '客户', exact: true })).toBeVisible()
  })
}

test('窄屏可以通过菜单进入客户页面', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customers')
  await page.locator('.mantine-Burger-root').click()
  await page.getByRole('menuitem', { name: '客户管理', exact: true }).click()
  await expect(page.getByRole('heading', { name: '客户', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
