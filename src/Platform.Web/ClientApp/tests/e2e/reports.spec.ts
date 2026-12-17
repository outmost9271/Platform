import { expect, test, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectCenteredRow } from './helpers'
import { formatReportDate, formatReportRange, getReportWeek, shiftDate } from '../../src/features/reports/public/calendar'
import type { DailyReportEntry, WeeklyReportEntry } from '../../src/features/reports/public/contracts'

const author = { id: '1', name: '测试人员', position: '', avatarUrl: null }
const today = '2026-12-03'
const followUp = '跟进内容将在相关业务模块接入后自动引用。'
const requestToken = 'test-request-token'
const scope = (page: Page) => page.getByRole('radiogroup', { name: '阅读范围' })
const emptyPanel = (page: Page) => page.locator('[data-empty-appearance]').filter({ hasText: '暂无数据' })

async function confirmSave(page: Page) {
  await page
    .getByRole('dialog', { name: /^确认(提交|更新)(日报|周报)？$/ })
    .getByRole('button', { name: /^确认(提交|更新)$/ })
    .click()
}

async function mockWorkspace(page: Page, { anonymous = false, longFollowUp = false, currentDay = today } = {}) {
  const reports: DailyReportEntry[] = []
  const weeklyReports: WeeklyReportEntry[] = []
  const weeklySubmissions: unknown[] = []
  const statuses: number[] = []
  const submissions: unknown[] = []
  const content = longFollowUp ? `${followUp}\n${'滚动验证文本。\n'.repeat(100)}` : followUp

  await page.route('**/api/account/profile', (route) =>
    anonymous ? route.fulfill({ status: 401, json: {} }) : route.fulfill({ json: { userId: author.id } })
  )
  await page.route('**/api/reports/calendar**', (route) =>
    route.fulfill({
      json: {
        serverTime: Date.parse(`${currentDay}T15:00:00+08:00`),
        trackingStart: currentDay,
        workdays: Object.fromEntries(
          Array.from({ length: 50 }, (_, index) => {
            const date = shiftDate(shiftDate(currentDay, -32), index)
            const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
            return [date, weekday !== 0 && weekday !== 6]
          })
        ),
      },
    })
  )
  await page.route('**/api/reports', (route) =>
    route.fulfill({
      json: {
        today: currentDay,
        userId: anonymous ? null : author.id,
        requestToken: anonymous ? null : requestToken,
        followUp: content,
        dailyReports: reports,
        weeklyReports,
      },
    })
  )
  await page.route('**/api/reports/daily', (route) => {
    const request = route.request()
    expect(request.method()).toBe('POST')
    expect(request.headers()['x-csrf-token']).toBe(requestToken)
    const fields = request.postDataJSON() as Omit<DailyReportEntry, 'author'>
    submissions.push(fields)
    const status = statuses.shift() ?? 201
    if (status !== 201) return route.fulfill({ status, json: {} })
    const report = { ...fields, author }
    reports.unshift(report)
    return route.fulfill({ status, json: report })
  })
  await page.route('**/api/reports/weekly', (route) => {
    const request = route.request()
    expect(request.method()).toBe('POST')
    expect(request.headers()['x-csrf-token']).toBe(requestToken)
    const fields = request.postDataJSON() as Omit<WeeklyReportEntry, 'author' | 'weekEnd'>
    weeklySubmissions.push(fields)
    const report = { ...fields, weekEnd: getReportWeek(fields.weekStart).end, author }
    weeklyReports.unshift(report)
    return route.fulfill({ status: 201, json: report })
  })
  return { reports, weeklyReports, statuses, submissions, weeklySubmissions }
}

for (const currentDay of ['2027-01-13', '2027-02-10']) {
  test(`showcase-${currentDay}`, { tag: `@实时展示按业务日期选择周报和日报：${currentDay}` }, async ({ page }) => {
    await mockWorkspace(page, { currentDay })
    await page.goto('/ui-showcase.html?case=calendars')
    await expect(page.locator('iframe')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '禁用日期输入' })).toBeDisabled()
    const states = page.getByRole('button', { name: `今天高亮 ${currentDay}`, exact: true })
    await states.click()
    await expect(states).toHaveAttribute('aria-pressed', 'true')
    const field = page.getByLabel('周报周期', { exact: true })
    const week = getReportWeek(currentDay)
    await expect(field).toHaveText(formatReportRange(week.start, week.end))
    await field.click()
    const calendar = page.locator('[data-dates-dropdown]')
    await expect(calendar.locator('[aria-current="date"]')).toHaveAccessibleName(formatReportDate(currentDay))
    const previous = getReportWeek(shiftDate(currentDay, -7))
    await calendar.getByRole('button', { name: formatReportDate(previous.start), exact: true }).click()
    await expect(field).toHaveText(formatReportRange(previous.start, previous.end))
    await expect(calendar).toBeHidden()
    const daily = page.getByLabel('选择日报日期', { exact: true })
    await expect(daily).toHaveText(formatReportDate(currentDay))
    await daily.click()
    await expect(calendar.getByRole('button', { name: formatReportDate(shiftDate(currentDay, 1)), exact: true })).toBeDisabled()
  })
}

