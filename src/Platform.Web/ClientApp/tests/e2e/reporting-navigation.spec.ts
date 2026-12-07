import { expect, test } from '@playwright/test'

for (const scheme of ['light', 'dark'] as const) {
  test(`汇报导航和服务工单空白页：${scheme}`, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.goto('/')
    await page.getByRole('link', { name: '汇报', exact: true }).click()
    const reports = page.getByRole('tab', { name: '日报与周报', exact: true })
    const tickets = page.getByRole('tab', { name: '服务工单', exact: true })
    await expect(reports).toHaveAttribute('aria-selected', 'true')
    await expect(tickets).toBeVisible()
    expect((await tickets.boundingBox())!.x).toBeGreaterThan((await reports.boundingBox())!.x)
    await tickets.click()
    await expect(page).toHaveURL(/section=service-tickets/)
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('link', { name: '汇报', exact: true })).toHaveAttribute('aria-current', 'location')
    await expect(page).toHaveTitle(/^服务工单 - /)
    await expect(page.getByRole('region', { name: /^(新增|编辑)(日报|周报)$/ })).toHaveCount(0)
    await page.reload()
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await reports.click()
    await expect(reports).toHaveAttribute('aria-selected', 'true')
    await expect(page).toHaveURL(/tab=all/)
    await expect(page).toHaveTitle(/^日报与周报 - /)
    await page.goBack()
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
  })
}

test('窄屏保留服务工单入口且不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/reports?section=service-tickets')
  await expect(page.getByRole('tab', { name: '服务工单', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
