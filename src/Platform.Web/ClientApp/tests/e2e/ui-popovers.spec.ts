import { expect, test } from '@playwright/test'

const cases = [
  { scheme: 'light', width: 1706, height: 915 },
  { scheme: 'dark', width: 1200, height: 560 },
  { scheme: 'light', width: 320, height: 740 },
] as const

for (const { scheme, width, height } of cases) {
  test(`日期浮层实际可点击且无裁切：${scheme}-${width}`, async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
    await page.setViewportSize({ width, height })
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'popover-test-user' } }))
    await page.route('**/api/service-tickets**', (route) =>
      route.fulfill({
        json: route.request().url().includes('/options/')
          ? []
          : { items: [], total: 0, page: 1, requestToken: 'token', businessToday: '2026-12-11' },
      })
    )
    await page.goto('/reports?section=service-tickets')
    await page.getByRole('button', { name: '新增服务工单', exact: true }).first().click()
    const modal = page.getByRole('dialog', { name: '新增服务工单', exact: true })
    const date = modal.getByLabel('处理开始日期', { exact: true })
    await expect(date).toHaveText('2026年12月11日')
    await date.click()
    const dropdown = page.locator('.mantine-Popover-dropdown').filter({ visible: true })
    const header = page.locator('.mantine-DatePickerInput-calendarHeaderLevel')
    await expect(header).toBeVisible()
    expect(
      await header.evaluate((node) => {
        const rect = node.getBoundingClientRect()
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
      })
    ).toBe(true)
    const box = (await dropdown.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(height)
    await page.screenshot({ path: testInfo.outputPath('calendar-open.png'), animations: 'disabled' })
    await header.click()
    await expect(page.getByRole('button', { name: '12月', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '12月', exact: true }).click()
    await page.getByRole('button', { name: '2026-12-10', exact: true }).click()
    await expect(date).toHaveText('2026年12月10日')
    await expect(modal).toBeVisible()
    await date.click()
    await expect(dropdown).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dropdown).toHaveCount(0)
    await expect(modal).toBeVisible()
    if (width > 390) {
      const handle = (await modal.locator('[data-drag-handle]').boundingBox())!
      await page.mouse.move(handle.x + 100, handle.y + 20)
      await page.mouse.down()
      await page.mouse.move(handle.x + 240, handle.y + 70, { steps: 8 })
      await page.mouse.up()
      await page.setViewportSize({ width: 320, height: 740 })
      await expect
        .poll(async () => {
          const rect = (await modal.boundingBox())!
          return rect.x >= 0 && rect.x + rect.width <= 320
        })
        .toBe(true)
    }
    const menu = page.getByRole('button', { name: '打开导航菜单', exact: true })
    await modal.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('dialog', { name: '有未保存内容' }).getByRole('button', { name: '放弃修改', exact: true }).click()
    await expect(modal).not.toBeVisible()
    await expect(menu).toBeVisible()
    const menuRect = (await menu.boundingBox())!
    expect(menuRect.x + menuRect.width).toBeLessThanOrEqual(320)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}
