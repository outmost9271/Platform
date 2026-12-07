import { expect, test } from '@playwright/test'
import { commonBreakpoints } from '../../src/utils/breakpoints'
import { loginAdmin } from './helpers'

for (const path of ['/customers', '/reports', '/admin/users']) {
  test(`通用断点临界宽度、窄屏及矮屏布局：${path}`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await loginAdmin(page)
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    for (const [name, value] of Object.entries(commonBreakpoints)) {
      expect(
        await page.evaluate(
          (name) => getComputedStyle(document.documentElement).getPropertyValue(`--mantine-breakpoint-${name}`).trim(),
          name
        )
      ).toBe(value)
    }
    const widths = [
      320,
      1079,
      1081,
      ...Object.values(commonBreakpoints).flatMap((value) => {
        const width = parseFloat(value) * 16
        return [width - 1, width + 1]
      }),
    ]
    for (const width of widths) {
      await page.setViewportSize({ width, height: 560 })
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), {
          message: `${path}:${width}px横向溢出`,
        })
        .toBeLessThanOrEqual(1)
      await expect(page.locator('#root')).not.toBeEmpty()
    }
    expect(errors).toEqual([])
  })
}