test('showcase-readonly', { tag: '@展示页只渲染组件，读取业务选项和列表，表单不会写入' }, async ({ page }) => {
  const writes: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/') && request.method() !== 'GET') writes.push(`${request.method()} ${path}`)
  })
  await page.route('**/api/service-tickets/options/customers**', (route) =>
    route.fulfill({ json: [{ id: 'customer', name: '接口返回的客户' }] })
  )
  await page.route('**/api/customers?*', (route) => route.fulfill({ json: {
    items: [{ id: 'customer', fullName: '客户列表接口数据', registrationStatus: 'revoked' }], total: 1, page: 1,
  } }))
  await page.route('**/api/customers/customer/contacts', (route) => route.fulfill({ json: {
    items: [{ id: 'contact', name: '联系人接口数据', phones: [] }], total: 1, page: 1,
  } }))
  await page.goto('/ui-showcase.html?theme=dark')
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark')
  await expect(page.getByRole('combobox', { name: '工具栏筛选', exact: true })).toBeVisible()
  const longLabel = '用于检查长选项是否换行并且保留右侧图标空间的一条自定义展示文本'
  await page.getByRole('textbox', { name: '自填长选项（仅演示）', exact: true }).fill(longLabel)
  await page.getByRole('combobox', { name: '长选项与换行', exact: true }).click()
  await expect(page.getByRole('option', { name: longLabel, exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('客户名称', { exact: true }).click()
  await expect(page.getByRole('option', { name: '接口返回的客户' })).toBeVisible()
  const categories = page.getByRole('navigation', { name: '组件分类' })
  await categories.getByRole('link', { name: '列表与分页', exact: true }).click()
  await expect(page.getByRole('list', { name: '客户记录' })).toBeVisible()
  const customer = page.getByRole('listitem').filter({ hasText: '客户列表接口数据' })
  await expect(customer).toContainText('吊销')
  await customer.getByRole('link', { name: '客户列表接口数据' }).click()
  await expect(page.getByRole('heading', { name: '客户列表接口数据' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '联系人接口数据' }).click()
  const contact = page.getByRole('dialog', { name: '联系人接口数据' })
  await expect(contact).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(contact).toBeHidden()
  await page.getByRole('link', { name: '返回客户列表' }).click()
  await expect(customer).toBeVisible()
  await categories.getByRole('link', { name: '表单与弹窗', exact: true }).click()
  await page.getByRole('button', { name: '打开表单弹窗' }).click()
  const calendarDialog = page.getByRole('dialog', { name: '表单日期浮层' })
  await calendarDialog.getByLabel('弹窗表单日期').click()
  await expect(page.locator('[data-dates-dropdown]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(calendarDialog).toBeVisible()
  await expect(page.locator('[data-dates-dropdown]')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(calendarDialog).toBeHidden()
  await page.getByRole('button', { name: '打开演示表单' }).click()
  const dialog = page.getByRole('dialog', { name: '通用表单演示' })
  const title = dialog.getByRole('textbox', { name: /示例标题/ })
  await title.fill('只供演示')
  await page.setViewportSize({ width: desktopMinWidth - 1, height: 720 })
  await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  await expect(dialog).toBeHidden()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await expect(title).toHaveValue('只供演示')
  await expect(title).toBeFocused()
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('表单校验通过，未保存业务数据。')
  await page.getByRole('combobox', { name: '表单演示状态', exact: true }).click()
  await page.getByRole('option', { name: '保存失败', exact: true }).click()
  const inlineForm = page.getByRole('form', { name: '通用表单演示' })
  await inlineForm.getByRole('textbox', { name: /示例标题/ }).fill('失败时保留的标题')
  await inlineForm.getByRole('button', { name: '保存', exact: true }).click()
  await expect(inlineForm.getByRole('alert')).toContainText('保留已填写内容')
  await expect(inlineForm.getByRole('textbox', { name: /示例标题/ })).toHaveValue('失败时保留的标题')
  await categories.getByRole('link', { name: '加载、空态与错误', exact: true }).click()
  await page.getByRole('button', { name: '查看加载失败' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('status')).toBeVisible()
  expect(writes).toEqual([])
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('empty-state', { tag: '@日报、周报及混合列表共用居中的暂无数据空态' }, async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/reports')
  const empty = emptyPanel(page)
  const label = empty.getByRole('status')
  await expect(label).toHaveText('暂无数据')
  const modes = scope(page)
  await expect(modes.getByRole('radio')).toHaveCount(3)
  for (const [title, selected, next] of [
    ['日报', '日报', '周报'],
    ['周报', '周报', '全部'],
    ['日报与周报', '全部', '日报'],
  ]) {
    const heading = page.getByRole('heading', { name: title, exact: true })
    await expect(modes.getByRole('radio', { name: selected, exact: true })).toBeChecked()
    await expect(heading).toBeVisible()
    await expect(label).toBeVisible()
    const panel = (await empty.boundingBox())!
    const filter = page.getByRole('button', { name: '筛选', exact: true })
    const [titleBox, filterBox, modesBox] = await expectCenteredRow(heading, filter, modes, filter.locator('svg'))
    expect(titleBox.x).toBeCloseTo(panel.x, 0)
    expect(titleBox.x).toBeCloseTo((await page.getByRole('heading', { level: 1, name: '汇报' }).boundingBox())!.x, 0)
    expect(modesBox.x).toBeGreaterThanOrEqual(filterBox.x + filterBox.width)
    expect(filterBox.x).toBeGreaterThan(titleBox.x + titleBox.width)
    await expect(filter).toHaveCSS('font-size', '14px')
    expect(filterBox.height).toBeGreaterThanOrEqual(26)
    const icon = (await empty.locator('svg').boundingBox())!
    const text = (await label.boundingBox())!
    expect(panel.height).toBeGreaterThanOrEqual(256)
    expect(text.y).toBeGreaterThan(icon.y + icon.height)
    expect(icon.x + icon.width / 2).toBeCloseTo(panel.x + panel.width / 2, 0)
    expect((icon.y + text.y + text.height) / 2).toBeCloseTo(panel.y + panel.height / 2, 0)
    await modes.getByText(next, { exact: true }).click()
  }
  await expect(modes.getByRole('radio', { name: '日报' })).toBeChecked()
  await expect(page).toHaveURL(/\/reports$/)
})

test('mixed-row-layout', { tag: '@最小桌面宽度下混合列表的作者与首条日期同行，各条日期、图标和类型垂直居中' }, async ({ page }) => {
  const { reports, weeklyReports } = await mockWorkspace(page)
  reports.push({ date: today, author, todayGoal: '今日工作', tomorrowGoal: '明日计划' })
  weeklyReports.push({
    author, weekStart: '2026-11-30', weekEnd: '2026-12-06', thisWeekGoal: '本周工作', nextWeekGoal: '',
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto('/reports?tab=all')
  const group = page.getByRole('region', { name: author.name })
  await expect(group.getByRole('article')).toHaveCount(2)
  await expectCenteredRow(
    page.getByRole('heading', { name: '日报与周报', exact: true }),
    page.getByRole('button', { name: '筛选', exact: true })
  )
  const [, name] = await expectCenteredRow(
    group.locator(':scope > header > [aria-hidden="true"]'),
    group.getByRole('heading', { name: author.name }),
    group.getByRole('article').first().locator('time')
  )
  for (const type of ['日报', '周报']) {
    const article = group.getByRole('article').filter({ has: page.getByText(type, { exact: true }) })
    const time = article.locator('time')
    const [label, date] = await expectCenteredRow(article.getByText(type, { exact: true }), time, time.locator('svg'))
    expect(label.x).toBeGreaterThanOrEqual(name.x + name.width)
    expect(date.x).toBeGreaterThan(label.x + label.width)
  }
})

test('desktop-columns', { tag: '@汇报在最低桌面宽度及以上保持双栏，内嵌编辑操作始终等高且可见' }, async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  const header = composer.locator('header')
  const empty = emptyPanel(page)
  await expect(empty).toBeVisible()
  const expand = header.getByRole('button', { name: '放大新增日报' })
  const toggle = header.getByRole('button', { name: '切换到周报' })
  const submit = header.getByRole('button', { name: '提交' })
  for (const width of [1440, desktopMinWidth, 1920]) {
    await page.setViewportSize({ width, height: 844 })
    const editor = (await composer.boundingBox())!
    const list = (await empty.boundingBox())!
    expect(editor.x).toBeGreaterThan(list.x + list.width)
    expect(editor.y).toBeCloseTo(list.y, 0)
    await expect(submit).toBeInViewport({ ratio: 1 })
    const [zoom, mode, save] = await expectCenteredRow(expand, toggle, submit, header.getByRole('heading'))
    expect([zoom.width, zoom.height, mode.height, save.height]).toEqual([36, 36, 36, 36])
    expect(mode.x + mode.width).toBeLessThan(save.x)
  }
})

test('filter-layout', { tag: '@筛选按钮展开通栏区块并将列表、右侧编辑区一同下移' }, async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/reports')
  const empty = emptyPanel(page)
  const composer = page.getByRole('region', { name: '新增日报' })
  const filter = page.getByRole('button', { name: '筛选', exact: true })
  const panel = page.locator('#reports-filter-panel')
  await expect(empty).toBeVisible()
  await expect(filter).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  const rowBefore = (await empty.boundingBox())!

  await filter.click()
  await expect(filter).toHaveAttribute('aria-expanded', 'true')
  await expect(panel).toBeVisible()
  await expect(panel).toHaveCSS('position', 'static')
  await expect(panel.getByRole('textbox', { name: '搜索作者' })).toBeEditable()
  await expect(panel.getByRole('button', { name: '清除筛选' })).toBeDisabled()
  const filters = (await panel.boundingBox())!
  const list = (await empty.boundingBox())!
  const editor = (await composer.boundingBox())!
  expect(filters.x).toBeCloseTo(list.x, 0)
  expect(filters.x + filters.width).toBeCloseTo(editor.x + editor.width, 0)
  expect(list.y).toBeGreaterThanOrEqual(filters.y + filters.height)
  expect(list.y).toBeGreaterThan(rowBefore.y)
  expect(editor.y).toBeCloseTo(list.y, 0)

  await filter.press('Enter')
  await expect(filter).toHaveAttribute('aria-expanded', 'false')
  await expect(panel).toBeHidden()
  expect((await empty.boundingBox())!.y).toBeCloseTo(rowBefore.y, 0)
})

test('author-filter', { tag: '@作者筛选和清除作用于三种阅读范围，切换、收起和无结果均保留编辑输入' }, async ({ page }) => {
  const { reports, weeklyReports, submissions } = await mockWorkspace(page)
  const other = { ...author, id: '2', name: 'Alice 陈' }
  for (const writer of [author, other]) {
    reports.push({ date: today, author: writer, todayGoal: '日报正文', tomorrowGoal: '明日计划' })
    weeklyReports.push({
      weekStart: '2026-11-30', weekEnd: '2026-12-06', author: writer, thisWeekGoal: '周报正文', nextWeekGoal: '',
    })
  }
  await page.goto('/reports')
  const editor = page.getByRole('region', { name: '编辑日报' })
  const goal = editor.getByLabel('今日目标')
  await goal.fill('保留未保存的目标')
  const filter = page.getByRole('button', { name: /^筛选/ })
  await filter.click()
  const search = page.getByRole('textbox', { name: '搜索作者' })
  const clear = page.getByRole('button', { name: '清除筛选' })
  const articles = page.getByRole('article')
  await search.fill('  LiCe ')
  await expect(articles).toHaveCount(1)
  await expect(articles).toHaveAccessibleName(other.name)
  await filter.click()
  await expect(search).toBeHidden()
  await expect(filter).toHaveText('筛选（1）')
  await scope(page).getByText('全部').click()
  await expect(page).toHaveURL(/tab=all/)
  await expect(page.getByRole('article', { name: other.name })).toHaveCount(2)
  await expect(articles).toHaveCount(2)
  await expect(articles.first()).toContainText('周报正文')
  await expect(articles.last()).toContainText('日报正文')
  await filter.click()
  await expect(search).toHaveValue('  LiCe ')
  for (const name of ['全部', '周报', '日报']) {
    await scope(page).getByText(name, { exact: true }).click()
    await expect(scope(page).getByRole('radio', { name })).toBeChecked()
    const count = name === '全部' ? 2 : 1
    await expect(articles).toHaveCount(count)
    await expect(page.getByRole('article', { name: other.name })).toHaveCount(count)
    if (name !== '全部') await expect(articles).toContainText(`${name}正文`)
    await search.fill('正文')
    await expect(articles).toHaveCount(0)
    await expect(page.getByRole('status').filter({ hasText: '没有匹配该作者的汇报' })).toBeVisible()
    await clear.click()
    await expect(search).toBeEmpty()
    await expect(articles).toHaveCount(count * 2)
    await expect(page.getByRole('article', { name: author.name })).toHaveCount(count)
    await search.fill('陈')
  }
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(goal).toHaveValue('保留未保存的目标')
  await expect(editor.getByRole('button', { name: '更新' })).toBeEnabled()
  expect(submissions).toHaveLength(0)
})

test('shared-instructions', { tag: '@连续十条汇报只展示一次公共说明，逐条跟进和复制保留原文段落' }, async ({ page }) => {
  const { reports, weeklyReports } = await mockWorkspace(page)
  const body = '第一段。\n\n第二段。'
  const detail = '已电话回访。\n\n等待签收。'
  for (let i = 0; i < 9; i++) {
    reports.push({
      author, date: shiftDate(today, -i), todayGoal: i ? `目标${i}` : `\n${body}\n`, tomorrowGoal: '明日计划',
      followUp: i === 0 ? detail : undefined,
    })
  }
  weeklyReports.push({
    author, weekStart: '2026-11-30', weekEnd: '2026-12-06', thisWeekGoal: '周报目标', nextWeekGoal: '',
    followUp: '周报独立跟进',
  })
  await page.goto('/reports?tab=all')
  const articles = page.getByRole('article')
  await expect(articles).toHaveCount(10)
  await expect(page.getByText(followUp, { exact: true })).toHaveCount(1)
  await expect(page.getByRole('note')).toHaveText(followUp)
  await expect(articles.getByText(followUp)).toHaveCount(0)
  await expect(articles.getByRole('heading', { name: '跟进内容' })).toHaveCount(2)
  await expect(articles.first().getByText('周报独立跟进')).toBeVisible()
  const daily = articles.filter({ hasText: '第一段。' })
  await expect(daily.getByText('已电话回访。')).toHaveText(detail, { useInnerText: true })
  const copy = (text: string) => daily.getByText(text, { exact: false }).evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    const data = new DataTransfer()
    node.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
    const nativeCopy = document.querySelector('textarea')!.dispatchEvent(
      new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })
    )
    selection.removeAllRanges()
    return { text: data.getData('text/plain'), nativeCopy }
  })
  expect(await copy('第一段。')).toEqual({ text: body, nativeCopy: true })
  expect(await copy('已电话回访。')).toEqual({ text: detail, nativeCopy: true })
  expect(await copy('明日计划')).toEqual({ text: '明日计划', nativeCopy: true })
  await page.getByRole('button', { name: '放大编辑日报' }).click()
  const modal = page.getByRole('dialog', { name: '编辑日报' })
  await expect(modal.getByText('已电话回访。')).toBeVisible()
  await expect(page.getByText(followUp, { exact: true })).toHaveCount(1)
  await page.route(`**/api/reports/daily/${author.id}/${today}`, (route) => {
    expect(route.request().method()).toBe('PUT')
    const goals = { todayGoal: '更新正文', tomorrowGoal: '明日计划' }
    expect(route.request().postDataJSON()).toEqual(goals)
    return route.fulfill({ json: { author, date: today, ...goals } })
  })
  await modal.getByLabel('今日目标').fill('更新正文')
  await modal.getByRole('button', { name: '更新', exact: true }).click()
  await confirmSave(page)
  await expect(modal).toBeHidden()
  await expect(articles.filter({ hasText: '更新正文' }).getByText('已电话回访。')).toBeVisible()
})

test('workspace-retry', { tag: '@工作区未返回前不显示新增或空结果，首次失败后可重试到编辑' }, async ({ page }) => {
  const { reports } = await mockWorkspace(page)
  reports.push({ author, date: today, todayGoal: '已提交', tomorrowGoal: '原计划' })
  let release!: () => void
  const waiting = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/reports', async (route) => {
    await waiting
    await route.fulfill({ status: 503, json: {} })
  }, { times: 1 })
  await page.goto('/reports')
  await expect(page.getByText('正在加载汇报…')).toBeVisible()
  await expect(page.getByRole('heading', { name: '新增日报' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '提交', exact: true })).toHaveCount(0)
  await expect(emptyPanel(page)).toHaveCount(0)
  release()
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('region', { name: '编辑日报' }).getByLabel('明日目标')).toHaveValue('原计划')
})

