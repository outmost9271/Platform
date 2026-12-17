import { expect, test, type Locator, type Page } from '@playwright/test'
import { formatReportDate, getReportWeek } from '../../src/components/reports/reportDates'
import { shiftDate } from '../../src/components/reports/reportGuidance'
import type { DailyReportEntry, WeeklyReportEntry } from '../../src/components/reports/reportsApi'

const author = { id: 'guidance-owner', name: '目标承接测试', position: '', avatarUrl: null }

async function workspace(
  page: Page,
  { registered = '2026-11-01', serverTime = Date.parse('2026-12-07T10:00:00+08:00') } = {}
) {
  const daily: DailyReportEntry[] = [
    { date: '2026-12-02', todayGoal: '2日目标', tomorrowGoal: '来自2日', author },
    { date: '2026-12-04', todayGoal: '4日已保存', tomorrowGoal: '来自4日', author },
  ]
  const weekly: WeeklyReportEntry[] = [
    { weekStart: '2026-11-23', weekEnd: '2026-11-29', thisWeekGoal: '历史周目标', nextWeekGoal: '来自历史周', author },
  ]
  const submissions: unknown[] = []
  await page.addInitScript(() => localStorage.setItem('language', 'zh-CN'))
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: author.id } }))
  await page.route('**/api/reports', (route) =>
    route.fulfill({
      json: {
        today: '2026-12-07',
        userId: author.id,
        requestToken: 'fixture-token',
        followUp: '跟进内容将在相关业务模块接入后自动引用。',
        dailyReports: daily,
        weeklyReports: weekly,
      },
    })
  )
  await page.route('**/api/reports/calendar**', (route) =>
    route.fulfill({
      json: {
        serverTime,
        trackingStart: registered,
        workdays: Object.fromEntries(
          Array.from({ length: 90 }, (_, i) => {
            const day = shiftDate('2026-10-20', i)
            const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
            return [day, weekday !== 0 && weekday !== 6]
          })
        ),
      },
    })
  )
  await page.route(/\/api\/reports\/(daily|weekly)(\/[^?]+)?$/, (route) => {
    const request = route.request()
    const isWeekly = request.url().includes('/weekly')
    const fields = request.postDataJSON()
    submissions.push(fields)
    if (isWeekly) {
      const start = fields.weekStart ?? request.url().split('/').at(-1)!
      const index = weekly.findIndex((r) => r.weekStart === start)
      const report = { ...weekly[index], ...fields, weekStart: start, weekEnd: getReportWeek(start).end, author }
      if (index < 0) weekly.push(report)
      else weekly[index] = report
      return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: report })
    }
    const date = fields.date ?? request.url().split('/').at(-1)!
    const index = daily.findIndex((r) => r.date === date)
    const report = { ...daily[index], ...fields, date, author }
    if (index < 0) daily.push(report)
    else daily[index] = report
    return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: report })
  })
  return { daily, weekly, submissions }
}

test('ticket-switch', { tag: '@切换服务工单先确认放弃修改，取消时保持日报标签选中' }, async ({ page }) => {
  await workspace(page)
  await page.goto('/reports')
  await editor(page).getByLabel('明日目标').fill('未提交的测试目标')
  const reports = page.getByRole('tab', { name: '日报与周报', exact: true })
  const tickets = page.getByRole('tab', { name: '服务工单', exact: true })
  await tickets.click()
  const confirm = page.getByRole('dialog', { name: '放弃未提交的修改？' })
  await expect(confirm).toBeVisible()
  await expect(reports).toHaveAttribute('aria-selected', 'true')
  await expect(tickets).toHaveAttribute('aria-selected', 'false')
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(editor(page).getByLabel('明日目标')).toHaveValue('未提交的测试目标')
  await tickets.click()
  await discard(page)
  await expect(tickets).toHaveAttribute('aria-selected', 'true')
  await expect(editor(page)).toHaveCount(0)
  await reports.click()
  await expect(editor(page).getByLabel('明日目标')).not.toHaveValue('未提交的测试目标')
})

const editor = (page: Page) => page.getByRole('region', { name: /^(新增|编辑)(日报|周报)$/ })
async function chooseDay(page: Page, date: string) {
  await editor(page).locator('[data-dates-input]').click()
  await page.getByRole('button', { name: formatReportDate(date), exact: true }).click()
}
async function confirmSave(page: Page) {
  await page
    .getByRole('dialog', { name: /^确认(提交|更新)(日报|周报)？$/ })
    .getByRole('button', { name: /^确认(提交|更新)$/ })
    .click()
}

