import { expect, test, type Page } from '@playwright/test'
import { expectCenteredRow, loginAdmin } from './helpers'

const groups = [{ id: 'team', name: '市场一组' }, { id: 'other', name: '市场二组' }]
const periods = {
  year: { kind: 'year', start: '2030-01-01', end: '2030-12-31' },
  quarter: { kind: 'quarter', start: '2030-01-01', end: '2030-03-31' },
  month: { kind: 'month', start: '2030-02-01', end: '2030-02-28' },
  week: { kind: 'week', start: '2030-02-25', end: '2030-03-03' },
}
const reviewedAt = Date.parse('2030-03-01T04:00:00Z')
const blank = (status: 'missing' | 'pending') => ({ status, metrics: null, reviewedAt: null })
function person(name: string, userId: string, amount: number, amountGoal: number, weeklySalesGoal = 50000) {
  const filled = { status: 'filled', reviewedAt: userId === 'peer' ? reviewedAt : null, metrics: {
    opportunities: { count: amount ? 6 : 0, goal: 0, amount, amountGoal }, performance: { amount: 30000.03, amountGoal: 50000 },
    grossProfit: { amount: 2500.25, amountGoal: 5000 },
    projects: { count: 2, goal: 3 }, breakthroughs: userId === 'me' ? { count: 1, goal: 3 } : { count: 2, goal: 2 },
  } }
  const week = { status: 'filled', reviewedAt: userId === 'me' ? reviewedAt : null, metrics: { ...filled.metrics,
    opportunities: { ...filled.metrics.opportunities, goal: 4, amountGoal: 600000 },
    performance: { ...filled.metrics.performance, amountGoal: weeklySalesGoal },
  } }
  return { userId, name, year: filled, quarter: filled, month: filled, week }
}
const me = person('陈晓', 'me', 750000, 1000000)
const peer = person('周明', 'peer', 750000, 750000)
const third = person('李文', 'third', 0, 100000, 40000)
const pending = { ...person('赵敏', 'pending', 0, 0), month: blank('missing'), week: blank('pending') }
const overview = { groups, groupId: 'team', canUseChannels: true, periods, personal: me, members: [me, pending, third, peer] }
const boardUrl = '/marketing?date=2030-03-01'
const endpoint = '**/api/marketing-plans/board/overview?**'
const table = (page: Page) => page.getByRole('table', { name: '组内成员' })
const completion = '**/api/marketing-plans/board/details?*dimension=completion*'
test.beforeEach(async ({ page }) => {
  await page.route(completion, (route) => {
    const query = new URL(route.request().url()).searchParams
    const kind = query.get('kind') as keyof typeof periods
    const owners = query.get('scope') === 'personal' ? [me] : query.get('groupId') === 'other' ? [] : [me, third, peer]
    const items = owners.flatMap((owner) => {
      const base = { userId: owner.userId, userName: owner.name, date: null, customerName: null, explained: false }
      const metrics = owner[kind].metrics
      return (['opportunities', 'projects', 'breakthroughs'] as const).flatMap((type) => {
        const planned = type === 'opportunities' ? (kind === 'week' ? 4 : 0) : metrics[type].goal
        return Array.from({ length: planned }, (_, index) => {
          const completed = index < (type === 'opportunities' ? 1 : metrics[type].count)
          const category = type === 'projects' ? 'noFollowUp' : type === 'breakthroughs' ? 'noBreakthrough' : index === 1 ? 'stop' : 'unmatched'
          return { ...base, type, index, name: `${owner.name} · ${index + 1}`, completed,
            category: completed ? null : category, explained: !completed && category === 'stop' }
        })
      })
    })
    return route.fulfill({ json: { ...periods[kind], items } })
  })
})
const cycle = (page: Page) => page.getByRole('radiogroup', { name: '统计周期' })
const choose = (page: Page, label: string) => cycle(page).getByText(label, { exact: true }).click()