async function refreshReports(page: Page) {
  const response = page.waitForResponse('**/api/reports')
  // Run SWR's dedupe cleanup before the minute poll. fastForward collapses both timers onto the same tick.
  await page.clock.runFor(61_000)
  await response
}

test('session-recovery', { tag: '@临时会话错误保留确认及输入并禁止写入，恢复后可继续，失权时撤下原会话' }, async ({ page }) => {
  await page.clock.install()
  const { reports, submissions } = await mockWorkspace(page)
  reports.push({ author, date: '2026-12-02', todayGoal: '之前的目标', tomorrowGoal: '承接' })
  await page.goto('/reports')
  const editor = page.getByRole('region', { name: '新增日报' })
  const input = editor.getByLabel('明日目标')
  await input.fill('保留到恢复')
  await editor.getByRole('button', { name: '提交', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '确认提交日报？' })
  await expect(confirm).toBeVisible()
  await page.route('**/api/account/profile', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await refreshReports(page)
  await expect(confirm.getByRole('button', { name: '确认提交' })).toBeDisabled()
  await confirm.getByRole('button', { name: '返回修改' }).click()
  await expect(input).toHaveValue('保留到恢复')
  await expect(editor.getByRole('button', { name: '提交', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '删除日报' })).toBeDisabled()
  await page.locator('[data-list-mode]').getByRole('button', { name: '重试' }).click()
  await expect(editor.getByRole('button', { name: '提交', exact: true })).toBeEnabled()
  await expect(input).toHaveValue('保留到恢复')
  await page.route('**/api/account/profile', (route) => route.fulfill({ status: 401, json: {} }))
  await page.route('**/api/reports', (route) => route.fulfill({ json: {
    today, userId: null, requestToken: null, followUp, dailyReports: [], weeklyReports: [],
  } }))
  await refreshReports(page)
  await expect(page.getByText('请登录后查看和提交日报与周报。')).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(input).toHaveValue('')
  expect(submissions).toHaveLength(0)
})

test('return-from-tickets', { tag: '@同账号从工单返回复用已确认列表，复核未完成时也按默认周期重新初始化' }, async ({ page }) => {
  await page.clock.install()
  const { reports } = await mockWorkspace(page)
  reports.push({ author, date: '2026-12-02', todayGoal: '上份汇报', tomorrowGoal: '引用目标' })
  await page.goto('/reports')
  const editor = page.getByRole('region', { name: '新增日报' })
  await expect(editor.getByLabel('今日目标')).toHaveValue('引用目标')
  await editor.locator('[data-dates-input]').click()
  await page.getByRole('button', { name: formatReportDate('2026-12-02'), exact: true }).click()
  await expect(page.getByRole('region', { name: '编辑日报' })).toBeVisible()
  await page.getByRole('tab', { name: '服务工单' }).click()
  await expect(page.getByRole('tab', { name: '服务工单' })).toHaveAttribute('aria-selected', 'true')
  await page.clock.fastForward(3000)
  let release!: () => void
  const waiting = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/reports', async (route) => {
    await waiting
    await route.fallback()
  })
  const refreshing = page.waitForRequest('**/api/reports')
  await page.getByRole('tab', { name: '日报与周报' }).click()
  await refreshing
  await expect(page.getByRole('article')).toContainText('上份汇报')
  await expect(editor.locator('[data-dates-input]')).toHaveText(formatReportDate(today))
  await expect(editor.getByLabel('今日目标')).toHaveValue('引用目标')
  await expect(editor.getByLabel('明日目标')).toBeEmpty()
  release()
})

