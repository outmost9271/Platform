import { expect, test, type Locator } from '@playwright/test'
import type { ProjectMetadata } from '../../src/features/projects/public/contracts'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { mockMember } from './helpers'

// Check before clicking: Playwright can otherwise scroll a clipped row into view for us.
async function expectCalendarFits(calendar: Locator) {
  await expect(calendar.locator('thead tr').first().locator('th, td')).toHaveCount(7)
  await expect.poll(() => calendar.evaluate((panel) => {
    const failures: string[] = []
    const bounds = panel.getBoundingClientRect()
    if (bounds.left < 0 || bounds.top < 0 || bounds.right > innerWidth || bounds.bottom > innerHeight)
      failures.push('浮层越过视口')
    if (panel.scrollWidth > panel.clientWidth || panel.scrollHeight > panel.clientHeight)
      failures.push('日历需要滚动')
    for (const button of panel.querySelectorAll('.mantine-DatePickerInput-calendarHeaderLevel, tbody button')) {
      const rect = button.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      if (!button.contains(hit)) failures.push(button.getAttribute('aria-label') ?? button.textContent ?? '日期')
    }
    return failures
  })).toEqual([])
}

const cases = [
  { scheme: 'light', width: 1706, height: 915 },
  { scheme: 'dark', width: 1440, height: 560 },
  { scheme: 'light', width: desktopMinWidth, height: 740 },
  { scheme: 'dark', width: desktopMinWidth, height: 560 },
] as const

for (const { scheme, width, height } of cases) {
  test(`date-${scheme}-${width}`, { tag: `@日期浮层实际可点击且无裁切：${scheme}-${width}` }, async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
    await page.setViewportSize({ width, height })
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'popover-test-user' } }))
    await page.route('**/api/product-lines/options**', (route) => route.fulfill({ json: [] }))
    await page.route('**/api/service-tickets**', (route) =>
      route.fulfill({
        json: route.request().url().includes('/options/')
          ? []
          : { items: [], total: 0, page: 1, requestToken: 'token', businessToday: '2026-12-11' },
      })
    )
    await page.goto('/reports?section=service-tickets')
    await page.getByRole('button', { name: '新增服务工单', exact: true }).click()
    const modal = page.getByRole('dialog', { name: '新增服务工单', exact: true })
    const date = modal.getByLabel('开始时间', { exact: true })
    await expect(date).toHaveText('2026 年 12 月 11 日')
    await date.click()
    const dropdown = page.locator('.mantine-Popover-dropdown').filter({ visible: true })
    const header = page.locator('.mantine-DatePickerInput-calendarHeaderLevel')
    await expect(header).toBeVisible()
    await expect(modal.locator('[data-dates-dropdown]')).toHaveCount(0)
    await expectCalendarFits(dropdown)
    await expect(dropdown.getByRole('button', { name: '2026-12-12', exact: true })).toBeDisabled()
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
    await expect(page.getByRole('button', { name: '12 月', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '12 月', exact: true }).click()
    await page.getByRole('button', { name: '2026-12-10', exact: true }).click()
    await expect(date).toHaveText('2026 年 12 月 10 日')
    await expect(modal).toBeVisible()
    await expect(dropdown).toHaveCount(0)
    await date.click()
    await expect(date).toHaveAttribute('aria-expanded', 'true')
    await expectCalendarFits(dropdown)
    await page.keyboard.press('Escape')
    await expect(dropdown).toHaveCount(0)
    await expect(modal).toBeVisible()
    await expect(page.getByRole('dialog', { name: '有未保存内容' })).toHaveCount(0)
    if (width > desktopMinWidth) {
      const handle = (await modal.locator('[data-drag-handle]').boundingBox())!
      await page.mouse.move(handle.x + 100, handle.y + 20)
      await page.mouse.down()
      await page.mouse.move(handle.x + 240, handle.y + 70, { steps: 8 })
      await page.mouse.up()
      await expect.poll(async () => (await modal.boundingBox())!.x).toBeGreaterThan(handle.x + 100)
      await page.setViewportSize({ width: desktopMinWidth, height: 740 })
      await expect.poll(() => modal.evaluate((node) => {
        const rect = node.getBoundingClientRect()
        const sidebar = document.querySelector('[data-modal-workspace-sidebar]')!.getBoundingClientRect()
        return rect.left >= sidebar.right && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
      })).toBe(true)
      await expect(date).toHaveText('2026 年 12 月 10 日')
    }
    await modal.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('dialog', { name: '有未保存内容' }).getByRole('button', { name: '放弃修改', exact: true }).click()
    await expect(modal).not.toBeVisible()
    await expect(page.getByRole('link', { name: '汇报', exact: true })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

test('showcase-calendar', { tag: '@实时展示的通用日历保留日期格状态、禁用日期和周日鼠标与键盘选择' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-26T04:00:00Z'))
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await page.route('**/api/service-tickets', (route) => route.fulfill({
    json: { items: [], total: 0, page: 1, businessToday: '2026-08-26' },
  }))
  await mockMember({ page })
  await page.goto('/ui-showcase.html?case=calendars')
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '禁用日期输入' })).toBeDisabled()
  const today = page.getByRole('button', { name: /^今天高亮 / })
  await today.click()
  await expect(today).toHaveAttribute('aria-pressed', 'true')
  const field = page.getByLabel('开始日期')
  await expect(field).toHaveText('2026 年 08 月 26 日')
  await field.click()
  const calendar = page.locator('[data-dates-dropdown]')
  const day = (date: number) => calendar.getByRole('button', { name: `2026-08-${date}`, exact: true })
  await expect(calendar.locator('tbody tr')).toHaveCount(6)
  await expectCalendarFits(calendar)
  await expect(day(27)).toBeDisabled()
  await day(23).click()
  await expect(field).toHaveText('2026 年 08 月 23 日')
  await expect(calendar).toBeHidden()
  await field.press('Enter')
  await day(15).press('ArrowRight')
  await expect(day(16)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(field).toHaveText('2026 年 08 月 16 日')
})