async function mockDetails(page: Page) {
  const queries: URLSearchParams[] = []
  await page.route(endpoint, (route) => route.fulfill({ json: overview }))
  await page.route('**/api/marketing-plans/board/details?**', async (route) => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('dimension') === 'completion') return route.fallback()
    queries.push(query)
    const dimension = query.get('dimension')
    const kind = query.get('kind') as keyof typeof periods
    const memberId = query.get('scope') === 'personal' ? 'me' : query.get('memberId')
    const owners = [me, peer, third].filter((owner) => !memberId || owner.userId === memberId)
    const items = owners.flatMap((owner) => {
      const { userId, name } = owner
      const { opportunities, projects, breakthroughs } = owner[kind].metrics
      const share = opportunities.amount / 6
      const amounts = opportunities.count ? [share + 0.01, share - 0.01, share, share, 2 * share, undefined] : []
      const base = { userId, userName: name }
      const project = (i: number) => ({ ...base, id: `${userId}-${i}`, name: `${name}的项目 ${i + 1}`,
        code: `XM${userId}${i}`, customerName: `示例客户 ${i + 1}` })
      return [
        ...amounts.map((amount, i) => ({ ...project(i), type: 'opportunities', amount, date: '2030-02-28', completed: true })),
        ...Array.from({ length: 3 }, (_, i) => ({ ...project(i), type: 'performance',
          amount: 10000.01, date: '2030-02-27', completed: true })),
        ...[3000.5, -500.25, 0].map((amount, i) => ({ ...project(i), type: 'grossProfit',
          amount, date: '2030-02-27', completed: true })),
        ...Array.from({ length: projects.goal }, (_, i) => ({ ...project(i), type: 'projects',
          date: '2030-02-28', completed: i < projects.count })),
        ...Array.from({ length: breakthroughs.goal }, (_, i) => ({ ...base, type: 'breakthroughs',
          id: `${userId}-customer-${i}`, name: `${name}的客户 ${i + 1}`, code: null, customerName: null,
          date: ['2030-02-28', '2030-03-01', null][i], completed: i < breakthroughs.count })),
      ]
    }).filter(({ type }) => dimension === 'execution' ? type === 'projects' || type === 'breakthroughs' : type === dimension)
    await route.fulfill({ json: { ...periods[kind], dimension, items } })
  })
  return queries
}

test('board-switch', { tag: '@首屏未返回时可切换看板，无用户组不影响个人看板' }, async ({ page }) => {
  await loginAdmin(page)
  const held = Promise.withResolvers<void>()
  let first = true
  await page.route(endpoint, async (route) => {
    if (first) {
      first = false
      await held.promise
    }
    await route.fulfill({ json: { ...overview, groups: [], groupId: null, members: [] } })
  })
  const initial = page.waitForRequest(endpoint)
  await page.goto(boardUrl)
  await initial
  try {
    await page.getByRole('tab', { name: '团队看板' }).click()
    await expect(page.getByText('暂无可查看的用户组')).toBeVisible()
    await page.getByRole('tab', { name: '个人看板' }).click()
    await expect(page.getByRole('region', { name: '我的目标' })).toBeVisible()
    await expect(page.getByText('暂无可查看的用户组')).toHaveCount(0)
  } finally {
    held.resolve()
  }
})