test('background-refresh', { tag: '@还原原文后随后台更新，脏输入遇到变更不覆盖也不切换写入类型' }, async ({ page }) => {
  await page.clock.install()
  const { reports } = await mockWorkspace(page)
  const row = { author, date: today, todayGoal: '原文', tomorrowGoal: '计划' }
  reports.push(row)
  await page.goto('/reports')
  const editor = page.getByRole('region', { name: '编辑日报' })
  const input = editor.getByLabel('今日目标')
  await input.fill('临时修改')
  await input.fill('原文')
  row.todayGoal = '服务器更新'
  await refreshReports(page)
  await expect(input).toHaveValue('服务器更新')
  await expect(editor.getByRole('button', { name: '更新' })).toBeDisabled()
  await input.fill('本地修改')
  row.todayGoal = '再次更新'
  await refreshReports(page)
  await expect(editor.getByRole('alert')).toContainText('已变更')
  await expect(input).toHaveValue('本地修改')
  await expect(editor.getByRole('button', { name: '更新' })).toBeDisabled()
  reports.length = 0
  await refreshReports(page)
  await expect(editor.getByRole('alert')).toContainText('已不存在')
  await expect(input).toHaveValue('本地修改')
  await expect(editor.getByRole('button', { name: '更新' })).toBeDisabled()
  await editor.getByRole('button', { name: '重新载入' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(page.getByRole('region', { name: '新增日报' }).getByLabel('今日目标')).toBeEmpty()
})

test('create-conflict', { tag: '@新增冲突且刷新失败时保留无匹配及输入，重试后不可静默改为更新' }, async ({ page }) => {
  const { reports, statuses, submissions } = await mockWorkspace(page)
  statuses.push(409)
  await page.goto('/reports')
  const editor = page.getByRole('region', { name: '新增日报' })
  await editor.getByLabel('明日目标').fill('我的输入')
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('textbox', { name: '搜索作者' }).fill('无此作者')
  await page.route('**/api/reports', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 })
  await editor.getByRole('button', { name: '提交', exact: true }).click()
  await confirmSave(page)
  await expect(editor.getByRole('alert')).toContainText('已有汇报')
  await expect(page.getByText('没有匹配该作者的汇报')).toBeVisible()
  await expect(page.getByText('汇报加载失败，请稍后重试。')).toBeVisible()
  reports.push({ author, date: today, todayGoal: '其他窗口提交', tomorrowGoal: '其他计划' })
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByText('汇报加载失败，请稍后重试。')).toHaveCount(0)
  await expect(editor.getByLabel('明日目标')).toHaveValue('我的输入')
  await expect(editor.getByRole('button', { name: '提交', exact: true })).toBeDisabled()
  expect(submissions).toHaveLength(1)
})

test('update-not-found', { tag: '@更新返回 404 时复核列表，输入仍按原更新处理' }, async ({ page }) => {
  const { reports, submissions } = await mockWorkspace(page)
  reports.push({ author, date: today, todayGoal: '原文', tomorrowGoal: '计划' })
  await page.route(`**/api/reports/daily/${author.id}/${today}`, (route) => {
    reports.length = 0
    return route.fulfill({ status: 404, json: {} })
  })
  await page.goto('/reports')
  const editor = page.getByRole('region', { name: '编辑日报' })
  await editor.getByLabel('今日目标').fill('未保存修改')
  await editor.getByRole('button', { name: '更新' }).click()
  await confirmSave(page)
  await expect(emptyPanel(page)).toBeVisible()
  await expect(editor.getByRole('alert')).toContainText('已不存在')
  await expect(editor.getByLabel('今日目标')).toHaveValue('未保存修改')
  await expect(editor.getByRole('button', { name: '更新' })).toBeDisabled()
  expect(submissions).toHaveLength(0)
})

test('weekly-save-exit', { tag: '@周报更新确认退场不改变标题、日期或动作，保存中后退只在成功后离开' }, async ({ page }) => {
  const { weeklyReports } = await mockWorkspace(page)
  const row = { author, weekStart: '2026-11-30', weekEnd: '2026-12-06', thisWeekGoal: '本周', nextWeekGoal: '' }
  weeklyReports.push(row)
  let release!: () => void
  const waiting = new Promise<void>((resolve) => { release = resolve })
  let writes = 0
  await page.route(`**/api/reports/weekly/${author.id}/${row.weekStart}`, async (route) => {
    writes++
    await waiting
    await route.fulfill({ json: { ...row, thisWeekGoal: '新目标' } })
  })
  await page.goto('/reports')
  await page.getByRole('button', { name: '切换到周报' }).click()
  const editor = page.getByRole('region', { name: '编辑周报' })
  await editor.getByLabel('本周目标').fill('新目标')
  const update = editor.getByRole('button', { name: '更新' })
  await update.click()
  const confirm = page.getByRole('dialog', { name: '确认更新周报？' })
  await confirm.evaluate((dialog) => {
    const initial = dialog.textContent
    const observer = new MutationObserver(() => {
      if (dialog.isConnected && dialog.textContent !== initial) document.body.dataset.reportChangedOnExit = 'true'
    })
    observer.observe(dialog, { subtree: true, childList: true, characterData: true })
  })
  await confirm.getByRole('button', { name: '返回修改' }).click()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  expect(await page.locator('body').getAttribute('data-report-changed-on-exit')).toBeNull()
  await update.click()
  await confirmSave(page)
  await expect(confirm).toHaveAttribute('aria-busy', 'true')
  await page.goBack()
  await expect(page).toHaveURL(/compose=weekly/)
  await expect(confirm).toBeVisible()
  await expect(page.getByRole('dialog', { name: '放弃未提交的修改？' })).toHaveCount(0)
  release()
  await expect(page).toHaveURL(/\/reports$/)
  expect(writes).toBe(1)
})

