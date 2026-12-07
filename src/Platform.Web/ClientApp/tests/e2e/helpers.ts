import { expect, type Page } from '@playwright/test'

const adminPassword = process.env.PLATFORM_TEST_ADMIN_PASSWORD ?? 'LocalE2eOnly!926'

export async function loginAdmin(page: Page) {
  await page.goto('/account/login')
  await page.getByLabel('用户名或邮箱').fill('xiaoshae')
  await page.locator('#your-password').fill(adminPassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).not.toHaveURL(/\/account\/login/)
  await expect(page.locator('body')).toContainText('YIIXCRM')
}

export async function expectMounted(page: Page, path: string) {
  await page.goto(path)
  await expect(page.locator('#root')).not.toBeEmpty()
  await expect(page).toHaveTitle(/YIIXCRM$/)
}