async function discard(page: Page) {
  await page
    .getByRole('dialog', { name: '放弃未提交的修改？' })
    .getByRole('button', { name: '放弃修改', exact: true })
    .click()
}

for (const [mode, name] of [
  ['daily', '日报'],
  ['weekly', '周报'],
]) {
  test(`confirm-${mode}`, { tag: `@${name}新增与更新均二次确认，取消不请求，新增确认显示相同日期提醒` }, async ({ page }) => {
    const state = await workspace(page)
    await page.goto(`/reports?tab=all&compose=${mode}`)
    if (mode === 'daily') await chooseDay(page, '2026-12-05')
    await editor(page)
      .getByLabel(mode === 'daily' ? '今日目标' : '本周目标')
      .fill('等待确认的目标')
    await editor(page)
      .getByLabel(mode === 'daily' ? '明日目标' : '下周目标')
      .fill('后续计划')
    await editor(page).getByRole('button', { name: '日期提醒', exact: true }).hover()
    const warning = await page.getByRole('tooltip').innerText()
    await editor(page).getByRole('button', { name: '提交', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: `确认提交${name}？`, exact: true })
    await expect(confirm.getByRole('alert')).toContainText(warning)
    expect(state.submissions).toHaveLength(0)
    await confirm.getByRole('button', { name: '返回修改' }).click()
    await expect(editor(page).getByLabel(mode === 'daily' ? '今日目标' : '本周目标')).toHaveValue('等待确认的目标')
    expect(state.submissions).toHaveLength(0)
    await editor(page).getByRole('button', { name: '提交', exact: true }).click()
    await confirmSave(page)
    await expect(editor(page).getByRole('heading', { name: `编辑${name}` })).toBeVisible()
    expect(state.submissions).toHaveLength(1)
    await editor(page)
      .getByLabel(mode === 'daily' ? '今日目标' : '本周目标')
      .fill('等待更新的目标')
    await editor(page).getByRole('button', { name: '更新', exact: true }).click()
    const update = page.getByRole('dialog', { name: `确认更新${name}？`, exact: true })
    await expect(update.getByRole('alert')).toHaveCount(0)
    expect(state.submissions).toHaveLength(1)
    await update.getByRole('button', { name: '返回修改' }).click()
    await editor(page).getByRole('button', { name: '更新', exact: true }).click()
    await confirmSave(page)
    await expect(editor(page).getByRole('button', { name: '更新', exact: true })).toBeDisabled()
    expect(state.submissions).toHaveLength(2)
  })
}

test('expanded-confirm', { tag: '@放大表单上的保存确认锁定背景，取消返回原输入' }, async ({ page }) => {
  const state = await workspace(page)
  await page.goto('/reports')
  await editor(page).getByLabel('明日目标').fill('计划')
  await editor(page).getByRole('button', { name: '放大新增日报' }).click()
  const expanded = page.getByRole('dialog', { name: '新增日报', exact: true })
  await expanded.getByRole('button', { name: '提交', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '确认提交日报？', exact: true })
  await expect(confirm).toContainText('2026年12月07日')
  await expect(page.locator('[role="dialog"][inert]').filter({ hasText: '新增日报' })).toBeVisible()
  expect(state.submissions).toHaveLength(0)
  await confirm.getByRole('button', { name: '返回修改' }).click()
  await expect(expanded.getByLabel('明日目标')).toHaveValue('计划')
  await expanded.getByRole('button', { name: '提交', exact: true }).click()
  await confirmSave(page)
  await expect(expanded).toBeHidden()
  expect(state.submissions).toHaveLength(1)
})

for (const [mode, name, content] of [
  ['daily', '日报', '4日已保存'],
  ['weekly', '周报', '历史周目标'],
]) {
  test(`actions-${mode}`, { tag: `@${name}新增使用提交，编辑使用更新，内嵌和放大表单一致` }, async ({ page }) => {
    await workspace(page)
    await page.goto(`/reports?tab=all&compose=${mode}`)
    await expect(editor(page).getByRole('button', { name: '提交', exact: true })).toBeVisible()
    await editor(page)
      .getByRole('button', { name: `放大新增${name}` })
      .click()
    const create = page.getByRole('dialog', { name: `新增${name}` })
    await expect(create.getByRole('button', { name: '提交', exact: true })).toBeVisible()
    await create.getByRole('button', { name: '取消', exact: true }).click()
    await page
      .getByRole('article')
      .filter({ hasText: content })
      .getByRole('button', { name: `编辑${name}`, exact: true })
      .click()
    await expect(editor(page).getByRole('button', { name: '更新', exact: true })).toBeDisabled()
    await editor(page)
      .getByRole('button', { name: `放大编辑${name}` })
      .click()
    await expect(
      page.getByRole('dialog', { name: `编辑${name}` }).getByRole('button', { name: '更新', exact: true })
    ).toBeDisabled()
  })
}