test('daily-create', { tag: '@新增日报提交失败时保留输入，成功后加入列表并禁止重复提交' }, async ({ page }) => {
  const { statuses, submissions } = await mockWorkspace(page)
  statuses.push(500)
  await page.goto('/reports')
  await expect(page.getByText('暂无数据', { exact: true })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(0)
  const composer = page.getByRole('region', { name: /^(新增|编辑)日报$/ })
  const goal = composer.getByLabel('今日目标')
  const tomorrow = composer.getByLabel('明日目标')
  const submit = composer.locator('header button[type="submit"]')
  await expect(submit).toHaveText('提交')
  await expect(composer.locator('[data-dates-input]')).toHaveText('2026年12月03日')
  await expect(submit).toBeDisabled()
  await goal.fill('核对进度')
  await tomorrow.fill('回访客户')
  await submit.click()
  await confirmSave(page)
  await expect(composer.getByRole('alert')).toHaveText('日报提交失败，输入已保留，请重试。')
  await expect(goal).toHaveValue('核对进度')
  await expect(tomorrow).toHaveValue('回访客户')
  await expect(page.getByRole('article')).toHaveCount(0)
  await submit.click()
  await confirmSave(page)
  const article = page.getByRole('article')
  await expect(article.getByText('核对进度')).toBeVisible()
  await expect(article.getByText('回访客户')).toBeVisible()
  await expect(page.getByRole('note')).toHaveText(followUp)
  await expect(article.getByText(followUp)).toHaveCount(0)
  await expect(composer.getByRole('heading', { name: '编辑日报' })).toBeVisible()
  await expect(article.getByRole('button', { name: '编辑日报' })).toBeDisabled()
  await expect(composer.getByRole('status')).toHaveCount(0)
  await expect(submit).toHaveText('更新')
  await expect(submit).toBeDisabled()
  expect(submissions).toEqual(Array(2).fill({ date: today, todayGoal: '核对进度', tomorrowGoal: '回访客户' }))
  await page.reload()
  await expect(article).toHaveCount(1)
  await expect(goal).toHaveValue('核对进度')
})

test('expanded-create', { tag: '@放大新增日报共享输入，关闭前确认放弃，提交成功后关闭弹窗' }, async ({ page }) => {
  const { submissions } = await mockWorkspace(page)
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: /^(新增|编辑)日报$/ })
  const expand = composer.getByRole('button', { name: '放大新增日报' })
  const inlineGoal = composer.getByLabel('今日目标', { exact: true })
  const dialog = page.getByRole('dialog', { name: '新增日报' })
  await expect(composer.locator('[data-dates-input]')).toHaveText('2026年12月03日')
  await inlineGoal.fill('内嵌编辑区的目标')
  await expand.click()
  await expect(dialog.locator('[data-dates-input]')).toHaveText('2026年12月03日')
  const expandedGoal = dialog.getByLabel('今日目标', { exact: true })
  await expect(dialog.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await expect(expandedGoal).toHaveValue('内嵌编辑区的目标')
  await expandedGoal.fill('弹窗中的新目标')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.getByRole('dialog', { name: '放弃未提交的修改？' }).getByRole('button', { name: '放弃修改' }).click()
  await expect(dialog).toBeHidden()
  await expect(inlineGoal).toBeEmpty()
  expect(submissions).toHaveLength(0)

  await expand.click()
  await expandedGoal.fill('弹窗中的新目标')
  await dialog.getByLabel('明日目标').fill('明日计划')
  await dialog.getByRole('button', { name: '提交' }).click()
  await confirmSave(page)
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('article').getByText('弹窗中的新目标')).toBeVisible()
  expect(submissions).toHaveLength(1)
  await composer.getByRole('button', { name: '切换到周报', exact: true }).click()
  await expect(page.getByRole('region', { name: '新增周报' })).toBeVisible()
  await expect(page.getByRole('button', { name: '放大新增周报' })).toBeVisible()
})

test('scroll-lock', { tag: '@弹窗和叠加确认框锁定背景滚动时，主页面和编辑区宽度保持稳定' }, async ({ page }) => {
  const { reports } = await mockWorkspace(page)
  reports.push({ date: today, author, todayGoal: '需要换行的日报。\n'.repeat(65), tomorrowGoal: '' })
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '编辑日报' })
  const expand = composer.getByRole('button', { name: '放大编辑日报' })
  const body = page.locator('body')
  const measure = () =>
    page.evaluate(() => {
      const main = document.querySelector('main')!.getBoundingClientRect()
      const pane = document.querySelector('[aria-labelledby="daily-report-composer-title"]')!.getBoundingClientRect()
      return [main.left, main.width, pane.left, pane.width]
    })
  await expect(expand).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(0)
  const baseline = await measure()
  const expectStableLayout = async () => {
    const current = await measure()
    current.forEach((value, index) => expect(Math.abs(value - baseline[index])).toBeLessThan(0.5))
  }

  await expand.click()
  const editor = page.getByRole('dialog', { name: '编辑日报' })
  await expect(body).toHaveAttribute('data-scroll-locked', '1')
  await expectStableLayout()
  await editor.getByLabel('今日目标').fill('临时修改')
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: '放弃未提交的修改？' })
  await expect(confirm.locator('[data-form-actions]')).toHaveCount(0)
  await expect(body).toHaveAttribute('data-scroll-locked', '2')
  await expectStableLayout()
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(body).not.toHaveAttribute('data-scroll-locked', /.+/)
  await expectStableLayout()
})

test('expanded-date', { tag: '@放大窗口根据日期切换新增和编辑，手动换日期前确认是否放弃修改' }, async ({ page }) => {
  const { reports, submissions } = await mockWorkspace(page)
  reports.push({ date: '2026-12-02', author, todayGoal: '已保存的日报', tomorrowGoal: '' })
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  const create = page.getByRole('dialog', { name: '新增日报' })
  const edit = page.getByRole('dialog', { name: '编辑日报' })
  const confirm = page.getByRole('dialog', { name: '放弃未提交的修改？' })
  await composer.getByRole('button', { name: '放大新增日报' }).click()
  await create.locator('[data-dates-input]').click()
  await create.getByRole('button', { name: '2026年12月02日', exact: true }).click()
  const goal = edit.getByLabel('今日目标')
  await expect(goal).toHaveValue('已保存的日报')
  await expect(goal).toBeEditable()
  await expect(edit.getByRole('button', { name: '编辑', exact: true })).toHaveCount(0)
  await goal.fill('未提交的修改')

  const chooseToday = async () => {
    await edit.locator('[data-dates-input]').click()
    await edit.getByRole('button', { name: '2026年12月03日', exact: true }).click()
  }
  await chooseToday()
  const backgroundEditor = page.locator('[role="dialog"][inert]').filter({ hasText: '编辑日报' })
  await expect(backgroundEditor).toBeVisible()
  await expect(backgroundEditor.locator('textarea').first()).toHaveValue('未提交的修改')
  await expect(confirm.getByRole('button', { name: '继续编辑' })).toBeFocused()
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(edit.locator('[data-dates-input]')).toHaveText('2026年12月02日')
  await expect(goal).toHaveValue('未提交的修改')
  await chooseToday()
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(create.locator('[data-dates-input]')).toHaveText('2026年12月03日')
  await expect(create.getByLabel('今日目标')).toBeEmpty()
  expect(submissions).toHaveLength(0)
})

