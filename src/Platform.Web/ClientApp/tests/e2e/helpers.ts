import { expect, type Locator, type Page } from '@playwright/test'

const adminPassword = process.env.PLATFORM_TEST_ADMIN_PASSWORD ?? 'LocalE2eOnly!926'

export async function loginAdmin(page: Page) {
  await page.goto('/account/login')
  await page.getByLabel('用户名或邮箱').fill('xiaoshae')
  await page.locator('#your-password').fill(adminPassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).not.toHaveURL(/\/account\/login/)
  await expect(page.locator('body')).toContainText('YIIXCRM')
}

// Measure the controls themselves, not wrappers that can include labels, hints or errors.
export async function expectCenteredRow(...items: Locator[]) {
  await Promise.all(items.map((item) => expect(item).toBeVisible()))
  const measure = () => Promise.all(items.map(async (item) => (await item.boundingBox())!))
  let boxes: Awaited<ReturnType<typeof measure>> = []
  await expect.poll(async () => {
    boxes = await measure()
    const centers = boxes.map(({ y, height }) => y + height / 2)
    return Math.max(...centers) - Math.min(...centers)
  }, { message: `垂直中心应对齐：${items.join('、')}` }).toBeLessThan(1)
  return boxes
}

export async function expectMounted(page: Page, path: string) {
  await page.goto(path)
  await expect(page.locator('#root')).not.toBeEmpty()
  await expect(page).toHaveTitle(/YIIXCRM$/)
}