test('overview', { tag: '@两个看板按单周期展示，按周业绩或其他周期商机排序、合计含本人、切组与撤权' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const queries: URLSearchParams[] = []
  const reminders: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/marketing-plans/entries') reminders.push(request.url())
  })
  let revoked = false
  await page.route(endpoint, async (route) => {
    const query = new URL(route.request().url()).searchParams
    queries.push(query)
    const other = query.get('groupId') === 'other'
    if (other && revoked) return route.fulfill({ status: 403, json: {} })
    const next = query.get('date') === '2030-03-04'
    await route.fulfill({ json: {
      ...overview, groups: revoked ? groups.slice(0, 1) : groups,
      ...(other && { groupId: 'other', members: [person('王清', 'other-user', 100, 200)] }),
      ...(next && { periods: { ...periods, month: { kind: 'month', start: '2030-03-01', end: '2030-03-31' },
        week: { kind: 'week', start: '2030-03-04', end: '2030-03-10' } } }),
    } })
  })
  await page.setViewportSize({ width: 1366, height: 720 })
  await page.goto(boardUrl)
  const targets = page.getByRole('region', { name: '我的目标' })
  const group = page.getByRole('region', { name: '团队概览' })
  await expect(targets.getByRole('heading', { name: '我的目标' })).toHaveCSS('font-size', '18px')
  await expect(targets.getByRole('button', { name: /查看全组/ })).toHaveCount(0)
  await expect(cycle(page).getByRole('radio', { name: '周度' })).toBeChecked()
  await expect(targets.getByRole('progressbar')).toHaveCount(4)
  await expect(targets).not.toContainText(/时间进度|还差|占月商机目标/)
  await expect(targets.getByRole('button', { name: /金额明细/ })).toHaveCount(3)
  await expect(targets.getByRole('button', { name: '查看周度目标毛利金额明细' }))
    .toHaveAccessibleDescription('实际毛利 2,500.25 元，预估毛利 5,000 元，达成率 50.01%')
  const weeklyAmount = targets.getByRole('button', { name: '查看周度目标商机金额明细' })
  await expect(weeklyAmount).toHaveAccessibleDescription('已完成 75.00 万元，目标 60.00 万元，达成率 125.00%')
  await expect(weeklyAmount).toContainText('75.00 / 60.00 万元')
  await expect(targets.getByRole('button', { name: '查看周度目标业绩金额明细' }))
    .toHaveAccessibleDescription('已完成 3.00 万元，目标 5.00 万元，达成率 60.00%')
  await expect(group).toHaveCount(0)
  const stats = page.getByRole('region', { name: '计划完成统计' })
  const count = stats.getByRole('button', { name: '查看总数明细，10 项' })
  await expect(count).toBeVisible()
  const countBox = (await count.boundingBox())!
  const categories = (await stats.getByRole('table', { name: '分类完成情况' }).boundingBox())!
  expect(countBox.x + countBox.width).toBeLessThan(categories.x)
  expect(countBox.y).toBeGreaterThanOrEqual(categories.y)
  expect(countBox.y + countBox.height).toBeLessThan(categories.y + categories.height)
  await expect(stats).toContainText('未匹配项目 2')
  await stats.getByRole('button', { name: '查看未完成明细，6 项' }).click()
  const records = page.getByRole('dialog', { name: '计划完成明细' })
  await expect(records.getByRole('row')).toHaveCount(7)
  await records.getByText('待说明 5', { exact: true }).click()
  await expect(records.getByRole('row')).toHaveCount(6)
  await page.keyboard.press('Escape')
  await expect(records).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '本周工作' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: /看板视角|看板周期|明细显示方式/ })).toHaveCount(0)
  await expectCenteredRow(page.getByLabel('选择计划周'), page.getByRole('button', { name: '刷新个人看板' }),
    page.getByRole('button', { name: '新增跟进' }))
  await expect(page.getByRole('button', { name: /上一周|下一周|回到本周/ })).toHaveCount(0)
  await expect(page.locator('[data-workspace-toolbar]')).not.toContainText(/待完结|其中逾期/)
  await expect(page.getByLabel('选择计划周')).toHaveText('2030-02-25 – 2030-03-03')
  expect(queries[0].toString()).toBe('date=2030-02-25')
  const work = page.getByRole('region', { name: '本周工作' })
  await expect(work.getByRole('button', { name: /^查看(商机工作|项目推进|关键人突破)明细$/ }))
    .toHaveText(['商机工作', '项目推进', '关键人突破'])
  await expect(work.getByText('6 / 4', { exact: true })).toHaveCSS('font-size', '16px')
  const execution = targets.getByRole('group', { name: '任务执行率' })
  await expect(execution.getByRole('progressbar', { name: '本周任务进度' })).toHaveAttribute('aria-valuenow', '50')
  await expect(execution).toHaveCSS('background-image', 'none')
  await expect(execution).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const measure = await targets.getByRole('progressbar', { name: '周度目标业绩金额 · 达成率' })
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(targets.getByRole('progressbar', { name: '周度目标商机金额 · 达成率' })).toHaveCSS('background-color', measure)
  expect(await execution.locator('circle').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).stroke))).toContain(measure)
  await expect(work).not.toContainText(/达成率|待跟进|待突破/)
  await expect(targets.getByText('已完成 3 / 6 项')).toBeVisible()
  const plan = targets.getByRole('link', { name: '计划制定' })
  const review = targets.getByRole('link', { name: '计划检视', exact: true })
  await expectCenteredRow(plan, review)
  await expect(plan).toHaveAttribute('href', '/marketing?tab=weekly-monthly&kind=week&date=2030-02-25')
  await expect(review).toHaveAttribute('href', '/marketing?tab=weekly-monthly&kind=week&date=2030-02-25&review=1')
  await expect(targets).toContainText('已复盘')
  const box = (await targets.boundingBox())!
  expect(box.y + box.height).toBeLessThan((await work.boundingBox())!.y)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('personal.png'), animations: 'disabled', fullPage: true })

  for (const [kind, label] of [['year', '年度'], ['quarter', '季度'], ['month', '月度']] as const) {
    await choose(page, label)
    const path = `/marketing?tab=weekly-monthly&kind=${kind}&date=${periods[kind].start}`
    await expect(plan).toHaveAttribute('href', path)
    await expect(review).toHaveAttribute('href', `${path}&review=1`)
    await expect(targets.getByRole('button', { name: `查看${label}目标业绩金额明细` })).toBeVisible()
    await expect(weeklyAmount).toHaveCount(0)
    await expect(work).toHaveCount(0)
  }
  await page.getByRole('tab', { name: '团队看板' }).click()
  await expect(page.getByRole('combobox', { name: '查看用户组' })).toHaveValue('市场一组')
  await expect(page.getByLabel('选择计划月')).toHaveText('2030 年 2 月')
  await expect(targets).toHaveCount(0)
  await expect(work).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新增跟进' })).toHaveCount(0)
  const team = table(page)
  const headers = ['成员', '业绩', '业绩达成率', '实际毛利 / 预估毛利', '毛利达成率', '商机金额', '商机达成率']
  const weekHeaders = [...headers.slice(0, -1), '商机数量', '本周任务']
  await expect(team.getByRole('columnheader')).toHaveText(headers)
  await expect(team.getByRole('columnheader', { name: '商机达成率' })).toHaveAttribute('aria-sort', 'descending')
  const summary = group.getByRole('region', { name: '全组', exact: true })
  await expect(summary).toBeVisible()
  await expect(group).not.toContainText(/本周|任务执行率|商机数量/)
  const memberRows = team.locator('tbody tr')
  await expect(memberRows.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(memberRows.nth(1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(memberRows.first()).toHaveCSS('box-shadow', /inset/)
  await expect(team).not.toContainText('全组')
  await expect(group).not.toContainText(/含本人|计划填报|时间进度|占月商机目标/)
  const sales = summary.getByRole('button', { name: '查看全组月度目标业绩金额明细' })
  await expect(sales).toHaveText('9.00 / 15.00 万元')
  await expect(summary.getByRole('button', { name: '查看全组月度目标毛利金额明细' })).toHaveText('7,500.75 / 15,000 元')
  const total = summary.getByRole('button', { name: '查看全组月度目标商机金额明细' })
  const summaryBox = (await summary.boundingBox())!
  expect(summaryBox.y + summaryBox.height).toBeLessThan((await team.boundingBox())!.y)
  await expectCenteredRow(sales, total)
  await expect(total).toHaveAccessibleDescription('已完成 150.00 万元，目标 185.00 万元，达成率 81.08%')
  await expect(total).toHaveCSS('color', await summary.evaluate((element) => getComputedStyle(element).color))
  const memberNames = team.locator('tbody tr td:first-child button[aria-haspopup="dialog"]')
  await expect(memberNames).toHaveText(['周明', '李文', '赵敏'])
  await expect(team.getByText('陈晓')).toHaveCount(0)
  await expect(team.getByRole('row').filter({ hasText: '赵敏' })).toContainText('未创建')
  const peerRow = team.getByRole('row').filter({ hasText: '周明' })
  await expect(peerRow).toContainText('已复盘')
  await expect(peerRow.locator('[data-label="商机达成率"] [role="progressbar"]')).toHaveAttribute('aria-valuenow', '100')
  await expect(peerRow.locator('[data-label="业绩达成率"] [role="progressbar"]')).toHaveCount(0)
  const members = cycle(page)
  await expect(members.getByRole('radio', { name: '月度' })).toBeChecked()
  for (const label of ['年度', '季度']) {
    await members.getByText(label, { exact: true }).click()
    await expect(group.getByRole('button', { name: `查看全组${label}目标业绩金额明细` })).toBeVisible()
    await expect(team.getByRole('columnheader', { name: '商机达成率' })).toHaveAttribute('aria-sort', 'descending')
  }
  await members.getByText('周度', { exact: true }).click()
  await expect(team.getByRole('columnheader')).toHaveText(weekHeaders)
  await expect(team.getByRole('columnheader', { name: '业绩达成率' })).toHaveAttribute('aria-sort', 'descending')
  await expect(memberNames).toHaveText(['李文', '周明', '赵敏'])
  await expect(peerRow.getByRole('cell'))
    .toHaveText([/周明.*计划项 5\/9/, '3.00 / 5.00 万元', '60.00%', '2,500.25 / 5,000 元', '50.01%', '75.00 / 60.00 万元', '6 / 4', '80.00%'])
  await expect(peerRow.locator('[data-label="业绩达成率"] [role="progressbar"]')).toHaveAttribute('aria-valuenow', '60')
  await expect(team.getByRole('row').filter({ hasText: '赵敏' })).toContainText('未制定')
  await expect(total).toHaveCount(0)
  const weeklyTotal = summary.getByRole('button', { name: '查看全组周度目标商机金额明细' })
  await expect(weeklyTotal).toHaveText('150.00 / 180.00 万元')
  await expect(weeklyTotal).toHaveAccessibleDescription(/达成率 83\.33%/)
  await expect(summary).toContainText('商机数量 12 / 12')
  await expect(group.getByRole('progressbar', { name: '全组本周任务进度' })).toHaveAttribute('aria-valuenow', '68.75')
  await expect(team.getByRole('button', { name: '周明' })).toHaveCSS('font-size', '14px')
  await expect(weeklyTotal).toBeVisible()
  expect(await team.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('team.png'), animations: 'disabled', fullPage: true })
  await page.setViewportSize({ width: 1920, height: 900 })
  await page.getByRole('combobox', { name: '查看用户组' }).click()
  await page.getByRole('option', { name: '市场二组' }).click()
  await expect(team.getByRole('button', { name: '王清' })).toBeVisible()
  await expect(team.getByText('周明')).toHaveCount(0)
  await expect(weeklyTotal).toHaveText('0.01 / 60.00 万元')
  await expect(members.getByRole('radio', { name: '周度' })).toBeChecked()
  await expect(team.getByRole('columnheader')).toHaveText(weekHeaders)
  await expect(page.getByText(/含本人/)).toHaveCount(0)
  await page.getByLabel('选择计划周').click()
  const calendar = page.locator('[data-dates-dropdown]')
  await expect(calendar.getByRole('button', { name: '2030 年 2 月', exact: true })).toBeVisible()
  await calendar.getByRole('button', { name: '下个月' }).click()
  await expect(calendar.locator('thead th')).toHaveCount(7)
  await expect(calendar.locator('[data-week-control]')).toHaveCount(0)
  const selected = calendar.locator('tbody tr:has([data-selected]) > td')
  const hovered = calendar.locator('tbody tr:hover > td')
  const transparent = 'rgba(0, 0, 0, 0)'
  await expect(selected).toHaveCount(7)
  const selectedColor = await selected.first().evaluate((cell) => getComputedStyle(cell).backgroundColor)
  expect(selectedColor).not.toBe(transparent)
  const day = calendar.getByRole('button', { name: '2030-03-06', exact: true })
  await day.hover()
  const hoverColor = await hovered.first().evaluate((cell) => getComputedStyle(cell).backgroundColor)
  expect([transparent, selectedColor]).not.toContain(hoverColor)
  const backgrounds = (elements: Element[]) => elements.map((el) => getComputedStyle(el).backgroundColor)
  expect(await selected.evaluateAll(backgrounds)).toEqual(Array(7).fill(selectedColor))
  expect(await hovered.evaluateAll(backgrounds)).toEqual(Array(7).fill(hoverColor))
  expect(new Set(await calendar.locator('tbody button').evaluateAll(backgrounds))).toEqual(new Set([transparent]))
  await calendar.locator('[data-level-control]').hover()
  await expect(calendar.locator('tbody tr:hover')).toHaveCount(0)
  expect((await calendar.locator('tbody td').evaluateAll(backgrounds)).filter((color) => color !== transparent))
    .toEqual(Array(7).fill(selectedColor))
  await day.click()
  await expect(page.getByLabel('选择计划周')).toHaveText('2030-03-04 – 2030-03-10')
  await expect(team.getByRole('button', { name: '王清' })).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('date=2030-03-04&groupId=other')
  revoked = true
  await page.getByRole('button', { name: '刷新团队看板' }).click()
  await expect(team).toHaveCount(0)
  await expect(page.getByText('王清')).toHaveCount(0)
  await page.getByRole('button', { name: '重新载入看板' }).click()
  await expect(team.getByRole('button', { name: '周明' })).toBeVisible()
  await expect(page.getByLabel('查看用户组')).toHaveCount(0)
  await page.getByRole('tab', { name: '个人看板' }).click()
  await expect(page.getByLabel('选择计划周')).toHaveText('2030-03-04 – 2030-03-10')
  await expect(weeklyAmount).toBeVisible()
  await choose(page, '月度')
  await expect(page.getByLabel('选择计划月')).toHaveText('2030 年 3 月')
  await expect(targets.getByRole('button', { name: '查看月度目标商机金额明细' })).toContainText('75.00 / 100.00 万元')
  expect(reminders).toHaveLength(0)
})