test('dirty-edit', { tag: '@选择已提交的日期后在编辑区编辑，只有实际改动才可提交' }, async ({ page }) => {
  const { reports, submissions } = await mockWorkspace(page)
  const report = { date: '2026-12-02', author, todayGoal: '历史目标', tomorrowGoal: '原计划' }
  reports.push(report, { ...report, date: '2026-12-01', todayGoal: '另一条日报' })
  await page.route(`**/api/reports/daily/${author.id}/${report.date}`, async (route) => {
    expect(route.request().method()).toBe('PUT')
    expect(route.request().postDataJSON()).toEqual({ todayGoal: '历史目标', tomorrowGoal: '新计划' })
    reports[0] = { ...report, tomorrowGoal: '新计划' }
    await route.fulfill({ json: reports[0] })
  })

  await page.goto('/reports')
  const composer = page.getByRole('region', { name: /^(新增|编辑)日报$/ })
  const date = composer.locator('[data-dates-input]')
  const tomorrow = composer.getByLabel('明日目标（必填）', { exact: true })
  const edit = composer.getByRole('button', { name: '编辑', exact: true })
  const submit = composer.locator('button[type="submit"]')
  await expect(submit).toHaveText('提交')
  await expect(date).toHaveText('2026年12月03日')
  await expect(edit).toHaveCount(0)
  await date.click()
  await page.getByRole('button', { name: '2026年12月02日', exact: true }).click()
  await expect(tomorrow).toHaveValue('原计划')
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(composer.getByRole('heading', { name: '编辑日报' })).toBeVisible()
  await expect(submit).toHaveText('更新')
  await expect(tomorrow).toBeEditable()
  await expect(submit).toBeDisabled()
  const selectedEdit = page
    .getByRole('article')
    .filter({ hasText: '历史目标' })
    .getByRole('button', { name: '编辑日报' })
  const otherEdit = page
    .getByRole('article')
    .filter({ hasText: '另一条日报' })
    .getByRole('button', { name: '编辑日报' })
  await expect(selectedEdit).toBeDisabled()
  await expect(otherEdit).toBeEnabled()
  await tomorrow.fill('新计划')
  await expect(submit).toBeEnabled()
  await tomorrow.fill('原计划')
  await expect(submit).toBeDisabled()
  await tomorrow.fill('临时修改')
  const expanded = page.getByRole('dialog', { name: '编辑日报' })
  const expandedTomorrow = expanded.getByLabel('明日目标（必填）', { exact: true })
  const confirmation = page.getByRole('dialog', { name: '放弃未提交的修改？' })
  await composer.getByRole('button', { name: '放大编辑日报' }).click()
  await expect(expandedTomorrow).toBeEditable()
  await expect(expandedTomorrow).toHaveValue('临时修改')
  await expandedTomorrow.fill('放大编辑后的临时修改')
  const close = expanded.getByRole('button', { name: '关闭', exact: true })
  await close.click()
  await confirmation.getByRole('button', { name: '继续编辑' }).click()
  await expect(expandedTomorrow).toHaveValue('放大编辑后的临时修改')
  await close.click()
  await confirmation.getByRole('button', { name: '放弃修改' }).click()
  const expandedRoot = page.locator('[role="dialog"]').filter({ hasText: '编辑日报' })
  await expect(expandedRoot).toHaveCount(0)
  await expect(composer.getByRole('heading', { name: '编辑日报' })).toBeVisible()
  await expect(tomorrow).toHaveValue('原计划')
  await tomorrow.fill('右侧窗格中的临时修改')
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const opened = [...document.querySelectorAll('[role="dialog"] h2')].some(
        (heading) => heading.textContent === '编辑日报'
      )
      if (opened) document.body.dataset.expandedReportFlashed = 'true'
    })
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })
  })
  await otherEdit.click()
  await confirmation.getByRole('button', { name: '继续编辑' }).click()
  await expect(date).toHaveText('2026年12月02日')
  await expect(tomorrow).toHaveValue('右侧窗格中的临时修改')
  await otherEdit.click()
  await confirmation.getByRole('button', { name: '放弃修改' }).click()
  await expect(confirmation).toBeHidden()
  expect(await page.locator('body').getAttribute('data-expanded-report-flashed')).toBeNull()
  await expect(date).toHaveText('2026年12月01日')
  await expect(otherEdit).toBeDisabled()
  await expect(selectedEdit).toBeEnabled()
  await selectedEdit.click()
  await expect(date).toHaveText('2026年12月02日')
  await expect(tomorrow).toHaveValue('原计划')
  await composer.getByRole('button', { name: '放大编辑日报' }).click()
  await expandedTomorrow.fill('新计划')
  await expanded.getByRole('button', { name: '更新' }).click()
  await confirmSave(page)
  await expect(expanded).toBeHidden()
  await expect(page.getByRole('article').getByText('新计划')).toBeVisible()
  await expect(composer.getByRole('heading', { name: '编辑日报' })).toBeVisible()
  await expect(tomorrow).toBeEditable()
  await expect(submit).toBeDisabled()
  expect(submissions).toHaveLength(0)
})

test('delete-target', { tag: '@同一作者新增首条记录不改变正在确认删除的对象' }, async ({ page }) => {
  await page.clock.install()
  const { reports } = await mockWorkspace(page)
  const previous = '2026-12-02'
  reports.push({ author, date: previous, todayGoal: '待删除', tomorrowGoal: '计划' })
  await page.goto('/reports')
  await page.getByRole('button', { name: '删除日报' }).click()
  const dialog = page.getByRole('dialog', { name: '删除日报' })
  await expect(dialog).toContainText(formatReportDate(previous))
  reports.push({ author, date: today, todayGoal: '刚提交', tomorrowGoal: '新计划' })
  await refreshReports(page)
  await expect(page.locator('article')).toHaveCount(2)
  await expect(dialog).toContainText(formatReportDate(previous))
  await dialog.getByRole('button', { name: '取消' }).click()
})

test('author-actions', { tag: '@只有作者看到编辑和删除按钮，删除需要确认' }, async ({ page }) => {
  const { reports } = await mockWorkspace(page)
  reports.push(
    { date: today, author, todayGoal: '我的目标', tomorrowGoal: '' },
    { date: today, author: { ...author, id: '2', name: '其他人员' }, todayGoal: '他人的目标', tomorrowGoal: '' }
  )
  let editAttempts = 0
  let deleteAttempts = 0
  await page.route(`**/api/reports/daily/${author.id}/${today}`, (route) => {
    const request = route.request()
    expect(request.headers()['x-csrf-token']).toBe(requestToken)
    if (request.method() === 'PUT') {
      editAttempts++
      expect(request.postDataJSON()).toEqual({ todayGoal: '修改后的目标', tomorrowGoal: '明日计划' })
      if (editAttempts === 1) return route.fulfill({ status: 500, json: {} })
      reports[0] = { ...reports[0], ...request.postDataJSON() }
      return route.fulfill({ json: reports[0] })
    }
    expect(request.method()).toBe('DELETE')
    deleteAttempts++
    if (deleteAttempts === 1) return route.fulfill({ status: 500, json: {} })
    reports.shift()
    return route.fulfill({ status: 204 })
  })

  await page.goto('/reports?compose=weekly')
  await expect(page.getByRole('region', { name: '新增周报' })).toBeVisible()
  const mine = page.getByRole('article', { name: author.name })
  const other = page.getByRole('article', { name: '其他人员' })
  await expect(other.getByText('他人的目标')).toBeVisible()
  await expect(other.getByRole('button', { name: '编辑日报' })).toHaveCount(0)
  await expect(other.getByRole('button', { name: '删除日报' })).toHaveCount(0)
  await mine.getByRole('button', { name: '编辑日报' }).click()
  const edit = page.getByRole('region', { name: /^(新增|编辑)日报$/ })
  await expect(edit.getByRole('heading', { name: '编辑日报' })).toBeVisible()
  const goal = edit.getByLabel('今日目标', { exact: true })
  const save = edit.getByRole('button', { name: '更新' })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(goal).toHaveValue('我的目标')
  await expect(goal).toBeEditable()
  await expect(save).toBeDisabled()
  await goal.fill('修改后的目标')
  await edit.getByLabel('明日目标').fill('明日计划')
  await save.click()
  await confirmSave(page)
  await expect(edit.getByRole('alert')).toContainText('输入已保留')
  await expect(goal).toHaveValue('修改后的目标')
  await save.click()
  await confirmSave(page)
  await expect(mine.getByText('修改后的目标')).toBeVisible()
  await expect(save).toBeDisabled()

  const remove = mine.getByRole('button', { name: '删除日报' })
  const confirmation = page.getByRole('dialog', { name: '删除日报' })
  await remove.click()
  await confirmation.getByRole('button', { name: '取消' }).click()
  await expect(confirmation).toBeHidden()
  expect(deleteAttempts).toBe(0)
  await remove.click()
  const submitDelete = confirmation.getByRole('button', { name: '删除日报' })
  await submitDelete.click()
  await expect(confirmation.getByRole('alert')).toContainText('删除日报失败')
  await expect(mine).toBeVisible()
  expect(deleteAttempts).toBe(1)
  await submitDelete.click()
  await expect(confirmation).toBeHidden()
  await expect(mine).toHaveCount(0)
  await expect(other).toBeVisible()
  expect(deleteAttempts).toBe(2)
})

