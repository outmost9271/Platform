import { expect, type Locator, type Page } from '@playwright/test'

const adminPassword = process.env.PLATFORM_TEST_ADMIN_PASSWORD ?? 'LocalE2eOnly!926'

export function themeColor(page: Page, token: string) {
  return page.evaluate((name) => {
    const sample = document.createElement('span')
    sample.hidden = true
    sample.style.color = `var(${name})`
    document.body.append(sample)
    const color = getComputedStyle(sample).color
    sample.remove()
    return color
  }, token)
}

export async function loginAdmin(page: Page) {
  await page.goto('/account/login')
  await page.getByLabel('用户名或邮箱').fill('xiaoshae')
  await page.locator('#your-password').fill(adminPassword)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL('/reports')
  await expect(page).toHaveTitle('日报 - YIIXCRM')
}

export async function expectReportPanel(page: Page, name: '日报' | '周报' = '日报', signedIn = true) {
  await expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true')
  const panel = page.getByRole('tabpanel', { name, exact: true })
  if (name === '日报') {
    if (signedIn) await expect(panel.getByLabel('日报日期')).toBeVisible()
    else await expect(panel.getByRole('link', { name: '登录' })).toBeVisible()
    return
  }
  // 周报空面板可以没有高度；同时排除无文字的图标、输入框等子元素。
  await expect(panel).toBeEmpty()
  await expect(panel.locator(':scope > *')).toHaveCount(0)
}

export function customerOverview(contactCount = 0) {
  return {
    today: '2026-02-28',
    contacts: { total: contactCount, employed: 0, notEmployed: contactCount, unknown: 0, complete: contactCount },
    projects: null,
    tickets: {
      total: 0, active: 0, completed: 0, longestOpenDays: null, recent: 0,
      levels: ['P1', 'P2', 'P3', 'P4'].map((priority) => ({ priority, active: 0, completed: 0 })),
    },
    followUps: { total: 0, thisMonth: 0, latest: [] },
  }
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