test('drill-down', { tag: '@本人、全组和成员明细使用对应周期，成员弹窗只读，搜索和逐层焦点恢复' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const queries = await mockDetails(page)
  await page.goto(boardUrl)
  const details = page.getByRole('dialog', { name: '商机明细', exact: true })
  const amounts = page.getByRole('dialog', { name: '商机金额明细' })
  await page.getByRole('button', { name: '查看商机工作明细', exact: true }).press('Enter')
  await expect(details.getByText('商机 6 个 · 金额合计 75.00 万元')).toBeVisible()
  await expect(details.getByRole('cell', { name: '12.500001 万元' })).toBeVisible()
  await expect(details.getByRole('row').filter({ hasText: '陈晓的项目 6' }).getByRole('cell').last()).toHaveText('—')
  await expect(details).toContainText('目标金额为周计划中各项商机金额之和')
  await expect(details).not.toContainText('业绩目标')
  await expect(details.getByText('周明的项目 1')).toHaveCount(0)
  expect(queries.at(-1)?.get('scope')).toBe('personal')
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  const sales = page.getByRole('dialog', { name: '业绩完成明细' })
  await page.getByRole('button', { name: '查看周度目标业绩金额明细' }).click()
  await expect(sales.getByText('赢单 3 个 · 业绩合计 3.00 万元')).toBeVisible()
  await expect(sales.getByRole('cell', { name: '1.00 万元' })).toHaveCount(3)
  await expect(sales.getByRole('columnheader')).toHaveText(['项目名称 / 编号', '关联客户', '负责销售', '完结日期', '赢单金额（含税）'])
  await expect(sales.getByRole('radiogroup')).toHaveCount(0)
  expect(queries.at(-1)?.toString()).toBe('kind=week&date=2030-02-25&scope=personal&dimension=performance')
  await page.keyboard.press('Escape')
  await expect(sales).toHaveCount(0)
  const profit = page.getByRole('dialog', { name: '实际毛利明细' })
  await page.getByRole('button', { name: '查看周度目标毛利金额明细' }).click()
  await expect(profit.getByText('赢单 3 个 · 毛利合计 2,500.25 元')).toBeVisible()
  await expect(profit.getByRole('cell', { name: '-500.25 元' })).toBeVisible()
  await expect(profit.getByRole('columnheader')).toHaveText(['项目名称 / 编号', '关联客户', '负责销售', '完结日期', '实际毛利'])
  await profit.getByRole('textbox').fill('XMme1')
  await expect(profit.getByText('赢单 1 个 · 毛利合计 -500.25 元')).toBeVisible()
  await profit.getByRole('button', { name: '关闭窗口' }).click()
  await expect(profit).toHaveCount(0)
  await page.getByRole('tab', { name: '团队看板' }).click()
  await choose(page, '月度')
  await page.getByRole('button', { name: '查看全组月度目标商机金额明细' }).click()
  await expect(amounts.getByText('金额合计 150.00 万元', { exact: true })).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('kind=month&date=2030-02-01&scope=team&dimension=opportunities&groupId=team')
  await page.keyboard.press('Escape')
  await expect(amounts).toHaveCount(0)
  await page.getByRole('button', { name: '查看全组月度目标业绩金额明细' }).click()
  await expect(sales.getByText('赢单 9 个 · 业绩合计 9.00 万元')).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('kind=month&date=2030-02-01&scope=team&dimension=performance&groupId=team')
  await page.keyboard.press('Escape')
  await expect(sales).toHaveCount(0)
  const button = table(page).getByRole('button', { name: '周明' })
  await table(page).getByRole('row').filter({ hasText: '周明' }).click()
  const member = page.getByRole('dialog', { name: '周明 · 个人看板' })
  await expect(member.getByRole('link')).toHaveCount(0)
  await expect(member.getByRole('checkbox')).toHaveCount(0)
  await expect(member.getByRole('button', { name: '查看月度目标商机金额明细' })).toBeVisible()
  await expect(member).not.toContainText(/本周工作|任务执行率/)
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await choose(page, '周度')
  await button.click()
  await expect(member.getByRole('button', { name: '查看周度目标商机金额明细' })).toContainText('75.00 / 60.00 万元')
  await expect(member.getByRole('button', { name: '查看任务执行率明细' })).toHaveText('已完成 4 / 5 项')
  await expect(member.getByText('周明的客户 1')).toBeVisible()
  expect(queries.at(-1)?.get('memberId')).toBe('peer')
  expect(queries.at(-1)?.get('dimension')).toBe('execution')
  await page.screenshot({ path: testInfo.outputPath('member.png'), animations: 'disabled' })
  await member.getByRole('button', { name: '查看项目推进明细', exact: true }).click()
  const progress = page.getByRole('dialog', { name: '项目推进明细' })
  await expect(progress.getByRole('columnheader')).toHaveText(['项目名称 / 编号', '关联客户', '计划成员', '最近跟进', '执行状态'])
  await expect(progress.getByText('已完成 2 / 3 项', { exact: true })).toBeVisible()
  await expect(progress).toContainText('当前阶段达到或超过目标阶段，且本周有项目跟进')
  await expect(progress.getByRole('row').nth(1)).toContainText('2030-02-28')
  await expect(progress.getByRole('row').nth(1)).toContainText('未完成')
  await expect(progress).not.toContainText('¥')
  await page.keyboard.press('Escape')
  await expect(progress).toHaveCount(0)
  const breakthrough = member.getByRole('button', { name: '查看关键人突破明细' })
  await breakthrough.click()
  const customers = page.getByRole('dialog', { name: '关键人突破明细' })
  await expect(customers.getByText('已完成 2 / 2 项', { exact: true })).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('kind=week&date=2030-02-25&scope=team&dimension=breakthroughs&groupId=team&memberId=peer')
  await page.keyboard.press('Escape')
  await expect(breakthrough).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await choose(page, '年度')
  await button.click()
  const wins = member.getByRole('button', { name: '查看年度目标业绩金额明细' })
  await wins.click()
  await expect(sales.getByText('赢单 3 个 · 业绩合计 3.00 万元')).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('kind=year&date=2030-01-01&scope=team&dimension=performance&groupId=team&memberId=peer')
  await page.keyboard.press('Escape')
  await expect(wins).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await choose(page, '季度')
  await button.click()
  const drill = member.getByRole('button', { name: '查看季度目标商机金额明细' })
  await drill.click()
  await expect(amounts.getByText('周明的项目 1')).toBeVisible()
  await expect(amounts.getByText('陈晓的项目 1')).toHaveCount(0)
  expect(queries.at(-1)?.toString()).toBe('kind=quarter&date=2030-01-01&scope=team&dimension=opportunities&groupId=team&memberId=peer')
  const search = amounts.getByRole('textbox')
  await search.fill('XMpeer0')
  await expect(amounts.getByText('金额合计 12.500001 万元', { exact: true })).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(amounts).toHaveCount(0)
  await expect(drill).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await choose(page, '周度')
  await button.click()
  const quantity = member.getByRole('button', { name: '查看商机工作明细', exact: true })
  await quantity.click()
  await expect(details.getByText('周明的项目 1')).toBeVisible()
  await details.getByRole('button', { name: '关闭窗口' }).click()
  await expect(quantity).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await table(page).getByRole('button', { name: '赵敏' }).click()
  const blankWeek = page.getByRole('dialog', { name: '赵敏 · 个人看板' })
  await expect(blankWeek).toContainText('未制定')
  await expect(blankWeek.getByRole('link')).toHaveCount(0)
})