test('guest-instructions', { tag: '@未登录时仍显示一次公共跟进说明，但发布按钮停用' }, async ({ page }) => {
  await mockWorkspace(page, { anonymous: true })
  await page.goto('/reports')
  await expect(page.getByText('请登录后查看和提交日报与周报。')).toBeVisible()
  const composer = page.getByRole('region', { name: '新增日报' })
  await expect(page.getByRole('note')).toHaveText(followUp)
  await expect(composer.getByText(followUp)).toHaveCount(0)
  await composer.getByLabel('今日目标').fill('工作目标')
  await expect(composer.getByRole('button', { name: '提交' })).toBeDisabled()
})

test('year-boundary', { tag: '@跨年本周使用北京时间，选同周保留输入并补取周一所在年份' }, async ({ page }) => {
  await mockWorkspace(page, { currentDay: '2027-01-01' })
  await page.clock.setFixedTime(new Date('2024-01-01T06:00:00Z'))
  const requests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/reports/calendar') requests.push(url.search)
  })
  await page.goto('/reports?compose=weekly')
  const editor = page.getByRole('region', { name: '新增周报' })
  const input = editor.getByLabel('本周目标')
  await input.fill('跨年周输入')
  const date = editor.locator('[data-dates-input]')
  await expect(date).toHaveText(formatReportRange('2026-12-28', '2027-01-03'))
  await date.click()
  const calendar = page.locator('[data-dates-dropdown]')
  await expect(calendar.locator('[aria-current="date"]')).toHaveAccessibleName(formatReportDate('2027-01-01'))
  await calendar.getByRole('button', { name: formatReportDate('2026-12-30'), exact: true }).click()
  await expect.poll(() => requests).toContain('?year=2026')
  expect(requests).toContain('')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(input).toHaveValue('跨年周输入')
})

test('week-selection', { tag: '@周报日历整周选择，今天沿用日报选中色，禁用日期悬停仍有底色' }, async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/reports')
  await page.locator('[data-dates-input]').click()
  const dailySelected = page
    .locator('[data-dates-dropdown]')
    .getByRole('button', { name: '2026年12月03日', exact: true })
  await expect(dailySelected).toHaveAttribute('data-selected', 'true')
  const selectedColor = await dailySelected.evaluate((day) => getComputedStyle(day, '::before').backgroundColor)

  await page.goto('/reports?compose=weekly')
  const composer = page.getByRole('region', { name: '新增周报' })
  const input = composer.locator('[data-dates-input]')
  await expect(input).toHaveText('2026年11月30日 – 12月06日')
  await input.click()
  const calendar = page.locator('[data-dates-dropdown]')
  const weekdays = calendar.locator('thead tr').first().locator('th, td')
  await expect(weekdays).toHaveCount(7)
  await expect(weekdays).toHaveText(['一', '二', '三', '四', '五', '六', '日'])
  const currentWeek = calendar.getByRole('button', { name: '2026年11月30日', exact: true })
  const currentRow = calendar
    .locator('tr')
    .filter({ has: page.getByRole('button', { name: '2026年11月30日', exact: true }) })
  await expect(currentWeek).toHaveAttribute('data-selected', 'true')
  await expect(currentRow.getByRole('cell')).toHaveCount(7)
  await expect(currentRow.locator('button[data-selected]')).toHaveCount(7)
  const currentDay = currentRow.getByRole('button', { name: '2026年12月03日', exact: true })
  await expect(currentDay).toHaveAttribute('aria-current', 'date')
  const todayFill = currentDay.locator('[data-calendar-number]')
  await expect(todayFill).toHaveCSS('background-color', selectedColor)
  expect((await todayFill.boundingBox())!.width).toBeLessThan((await currentDay.boundingBox())!.width)
  await expect(currentRow.locator('[aria-current="date"]')).toHaveCount(1)
  await expect(currentRow.getByRole('button', { name: '2026年12月06日', exact: true })).toBeEnabled()
  await expect(calendar.getByRole('button', { name: '2026年12月07日', exact: true })).toBeDisabled()
  const futureDay = calendar.getByRole('button', { name: '2026年12月08日', exact: true })
  await expect(futureDay).toBeDisabled()
  await expect(futureDay).toHaveCSS('cursor', 'not-allowed')
  const currentBounds = (await currentRow.boundingBox())!
  const nextBounds = (await futureDay.locator('xpath=ancestor::tr').boundingBox())!
  expect(nextBounds.y - currentBounds.y - currentBounds.height).toBeCloseTo(4, 0)
  const dayCell = futureDay.locator('..')
  const restingColor = await dayCell.evaluate((cell) => getComputedStyle(cell).backgroundColor)
  await futureDay.hover()
  await expect(dayCell).not.toHaveCSS('background-color', restingColor)
  await expect(currentWeek).toHaveAttribute('data-selected', 'true')

  await calendar.locator('button[data-direction="previous"]').click()
  await expect(currentDay).toHaveAttribute('data-outside', 'true')
  await expect(currentDay).toHaveCSS('opacity', '1')
  await expect(todayFill).toHaveCSS('background-color', selectedColor)
  const previousWeek = calendar.getByRole('button', { name: '2026年11月25日', exact: true })
  await previousWeek.press('Enter')
  await expect(input).toHaveText('2026年11月23日 – 11月29日')
  await expect(calendar).toBeHidden()
  await composer.getByRole('button', { name: '放大新增周报' }).click()
  const dialogInput = page.getByRole('dialog', { name: '新增周报' }).locator('[data-dates-input]')
  await expect(dialogInput).toHaveText('2026年11月23日 – 11月29日')
  await dialogInput.click()
  await expect(weekdays).toHaveCount(7)
  await expect(weekdays).toHaveText(['一', '二', '三', '四', '五', '六', '日'])
})