test('change-date', { tag: '@新建切换日期先确认，放弃后不保存草稿，回来重新自动承接' }, async ({ page }) => {
  await workspace(page)
  await page.goto('/reports')
  await expect(editor(page).getByLabel('今日目标〔引用 12月4日 星期五〕', { exact: true })).toHaveValue('来自4日')
  await editor(page).getByLabel('今日目标').fill('未保存输入')
  await editor(page).getByLabel('明日目标').fill('未保存计划')
  await chooseDay(page, '2026-12-03')
  const confirm = page.getByRole('dialog', { name: '放弃未提交的修改？' })
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(editor(page).locator('[data-dates-input]')).toHaveText('2026年12月07日')
  await expect(editor(page).getByLabel('今日目标')).toHaveValue('未保存输入')
  await chooseDay(page, '2026-12-03')
  await discard(page)
  await expect(editor(page).getByLabel('今日目标〔引用 12月2日 星期三〕', { exact: true })).toHaveValue('来自2日')
  await chooseDay(page, '2026-12-07')
  await expect(editor(page).getByLabel('今日目标')).toHaveValue('来自4日')
  await expect(editor(page).getByLabel('明日目标')).toBeEmpty()
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('report-draft:')))).toEqual(
    []
  )
})

test('leave-guard', { tag: '@切换到客户管理和浏览器后退都受离开确认保护，返回不恢复未保存内容' }, async ({ page }) => {
  await workspace(page)
  await page.goto('/customers')
  await page.getByRole('link', { name: '汇报', exact: true }).click()
  await expect(editor(page).getByLabel('今日目标')).toHaveValue('来自4日')
  await editor(page).getByLabel('明日目标').fill('将被丢弃')
  await page.getByRole('link', { name: '客户管理', exact: true }).click()
  await page.getByRole('dialog', { name: '放弃未提交的修改？' }).getByRole('button', { name: '继续编辑' }).click()
  await expect(page).toHaveURL('/reports')
  await expect(editor(page).getByLabel('明日目标')).toHaveValue('将被丢弃')
  await page.goBack()
  await discard(page)
  await expect(page).toHaveURL('/customers')
  await page.goForward()
  await expect(editor(page).getByLabel('今日目标')).toHaveValue('来自4日')
  await expect(editor(page).getByLabel('明日目标')).toBeEmpty()
})

test('reference-label', { tag: '@引用标记仅新增时显示，手动修改后仍显示，保存后列表与编辑隐藏' }, async ({ page }) => {
  const state = await workspace(page)
  await page.goto('/reports')
  await editor(page).getByLabel('今日目标').fill('')
  await expect(editor(page).getByLabel('今日目标〔引用 12月4日 星期五〕', { exact: true })).toBeVisible()
  await editor(page).getByLabel('今日目标').fill('改过的目标')
  await editor(page).getByLabel('明日目标').fill('明日计划')
  await editor(page).getByRole('button', { name: '提交', exact: true }).click()
  await confirmSave(page)
  await expect(editor(page).getByRole('heading', { name: '编辑日报' })).toBeVisible()
  expect(state.submissions[0]).toMatchObject({ sourceDate: '2026-12-04' })
  await expect(editor(page).getByLabel('今日目标', { exact: true })).toHaveValue('改过的目标')
  await expect(page.getByRole('article').getByText(/〔引用/)).toHaveCount(0)
  await page.reload()
  await expect(editor(page).getByLabel('今日目标', { exact: true })).toHaveValue('改过的目标')
})