test('breakthroughs', { tag: '@关键人突破按客户展示，部分跟进仍未完成，执行明细合并项目和关键人突破' }, async ({ page }) => {
  await loginAdmin(page)
  const queries = await mockDetails(page)
  await page.goto(boardUrl)
  const trigger = page.getByRole('button', { name: '查看关键人突破明细' })
  await trigger.click()
  const details = page.getByRole('dialog', { name: '关键人突破明细' })
  await expect(details.getByRole('columnheader')).toHaveText(['客户名称', '计划成员', '最近跟进', '执行状态'])
  expect(queries.at(-1)?.toString()).toBe('kind=week&date=2030-02-25&scope=personal&dimension=breakthroughs')
  await expect(details.getByText('已完成 1 / 3 项', { exact: true })).toBeVisible()
  await expect(details).toContainText('本周标为「已达成」的关键人突破跟进须覆盖同一客户的全部指定联系人')
  const partial = details.getByRole('row').filter({ hasText: '陈晓的客户 2' })
  await expect(partial.getByRole('cell')).toHaveText(['陈晓的客户 2', '陈晓', '2030-03-01', '未完成'])
  await expect(details.getByRole('row').filter({ hasText: '陈晓的客户 3' })).toContainText('—')
  await details.getByRole('radiogroup', { name: '执行状态' }).getByText('未完成', { exact: true }).click()
  await expect(details.getByText('已完成 0 / 2 项', { exact: true })).toBeVisible()
  await expect(partial).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.getByRole('tab', { name: '团队看板' }).click()
  await expect(cycle(page).getByRole('radio', { name: '周度' })).toBeChecked()
  await page.getByRole('button', { name: '查看全组任务执行率明细' }).click()
  const execution = page.getByRole('dialog', { name: '任务执行明细' })
  await expect(execution.getByText('已完成 11 / 16 项', { exact: true })).toBeVisible()
  await expect(execution).toContainText('达到或超过目标阶段')
  await expect(execution).toContainText('标为「已达成」')
  expect(queries.at(-1)?.toString()).toBe('kind=week&date=2030-02-25&scope=team&dimension=execution&groupId=team')
  await expect(execution.getByRole('row').filter({ hasText: '周明的项目 1' })).toContainText('项目推进')
  await expect(execution.getByRole('row').filter({ hasText: '陈晓的客户 2' })).toContainText('关键人突破')
})

