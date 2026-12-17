import { expect, test, type Locator } from '@playwright/test'
import type { ProjectDetail, ProjectMetadata } from '../../src/features/projects/public/contracts'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'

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
    await expect(date).toHaveText('2026年12月11日')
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
    await expect(page.getByRole('button', { name: '12月', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '12月', exact: true }).click()
    await page.getByRole('button', { name: '2026-12-10', exact: true }).click()
    await expect(date).toHaveText('2026年12月10日')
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
      await expect(date).toHaveText('2026年12月10日')
    }
    await modal.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('dialog', { name: '有未保存内容' }).getByRole('button', { name: '放弃修改', exact: true }).click()
    await expect(modal).not.toBeVisible()
    await expect(page.getByRole('link', { name: '汇报', exact: true })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

for (const [width, height] of [[desktopMinWidth, 640], [desktopMinWidth, 560], [desktopMinWidth, 480], [1440, 844]]) {
  test(`calendar-${width}x${height}`, { tag: `@放大汇报日历七列均可命中，周日支持鼠标与键盘：${width}×${height}` }, async ({ page }) => {
    await page.setViewportSize({ width, height })
    // August 2026 spans six rows. Today is Wednesday: this Sunday belongs to the current week.
    const today = '2026-08-26'
    const userId = 'calendar-user'
    await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId } }))
    await page.route('**/api/reports', (route) => route.fulfill({
      json: { today, userId, requestToken: 'token', followUp: '', dailyReports: [], weeklyReports: [] },
    }))
    await page.route('**/api/reports/calendar**', (route) => route.fulfill({
      json: {
        serverTime: Date.parse(`${today}T12:00:00+08:00`),
        trackingStart: '2026-08-17',
        workdays: Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`2026-08-${17 + i}`, i % 7 < 5])),
      },
    }))
    await page.goto('/reports')
    for (const mode of ['daily', 'weekly']) {
      const weekly = mode === 'weekly'
      const name = weekly ? '新增周报' : '新增日报'
      if (weekly) await page.getByRole('button', { name: '切换到周报', exact: true }).click()
      const composer = page.getByRole('region', { name, exact: true })
      await expect(composer.locator('[data-dates-input]')).toContainText('2026年08月')
      await composer.getByRole('button', { name: `放大${name}`, exact: true }).click()
      const modal = page.getByRole('dialog', { name, exact: true })
      await expect(modal.getByText(weekly ? '以下目标至少填写一项。' : '明日目标（必填）')).toBeVisible()
      const field = modal.locator('[data-dates-input]')
      const calendar = modal.locator('[data-dates-dropdown]')
      const day = (date: number) => calendar.getByRole('button', { name: `2026年08月${date}日`, exact: true })
      await field.click()
      await expect(calendar.locator('tbody tr')).toHaveCount(6)
      await expectCalendarFits(calendar)
      expect(await modal.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
      await expect(day(17).locator('[data-status="missing"] svg')).toHaveCSS('width', '16px')
      await expect(day(17)).toHaveCSS('width', '40px')
      await expect(day(17)).toHaveCSS('height', '40px')
      await expect(day(31)).toBeDisabled()
      if (weekly) await expect(day(30)).toBeEnabled()
      else await expect(day(30)).toBeDisabled()
      await day(23).click()
      await expect(field).toHaveText(weekly ? '2026年08月17日 – 08月23日' : '2026年08月23日')
      await expect(calendar).toBeHidden()
      await field.press('Enter')
      await expect(calendar.locator('button[data-selected]')).toHaveCount(weekly ? 7 : 1)
      await day(15).press('ArrowRight')
      await expect(day(16)).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(field).toHaveText(weekly ? '2026年08月10日 – 08月16日' : '2026年08月16日')
      await expect(modal).toBeVisible()
      await modal.getByRole('button', { name: '取消', exact: true }).click()
      await expect(modal).toBeHidden()
    }
  })
}

test('project-date', { tag: '@需求识别阶段的日期在矮屏初开和高度变化后可直接选择末行' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-08-26T04:00:00Z'))
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  const userId = 'project-user'
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId, role: 'Admin' } }))
  const metadata: ProjectMetadata = {
    userId, users: [{ id: userId, name: '销售' }], isAdmin: true, canApprove: false, requestToken: 'token',
    stages: [{ number: 1, name: '需求识别', fields: [], tasks: ['客户需求已梳理', '时间规划已明确', '预算或资金情况已确认', '负责销售已确认'] }],
  }
  const project: ProjectDetail = {
    id: 'calendar', code: 'XM123456789ABC', name: '日期测试', stage: 1, result: 'open', expectedDate: null, opportunityAmount: 0,
    ownerId: userId, ownerName: '销售', customerId: 'customer', customerName: '测试客户', contactId: 'contact', contactName: '客户代表',
    leadId: null, leadCode: null, completedDate: null, createdAt: '2026-08-26T03:00:00Z', updatedAt: '2026-08-26T03:00:00Z',
    version: 1, stageReady: false, canComplete: false,
    content: { requirement: '', budget: '', quotes: [], stages: {}, followUps: [], events: [], completionNote: '' },
  }
  await page.route('**/api/sales-projects/metadata', (route) => route.fulfill({ json: metadata }))
  await page.route('**/api/sales-projects/calendar', (route) => route.fulfill({ json: project }))
  await page.goto('/projects/calendar')
  const field = page.getByRole('button', { name: /预计推进时间/ })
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
  await expect(field).toHaveText('2026年08月31日')
  await expect(calendar).toBeHidden()

  // A larger resize can leave even the last week below the viewport if only the popup stays open.
  await page.setViewportSize({ width: desktopMinWidth, height: 740 })
  await field.click()
  await expectCalendarFits(calendar)
  await page.setViewportSize({ width: desktopMinWidth, height: 390 })
  await expectCalendarFits(calendar)
  await expect(field).toBeInViewport()
  await calendar.getByRole('button', { name: '2026-09-01', exact: true }).click()
  await expect(field).toHaveText('2026年09月01日')
  await expect(calendar).toBeHidden()
})

test('clear-date', { tag: '@独立日期可按名称清除，短弹窗中的日历不被正文裁切' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 480 })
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
