import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'

for (const scheme of ['light', 'dark'] as const) {
  test(`ticket-entry-${scheme}`, { tag: `@汇报导航和服务工单空白页：${scheme}` }, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.goto('/customers')
    await page.getByRole('link', { name: '汇报', exact: true }).click()
    const reports = page.getByRole('tab', { name: '日报与周报', exact: true })
    const tickets = page.getByRole('tab', { name: '服务工单', exact: true })
    await expect(reports).toHaveAttribute('aria-selected', 'true')
    await expect(tickets).toBeVisible()
    const scope = page.getByRole('radiogroup', { name: '阅读范围' })
    await expect(scope.getByRole('radio', { name: '日报' })).toBeChecked()
    expect((await tickets.boundingBox())!.x).toBeGreaterThan((await reports.boundingBox())!.x)
    const selection = await page.evaluateHandle(() => {
      const failures: string[] = []
      let samples = 0
      let frame = 0
      const inspect = () => {
        const active = document.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
        if (active?.dataset.tabKey === 'service-tickets') {
          samples++
          const panel = document.getElementById(active.getAttribute('aria-controls')!)
          if (!panel || panel.hidden) failures.push('选中项与面板不一致')
          if (active.getAnimations().some((a) => a instanceof CSSTransition && a.transitionProperty === 'color')) {
            failures.push('选中项仍在过渡旧文字颜色')
          }
        }
        frame = requestAnimationFrame(inspect)
      }
      inspect()
      return () => { cancelAnimationFrame(frame); return { samples, failures } }
    })
    await tickets.click()
    await expect(page).toHaveURL(/section=service-tickets/)
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('link', { name: '汇报', exact: true })).toHaveAttribute('aria-current', 'location')
    await expect(page).toHaveTitle(/^服务工单 - /)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    const result = await selection.evaluate((finish) => finish())
    expect(result.samples).toBeGreaterThan(0)
    expect(result.failures).toEqual([])
    await expect(page.getByRole('region', { name: /^(新增|编辑)(日报|周报)$/ })).toHaveCount(0)
    await page.reload()
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await reports.click()
    await expect(reports).toHaveAttribute('aria-selected', 'true')
    await expect(page).toHaveURL(/tab=all/)
    await expect(page).toHaveTitle(/^日报与周报 - /)
    await expect(scope.getByRole('radio', { name: '全部' })).toBeChecked()
    await page.goBack()
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
  })
}

test('desktop-layout', { tag: '@最小桌面宽度保留工单入口，阅读范围和编辑类型可独立切换且不横向溢出' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto('/reports?section=service-tickets')
  await expect(page.getByRole('tab', { name: '服务工单', exact: true })).toBeVisible()
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(await fits()).toBeLessThanOrEqual(1)
  await page.getByRole('tab', { name: '日报与周报' }).click()
  const scope = page.getByRole('radiogroup', { name: '阅读范围' })
  for (const name of ['全部', '日报', '周报']) await expect(scope.getByText(name)).toBeInViewport({ ratio: 1 })
  await scope.getByRole('radio', { name: '全部' }).press('ArrowRight')
  await expect(scope.getByRole('radio', { name: '日报' })).toBeChecked()
  const weekly = page.getByRole('button', { name: '切换到周报', exact: true })
  await expect(weekly).toHaveText('切换到周报')
  await weekly.click()
  await expect(page.getByRole('button', { name: '切换到日报', exact: true })).toHaveText('切换到日报')
  await expect(scope.getByRole('radio', { name: '日报' })).toBeChecked()
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '搜索作者' })).toBeVisible()
  await expect(page.getByRole('button', { name: '清除筛选' })).toBeVisible()
  expect(await fits()).toBeLessThanOrEqual(1)
})