test('weekly-lifecycle', { tag: '@周报与日报独立，可提交、放大编辑、在混合列表查看并删除周报' }, async ({ page }) => {
  const { reports, weeklyReports, submissions, weeklySubmissions } = await mockWorkspace(page)
  const weekStart = '2026-11-30'
  reports.push({ date: weekStart, author, todayGoal: '同日的日报', tomorrowGoal: '' })
  let weeklyDeletes = 0
  await page.route(`**/api/reports/weekly/${author.id}/${weekStart}`, async (route) => {
    expect(route.request().headers()['x-csrf-token']).toBe(requestToken)
    if (route.request().method() === 'PUT') {
      const goals = route.request().postDataJSON()
      expect(goals).toEqual({ thisWeekGoal: '已调整的本周目标', nextWeekGoal: '下周工作' })
      weeklyReports[0] = { ...weeklyReports[0], ...goals }
      return route.fulfill({ json: weeklyReports[0] })
    }
    expect(route.request().method()).toBe('DELETE')
    weeklyDeletes++
    weeklyReports.shift()
    return route.fulfill({ status: 204 })
  })
  const legacyKey = `platform:weekly-report-draft:${weekStart}:${author.id}`
  await page.addInitScript(
    (key) => sessionStorage.setItem(key, JSON.stringify({ todayGoal: '旧版周报草稿' })),
    legacyKey
  )
  await page.goto('/reports')
  const daily = page.getByRole('region', { name: '新增日报' })
  await daily.getByLabel('今日目标').fill('尚未提交的日报')
  await daily.getByRole('button', { name: '切换到周报', exact: true }).click()
  await page.getByRole('dialog', { name: '放弃未提交的修改？' }).getByRole('button', { name: '放弃修改' }).click()
  const createWeekly = page.getByRole('region', { name: '新增周报' })
  await expect(createWeekly.locator('[data-dates-input]')).toHaveText('2026年11月30日 – 12月06日')
  await expect(page.getByRole('note')).toHaveText(followUp)
  await expect(createWeekly.getByText(followUp)).toHaveCount(0)
  await createWeekly.getByRole('button', { name: '放大新增周报' }).click()
  const newDialog = page.getByRole('dialog', { name: '新增周报' })
  await expect(newDialog.getByLabel('本周目标')).toBeEmpty()
  await newDialog.getByLabel('本周目标').fill('新周报目标')
  await newDialog.getByLabel('下周目标').fill('下周工作')
  await newDialog.getByRole('button', { name: '提交' }).click()
  await confirmSave(page)
  await expect(newDialog).toBeHidden()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article').first()).toContainText('同日的日报')

  await scope(page).getByText('周报', { exact: true }).click()
  await expect(scope(page).getByRole('radio', { name: '周报' })).toBeChecked()
  const weeklyArticle = page.getByRole('article').filter({ hasText: '下周工作' })
  await expect(weeklyArticle.locator('time')).toHaveText('2026年11月30日 – 12月06日')
  await expect(weeklyArticle.getByText('新周报目标')).toBeVisible()
  const weeklyEdit = weeklyArticle.getByRole('button', { name: '编辑周报' })
  await expect(weeklyEdit).toBeDisabled()
  const editWeekly = page.getByRole('region', { name: '编辑周报' })
  await editWeekly.getByRole('button', { name: '切换到日报', exact: true }).click()
  await expect(daily.getByLabel('今日目标')).toBeEmpty()
  await expect(daily.getByRole('button', { name: '切换到周报' })).toHaveText('切换到周报')
  await weeklyEdit.click()
  await expect(weeklyEdit).toBeDisabled()
  await editWeekly.getByRole('button', { name: '放大编辑周报' }).click()
  const editDialog = page.getByRole('dialog', { name: '编辑周报' })
  await editDialog.getByLabel('本周目标').fill('已调整的本周目标')
  await editDialog.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('dialog', { name: '放弃未提交的修改？' }).getByRole('button', { name: '继续编辑' }).click()
  await editDialog.getByRole('button', { name: '更新' }).click()
  await confirmSave(page)
  await expect(weeklyArticle.getByText('已调整的本周目标')).toBeVisible()
  await expect(editDialog).toBeHidden()

  await scope(page).getByText('全部', { exact: true }).click()
  await expect(scope(page).getByRole('radio', { name: '全部' })).toBeChecked()
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article').first()).toContainText('已调整的本周目标')
  await weeklyArticle.getByRole('button', { name: '删除周报' }).click()
  await page.getByRole('dialog', { name: '删除周报' }).getByRole('button', { name: '删除周报' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article').first()).toContainText('同日的日报')
  expect(weeklySubmissions).toEqual([{ weekStart, thisWeekGoal: '新周报目标', nextWeekGoal: '下周工作' }])
  expect(submissions).toHaveLength(0)
  expect(weeklyDeletes).toBe(1)
})

test('future-date', { tag: '@日报禁止选择未来日期，切换前确认放弃，返回不恢复旧输入' }, async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: /^(新增|编辑)日报$/ })
  const date = composer.locator('[data-dates-input]')
  const goal = composer.getByLabel('今日目标')
  await expect(date).toHaveText('2026年12月03日')
  await goal.fill('今天的目标')
  await date.click()
  await expect(page.getByRole('button', { name: '2026年12月04日', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: '2026年12月02日', exact: true }).click()
  await page.getByRole('dialog', { name: '放弃未提交的修改？' }).getByRole('button', { name: '放弃修改' }).click()
  await expect(goal).toBeEmpty()
  await goal.fill('昨天的目标')
  await composer.getByLabel('明日目标').fill('明日计划')
  await composer.getByRole('button', { name: '提交' }).click()
  await confirmSave(page)
  await expect(page.getByRole('article').getByText('昨天的目标')).toBeVisible()
  await date.click()
  await page.getByRole('button', { name: '2026年12月03日', exact: true }).click()
  await expect(goal).toHaveValue('明日计划')
})

test('editor-resize', { tag: '@桌面右侧编辑区内容较少时仍填满视口剩余高度，并随窗口缩放' }, async ({ page }) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  await expect(page.getByRole('note')).toHaveText(followUp)

  for (const height of [1000, 760, 620, 1000]) {
    await page.setViewportSize({ width: 1440, height })
    await expect
      .poll(() => composer.evaluate((panel) => Math.abs(innerHeight - panel.getBoundingClientRect().bottom - 16)))
      .toBeLessThanOrEqual(2)
    await expect(composer.getByRole('button', { name: '提交' })).toBeInViewport()
  }
})

test('editor-short', { tag: '@桌面编辑区固定在列表右侧，窗口变矮时保持跟进内容末尾可见' }, async ({ page }) => {
  const { reports } = await mockWorkspace(page, { longFollowUp: true })
  reports.push({ date: today, author, todayGoal: '布局测试', tomorrowGoal: '' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '编辑日报' })
  const article = page.getByRole('article')
  await expect(article).toBeVisible()
  const reportBounds = (await article.boundingBox())!
  expect((await composer.boundingBox())!.x).toBeGreaterThan(reportBounds.x + reportBounds.width)
  await expect(composer).toHaveCSS('position', 'sticky')
  const list = composer.getByRole('region', { name: '跟进内容' }).getByRole('list')
  await expect(page.getByRole('note')).toHaveCount(0)
  await expect(article.getByText(/滚动验证文本/)).toContainText(followUp)
  await expect(list.getByText(/滚动验证文本/)).toContainText(followUp)
  await expect(list.getByText(/滚动验证文本/)).toBeVisible()
  await expect.poll(() => list.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(0)
  const pageScroll = await page.evaluate(() => scrollY)
  await list.evaluate((node) => (node.scrollTop = node.scrollHeight))
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  expect(await page.evaluate(() => scrollY)).toBe(pageScroll)
  const bottomDistance = (node: HTMLElement) => node.scrollHeight - node.clientHeight - node.scrollTop
  await page.setViewportSize({ width: 1440, height: 740 })
  await expect.poll(() => list.evaluate(bottomDistance)).toBeLessThanOrEqual(2)
  await page.setViewportSize({ width: 1440, height: 650 })
  const scrollport = composer.locator('form > div')
  await expect.poll(() => scrollport.evaluate(bottomDistance)).toBeLessThanOrEqual(2)
  // Move up during the final resize compensation, before its timer can restore the old position.
  const remaining = await scrollport.evaluate(async (body) => {
    window.dispatchEvent(new Event('resize'))
    body.scrollTop -= 120
    await new Promise((resolve) => setTimeout(resolve, 80))
    return body.scrollHeight - body.clientHeight - body.scrollTop
  })
  expect(remaining).toBeGreaterThanOrEqual(118)
})