test('daily-goal', { tag: '@日报明日目标必填，上份明日内容为空仍显示引用日期且不向前跳过' }, async ({ page }) => {
  const state = await workspace(page)
  state.daily.find((report) => report.date === '2026-12-04')!.tomorrowGoal = ''
  await page.goto('/reports')
  const goal = editor(page).getByLabel('今日目标〔引用 12月4日 星期五〕', { exact: true })
  const next = editor(page).getByLabel('明日目标（必填）', { exact: true })
  await expect(editor(page).getByText('明日目标（必填）', { exact: true })).toBeVisible()
  await expect(goal).toBeEmpty()
  await expect(next).toHaveAttribute('required')
  await editor(page).getByRole('button', { name: '放大新增日报' }).click()
  const modal = page.getByRole('dialog', { name: '新增日报' })
  await expect(modal.getByText('明日目标（必填）', { exact: true })).toBeVisible()
  await expect(modal.getByLabel('明日目标（必填）', { exact: true })).toHaveAttribute('required')
  await expect(modal.getByLabel('今日目标〔引用 12月4日 星期五〕', { exact: true })).toBeEmpty()
  await modal.getByRole('button', { name: '取消', exact: true }).click()
  const submit = editor(page).getByRole('button', { name: '提交', exact: true })
  await goal.fill('手动目标')
  await expect(submit).toBeDisabled()
  await next.fill('   ')
  await expect(submit).toBeDisabled()
  await next.fill('明日安排')
  await goal.fill('')
  await expect(submit).toBeEnabled()
  await submit.click()
  await confirmSave(page)
  await expect(editor(page).getByRole('heading', { name: '编辑日报' })).toBeVisible()
  expect(state.submissions[0]).toMatchObject({ sourceDate: '2026-12-04', todayGoal: '', tomorrowGoal: '明日安排' })
  await editor(page).getByLabel('明日目标').fill('')
  await expect(editor(page).getByRole('button', { name: '更新', exact: true })).toBeDisabled()
})

test('legacy-goal', { tag: '@编辑旧日报两种表单都提示补填明日目标，仅修改今日目标仍不可更新' }, async ({ page }) => {
  const state = await workspace(page)
  state.daily[1].tomorrowGoal = ''
  await page.goto('/reports')
  await chooseDay(page, '2026-12-04')
  const inline = editor(page)
  await inline.getByLabel('今日目标').fill('调整旧目标')
  await expect(inline.getByLabel('明日目标（必填）')).toBeEmpty()
  await expect(inline.getByRole('button', { name: '更新' })).toBeDisabled()
  await inline.getByRole('button', { name: '放大编辑日报' }).click()
  const modal = page.getByRole('dialog', { name: '编辑日报' })
  const next = modal.getByLabel('明日目标（必填）')
  await expect(next).toHaveAttribute('required')
  const update = modal.getByRole('button', { name: '更新' })
  await next.fill('   ')
  await expect(update).toBeDisabled()
  await next.fill('补填的明日目标')
  await expect(update).toBeEnabled()
  await update.click()
  await confirmSave(page)
  await expect(modal).toBeHidden()
  await expect(inline.getByText('修改目标后可更新。')).toBeVisible()
  expect(state.submissions).toEqual([{ todayGoal: '调整旧目标', tomorrowGoal: '补填的明日目标' }])
})

test('weekly-goal', { tag: '@内嵌与放大周报提示至少填写一项，任选一项目标即可提交' }, async ({ page }) => {
  const state = await workspace(page)
  state.weekly.length = 0
  await page.goto('/reports?compose=weekly')
  const inline = editor(page)
  const modal = page.getByRole('dialog', { name: '新增周报' })
  for (const form of [inline, modal]) {
    if (form === modal) await inline.getByRole('button', { name: '放大新增周报' }).click()
    const hint = '以下目标至少填写一项。'
    const goals = form.getByRole('group', { name: hint })
    await expect(goals.getByText(hint)).toBeVisible()
    const current = goals.getByLabel('本周目标', { exact: true })
    const next = goals.getByLabel('下周目标', { exact: true })
    const submit = form.getByRole('button', { name: '提交', exact: true })
    await expect(current).not.toHaveAttribute('required')
    await expect(next).not.toHaveAttribute('required')
    await expect(submit).toBeDisabled()
    await current.fill('本周安排')
    await expect(submit).toBeEnabled()
    await current.fill('  ')
    await expect(submit).toBeDisabled()
    await next.fill('下周安排')
    await expect(submit).toBeEnabled()
    await current.fill('')
    if (form === inline) await next.fill('')
  }
  await modal.getByRole('button', { name: '提交', exact: true }).click()
  await confirmSave(page)
  await expect(modal).toBeHidden()
  expect(state.submissions).toEqual([{ weekStart: '2026-12-07', thisWeekGoal: '', nextWeekGoal: '下周安排' }])
})