test('project-date', { tag: '@新建项目预签时间在矮屏初开和高度变化后可直接选择末行' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-26T04:00:00Z'))
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  const userId = 'project-user'
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId, role: 'Admin' } }))
  const metadata: ProjectMetadata = {
    stageLayout: 'horizontal',
    userId, users: [{ id: userId, name: '销售' }], isAdmin: true, canApprove: false, canReadChannels: true, requestToken: 'token',
    stages: ['需求识别', '价值认可', '推动立项', '引导采购', '制定投标策略', '项目完结'].map((name, i) => ({
      number: i + 1, name, fields: [], tasks: i === 0 ? ['客户需求已梳理', '时间规划已明确', '预算或资金情况已确认', '负责销售已确认'] : [],
    })),
  }
  await page.route('**/api/sales-projects/metadata', (route) => route.fulfill({ json: metadata }))
  await page.route((url) => url.pathname === '/api/sales-projects', (route) =>
    route.fulfill({ json: { items: [], total: 0, page: 1, stageCounts: Array.from({ length: metadata.stages.length + 1 }, () => 0) } }))
  await page.goto('/projects/new')
  const field = page.getByRole('dialog', { name: '新建项目' }).getByRole('button', { name: /预签时间/ })
  await field.evaluate((node) => node.scrollIntoView({ block: 'center' }))
  await field.click()
  const calendar = page.locator('[data-dates-dropdown]')
  await expect(calendar.locator('tbody tr')).toHaveCount(6)
  await expectCalendarFits(calendar)
  for (const height of [390, 560]) {
    await page.setViewportSize({ width: desktopMinWidth, height })
    await expectCalendarFits(calendar)
    await expect(field).toBeInViewport()
  }
  await calendar.getByRole('button', { name: '2026-08-31', exact: true }).click()
  await expect(field).toHaveText('2026 年 08 月 31 日')
  await expect(calendar).toBeHidden()

  // A larger resize can leave even the last week below the viewport if only the popup stays open.
  await page.setViewportSize({ width: desktopMinWidth, height: 740 })
  await field.click()
  await expectCalendarFits(calendar)
  await page.setViewportSize({ width: desktopMinWidth, height: 390 })
  await expectCalendarFits(calendar)
  await expect(field).toBeInViewport()
  await calendar.getByRole('button', { name: '2026-09-01', exact: true }).click()
  await expect(field).toHaveText('2026 年 09 月 01 日')
  await expect(calendar).toBeHidden()
})

test('clear-date', { tag: '@独立日期可按名称清除，短弹窗中的日历不被正文裁切' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 480 })
  await mockMember({ page })
  await page.goto('/ui-showcase.html?view=fixture&case=calendars&state=field')
  const clear = page.getByRole('button', { name: '清除选择', exact: true })
  await expect(clear).toHaveAccessibleDescription('示例日期')
  await clear.click()
  await expect(page.getByRole('status')).toHaveText('未选择')
  await expect(page.locator('[data-dates-dropdown]')).toHaveCount(0)
  await page.getByRole('button', { name: '打开日期弹窗' }).click()
  const modal = page.getByRole('dialog', { name: '日期演示', exact: true })
  const field = modal.getByLabel('弹窗日期', { exact: true })
  await field.click()
  const calendar = modal.locator('[data-dates-dropdown]')
  await expectCalendarFits(calendar)
  await page.setViewportSize({ width: 1440, height: 560 })
  await expectCalendarFits(calendar)
  await expect(calendar.getByRole('button', { name: '2026-11-30', exact: true })).toBeDisabled()
  await expect(calendar.getByRole('button', { name: '2026-12-12', exact: true })).toBeDisabled()
  await calendar.getByRole('button', { name: '2026-12-06', exact: true }).click()
  await expect(calendar).toBeHidden()
  await expect(field).toHaveText(/\b6, 2026$/)
  await expect(modal).toBeVisible()
})
