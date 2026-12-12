import { expect, test } from '@playwright/test'

for (const scheme of ['light', 'dark'] as const) {
  test(`客户导航和页面：${scheme}`, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.goto('/')
    const entry = page.getByRole('link', { name: '客户管理', exact: true })
    await expect(entry).toBeVisible()
    await entry.click()
    await expect(page).toHaveURL(/\/customers$/)
    const checkHeading = async () => {
      await expect(entry).toHaveAttribute('aria-current', 'location')
      const title = page.getByRole('heading', { name: '客户', exact: true })
      await expect(title).toHaveCount(1)
      await expect(title).toBeVisible()
      await expect(page.getByRole('tab', { name: '客户', exact: true })).toHaveCount(0)
      await expect(page.getByRole('tablist', { name: '客户管理' })).toHaveCount(0)
    }
    await checkHeading()
    await expect(page.getByRole('link', { name: '登录后查看和新增客户' })).toBeVisible()
    await expect(page).toHaveTitle(/^客户 - /)
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
    await page.reload()
    await checkHeading()
    await expect(page).toHaveTitle(/^客户 - /)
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