test('holiday-hint', { tag: '@历史非工作日提示所选日期，编辑已有报告不显示日期提醒' }, async ({ page }) => {
  await workspace(page)
  await page.goto('/reports')
  await chooseDay(page, '2026-12-05')
  await editor(page).getByRole('button', { name: '日期提醒', exact: true }).hover()
  await expect(page.getByRole('tooltip')).toHaveText('当前选择的是12月5日（星期六），属于非工作日。')
  await chooseDay(page, '2026-12-04')
  await expect(editor(page).getByRole('button', { name: '日期提醒', exact: true })).toHaveCount(0)
})

test('daily-markers', { tag: '@日报日历注册前无标记，已提交绿色对勾，工作日未提交蓝色提示，休息日空白' }, async ({ page }) => {
  await workspace(page, { registered: '2026-12-03' })
  await page.goto('/reports')
  await editor(page).locator('[data-dates-input]').click()
  const day = (date: string) => page.getByRole('button', { name: formatReportDate(date), exact: true })
  await expect(day('2026-12-02').locator('[data-status]')).toHaveCount(0)
  await expect(day('2026-12-03').locator('[data-status="missing"]')).toHaveCount(1)
  await expect(day('2026-12-04').locator('[data-status="submitted"]')).toHaveCount(1)
  await expect(day('2026-12-05').locator('[data-status]')).toHaveCount(0)
  await expect(day('2026-12-07').locator('[data-status="missing"]')).toHaveCount(0)
  await day('2026-12-04').click()
  await editor(page).locator('[data-dates-input]').click()
  await expect(day('2026-12-04')).toHaveAttribute('data-selected')
  await expect(day('2026-12-04').locator('[data-status="submitted"]')).toBeVisible()
})

test('weekly-markers', { tag: '@周报日历保持七列，每周仅周一标记，跨月周一也显示，点击仍整周选择' }, async ({ page }) => {
  const state = await workspace(page, { registered: '2026-12-03' })
  state.weekly.push({
    weekStart: '2026-11-30',
    weekEnd: '2026-12-06',
    thisWeekGoal: '上一周',
    nextWeekGoal: '计划',
    author,
  })
  await page.goto('/reports?compose=weekly')
  await editor(page).locator('[data-dates-input]').click()
  const weekdays = page.locator('[data-dates-dropdown] thead tr').first().locator('th, td')
  await expect(weekdays).toHaveCount(7)
  await expect(weekdays).toHaveText(['一', '二', '三', '四', '五', '六', '日'])
  const monday = page.getByRole('button', { name: '2026年11月30日', exact: true })
  await expect(monday.locator('[data-status="submitted"]')).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: '2026年12月07日', exact: true }).locator('[data-status="missing"]')
  ).toHaveCount(0)
  for (const date of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    await expect(
      page.getByRole('button', { name: formatReportDate(date), exact: true }).locator('[data-status]')
    ).toHaveCount(0)
  await monday.click({ position: { x: 25, y: 5 } })
  await expect(editor(page).locator('[data-dates-input]')).toContainText('2026年11月30日')
})