test('new-links', { tag: '@跨年周只按周一确定四级计划，新建直接预选所属周期' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/marketing?date=2021-01-01')
  for (const [label, kind, start] of [['周', 'week', '2020-12-28'], ['月', 'month', '2020-12-01'], ['年', 'year', '2020-01-01'], ['季度', 'quarter', '2020-10-01']]) {
    await choose(page, label === '季度' ? label : `${label}度`)
    await expect(page.getByRole('link', { name: `新建${label}计划` })).toHaveAttribute('href', new RegExp(`create=${kind}&date=${start}$`))
  }
})

test('permissions', { tag: '@同组互看不要求组长身份，撤权移除他人数据，渠道权限不影响执行率' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  await page.evaluate(() => {
    localStorage.setItem('mantine-color-scheme-value', 'dark')
    localStorage.setItem('custom-theme', '#6655CC')
  })
  const personal = person('陈晓', 'me', 0, 100)
  let removed = false
  await page.route(endpoint, (route) => route.fulfill({ json: {
    ...overview, groups: groups.slice(0, 1), canUseChannels: false, personal,
    members: removed ? [personal] : [personal, person('周明', 'peer', 20, 100)],
  } }))
  await page.route('**/api/marketing-plans/board/details?**', (route) => {
    if (new URL(route.request().url()).searchParams.get('dimension') === 'completion') return route.fallback()
    removed = true
    return route.fulfill({ status: 403, json: {} })
  })
  await page.goto(boardUrl)
  await expect(page.getByRole('button', { name: '查看关键人突破明细' })).toBeVisible()
  await expect(page.getByText(/渠道工作|其他工作|无渠道权限/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '任务统计说明' })).toHaveAccessibleDescription(/只统计项目推进和关键人突破/)
  await expect(page.getByRole('group', { name: '任务执行率' })).toContainText('50.00%')
  await page.getByRole('tab', { name: '团队看板' }).click()
  await expect(table(page).getByRole('row').filter({ hasText: '周明' })).toContainText('80.00%')
  await expect(page.getByLabel('查看用户组')).toHaveCount(0)
  await expect(cycle(page).getByRole('radio', { name: '周度' })).toBeChecked()
  await expect(page.getByRole('progressbar', { name: '全组本周任务进度' })).toHaveAttribute('aria-valuenow', '63.64')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('board-dark.png'), animations: 'disabled', fullPage: true })
  await table(page).getByRole('button', { name: '周明' }).click()
  await expect(page.getByText(/组内暂无其他成员/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/周明/)).toHaveCount(0)
})