test('calendar-icons', { tag: '@日报周报图标统一大小、颜色和内边距，无底色且跨月不淡化图标' }, async ({ page }) => {
  const state = await workspace(page, { serverTime: Date.parse('2026-12-11T18:00:00+08:00') })
  state.weekly.push({
    weekStart: '2026-11-30',
    weekEnd: '2026-12-06',
    thisWeekGoal: '上一周',
    nextWeekGoal: '计划',
    author,
  })
  const measure = (day: Locator) =>
    day.evaluate((cell) => {
      const icon = cell.querySelector<HTMLElement>('[data-status]')!
      const svg = icon.querySelector('svg')!
      const rect = icon.getBoundingClientRect()
      const parent = cell.getBoundingClientRect()
      return {
        color: getComputedStyle(icon).color,
        background: getComputedStyle(icon).backgroundColor,
        cellOpacity: getComputedStyle(cell).opacity,
        width: rect.width,
        height: rect.height,
        svgWidth: svg.getBoundingClientRect().width,
        svgHeight: svg.getBoundingClientRect().height,
        top: rect.top - parent.top,
        right: parent.right - rect.right,
      }
    })
  await page.goto('/reports')
  await editor(page).locator('[data-dates-input]').click()
  const dailyGreen = await measure(page.getByRole('button', { name: '2026年12月04日', exact: true }))
  const dailyBlue = await measure(page.getByRole('button', { name: '2026年12月07日', exact: true }))
  for (const info of [dailyGreen, dailyBlue]) {
    expect(info.width).toBeCloseTo(16, 0)
    expect(info.height).toBeCloseTo(16, 0)
    expect(info.svgWidth).toBeCloseTo(16, 0)
    expect(info.svgHeight).toBeCloseTo(16, 0)
    expect(info.background).toBe('rgba(0, 0, 0, 0)')
    expect(info.top).toBeGreaterThanOrEqual(1.9)
    expect(info.right).toBeGreaterThanOrEqual(1.9)
  }
  await page.goto('/reports?compose=weekly')
  await editor(page).locator('[data-dates-input]').click()
  const outside = page.getByRole('button', { name: '2026年11月30日', exact: true })
  await expect(outside).toHaveAttribute('data-outside')
  const weeklyGreen = await measure(outside)
  const weeklyBlue = await measure(page.getByRole('button', { name: '2026年12月07日', exact: true }))
  for (const [dailyInfo, weeklyInfo] of [
    [dailyGreen, weeklyGreen],
    [dailyBlue, weeklyBlue],
  ]) {
    expect(weeklyInfo.color).toBe(dailyInfo.color)
    expect(weeklyInfo.background).toBe(dailyInfo.background)
    for (const key of ['width', 'height', 'svgWidth', 'svgHeight', 'top', 'right'] as const)
      expect(weeklyInfo[key]).toBeCloseTo(dailyInfo[key], 1)
  }
  expect(weeklyGreen.cellOpacity).toBe('1')
})

test('weekly-reference', { tag: '@周报引用标记只在新增显示，保存及再次编辑时隐藏' }, async ({ page }) => {
  const state = await workspace(page)
  await page.goto('/reports?compose=weekly')
  await expect(editor(page).getByLabel('本周目标〔引用 11月23日 星期一〕', { exact: true })).toBeVisible()
  await editor(page).getByLabel('本周目标').fill('改过的本周目标')
  await editor(page).getByRole('button', { name: '提交', exact: true }).click()
  await confirmSave(page)
  await expect(editor(page).getByRole('heading', { name: '编辑周报' })).toBeVisible()
  expect(state.submissions[0]).toMatchObject({ sourceDate: '2026-11-23' })
  await expect(editor(page).getByLabel('本周目标', { exact: true })).toHaveValue('改过的本周目标')
  await page.reload()
  await expect(editor(page).getByLabel('本周目标', { exact: true })).toHaveValue('改过的本周目标')
  await expect(page.getByRole('article').getByText(/〔引用/)).toHaveCount(0)
})

for (const [mode, date] of [
  ['daily', '2026-12-07'],
  ['weekly', '2026-12-11'],
]) {
  test(`deadline-${mode}`, { tag: `@${mode}到截止日18:00时日历未提交标记自动出现` }, async ({ page }) => {
    const time = `${date}T17:59:59+08:00`
    await page.clock.install({ time: new Date(time) })
    await workspace(page, { serverTime: Date.parse(time) })
    await page.goto(`/reports?compose=${mode}`)
    await editor(page).locator('[data-dates-input]').click()
    const day = page.getByRole('button', { name: '2026年12月07日', exact: true })
    await expect(day.locator('[data-status="missing"]')).toHaveCount(0)
    await page.clock.runFor(2000)
    await expect(day.locator('[data-status="missing"]')).toHaveCount(1)
  })
}

test('midnight', { tag: '@跨午夜不改变选中日期和输入，仅按所选历史日期重新计算提醒' }, async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-07T23:59:59+08:00') })
  await workspace(page, { serverTime: Date.parse('2026-12-07T23:59:59+08:00') })
  await page.goto('/reports')
  await expect(editor(page).locator('[data-dates-input]')).toHaveText('2026年12月07日')
  await editor(page).getByLabel('今日目标').fill('跨天保留输入')
  await page.clock.runFor(2000)
  await expect(editor(page).locator('[data-dates-input]')).toHaveText('2026年12月07日')
  await expect(editor(page).getByLabel('今日目标')).toHaveValue('跨天保留输入')
  await expect(editor(page).getByRole('button', { name: '日期提醒', exact: true })).toHaveCount(0)
})
