import { expect, test, type Page } from '@playwright/test'
import { expectCenteredRow, loginAdmin } from './helpers'

const groups = [{ id: 'team', name: '市场一组' }, { id: 'other', name: '市场二组' }]
const periods = {
  year: { kind: 'year', start: '2030-01-01', end: '2030-12-31' },
  quarter: { kind: 'quarter', start: '2030-01-01', end: '2030-03-31' },
  month: { kind: 'month', start: '2030-02-01', end: '2030-02-28' },
  week: { kind: 'week', start: '2030-02-25', end: '2030-03-03' },
}
const blank = (status: 'missing' | 'pending') => ({ status, metrics: null })
function person(name: string, userId: string, amount: number, amountGoal: number, channels = true) {
  const filled = { status: 'filled', metrics: {
    opportunities: { count: 6, goal: 4, amount, amountGoal }, performance: { amount: 30000.03, amountGoal: 50000 },
    projects: { count: 2, goal: 3 },
    channels: channels ? { count: 1, goal: 1 } : null,
    tasks: userId === 'me' ? { count: 0, goal: 2 } : { count: 4, goal: 4 },
  } }
  return { userId, name, year: filled, quarter: filled, month: filled, week: filled }
}
const me = person('陈晓', 'me', 750000, 1000000)
const peer = person('周明', 'peer', 750000, 750000)
const pending = { ...person('赵敏', 'pending', 0, 0), month: blank('missing'), week: blank('pending') }
const overview = { groups, groupId: 'team', canUseChannels: true, periods, personal: me,
  members: [me, pending, person('李文', 'third', 0, 100000), peer] }
const boardUrl = '/marketing?date=2030-03-01'
const endpoint = '**/api/marketing-plans/board/overview?**'
const table = (page: Page) => page.getByRole('table', { name: '组内成员' })

async function mockDetails(page: Page) {
  const queries: URLSearchParams[] = []
  await page.route(endpoint, (route) => route.fulfill({ json: overview }))
  await page.route('**/api/marketing-plans/board/details?**', async (route) => {
    const query = new URL(route.request().url()).searchParams
    queries.push(query)
    const dimension = query.get('dimension')
    const kind = query.get('kind') as keyof typeof periods
    const memberId = query.get('scope') === 'personal' ? 'me' : query.get('memberId')
    const owners = [me, peer].filter((owner) => !memberId || owner.userId === memberId)
    const items = owners.flatMap(({ userId, name }) => Array.from({ length: dimension === 'opportunities' ? 6 : 3 }, (_, i) => ({
      userId, userName: name, type: dimension === 'execution' ? 'tasks' : dimension, id: `${userId}-${i}`,
      name: dimension === 'execution' ? `${name}的任务 ${i + 1}` : `${name}的项目 ${i + 1}`,
      code: `XM${userId}${i}`, customerName: `示例客户 ${i + 1}`, date: '2030-02-28', completed: i < 2, deleted: false,
      ...(dimension === 'opportunities' && { amount: 125000 }),
      ...(dimension === 'performance' && { amount: 10000.01, completed: true }),
    })))
    await route.fulfill({ json: { ...periods[kind], dimension, items } })
  })
  return queries
}

test('overview', { tag: '@四周期联动展示本人和组内成员，按月排序、合计含本人、切组与撤权' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const queries: URLSearchParams[] = []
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
  await expect(targets.getByRole('progressbar')).toHaveCount(4)
  await expect(targets.getByText(/时间进度/)).toHaveCount(2)
  await expect(targets.getByText('还差 25 万')).toHaveCount(2)
  await expect(targets.getByRole('button', { name: '查看周度目标商机金额明细' })).toHaveCSS('font-size', '28px')
  await expect(group.getByRole('combobox', { name: '查看用户组' })).toHaveValue('市场一组')
  await expect(page.getByRole('heading', { name: '我的本周工作' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: /看板视角|看板周期|明细显示方式/ })).toHaveCount(0)
  await expectCenteredRow(page.getByRole('button', { name: '上一周' }), page.getByRole('button', { name: '刷新计划看板' }),
    page.getByRole('link', { name: '查看周计划' }))
  await expect(page.getByLabel('选择计划周')).toHaveText('2030-02-25 – 2030-03-03')
  expect(queries[0].toString()).toBe('date=2030-02-25')
  const team = table(page)
  const headers = ['成员', '商机目标', '商机完成', '商机达成率', '业绩目标', '业绩完成', '业绩达成率', '本周任务进度']
  await expect(team.getByRole('columnheader')).toHaveText(headers)
  await expect(team.getByText('全组合计')).toHaveCount(0)
  await expect(group).toContainText('3 / 4 人')
  await expect(group.getByRole('button', { name: '查看全组月度目标业绩金额明细' })).toHaveText('90,000.09 元')
  const total = group.getByRole('button', { name: '查看全组月度目标商机金额明细' })
  await expect(total).toHaveAccessibleDescription('已完成 150 万，目标 185 万，达成率 81.08%')
  await expect(total).toHaveCSS('font-size', '20px')
  await expect(team.locator('tbody tr button[aria-haspopup="dialog"]').filter({ hasText: /周明|李文|赵敏|陈晓/ })).toHaveText(['周明', '李文', '赵敏'])
  await expect(team.getByText('陈晓')).toHaveCount(0)
  await expect(team.getByRole('row').filter({ hasText: '赵敏' })).toContainText('未创建')
  const members = group.getByRole('radiogroup', { name: '团队统计周期' })
  await expect(members.getByRole('radio', { name: '月度' })).toBeChecked()
  await members.getByText('周度', { exact: true }).click()
  await expect(team.getByRole('row').filter({ hasText: '赵敏' })).toContainText('待填写')
  await expect(total).toHaveCount(0)
  const weeklyTotal = group.getByRole('button', { name: '查看全组周度目标商机金额明细' })
  await expect(weeklyTotal).toBeVisible()
  await expect(group.getByText('2030-02-25 – 2030-03-03')).toHaveCSS('font-size', '13px')
  const work = page.getByRole('region', { name: '我的本周工作' })
  await expect(work.getByText('6', { exact: true })).toHaveCSS('font-size', '20px')
  await expect(work.getByRole('group', { name: '本周任务进度' }).getByText('50%')).toHaveCSS('font-size', '14px')
  await expect(work.getByText('已完成 3 / 6 项')).toBeVisible()
  await expect(work.getByText('任务执行率')).toHaveCount(0)
  await expect(team.getByRole('button', { name: '周明' })).toHaveCSS('font-size', '14px')
  await expect(targets.getByText('年度目标')).toHaveCount(0)
  await expect(page.getByText(/含本人/)).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('overview.png'), animations: 'disabled', fullPage: true })
  const workTop = await work.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
  await targets.getByText('季度与年度', { exact: true }).click()
  await expect(targets.getByRole('button', { name: '查看季度目标业绩金额明细' })).toBeVisible()
  await expect(weeklyTotal).toBeVisible()
  await expect(members.getByRole('radio', { name: '周度' })).toBeChecked()
  expect(await work.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)).toBeCloseTo(workTop, 0)
  expect(await team.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 1920, height: 900 })
  await expect(targets.getByRole('button', { name: '查看年度目标业绩金额明细' })).toHaveCSS('font-size', '28px')
  await page.getByRole('combobox', { name: '查看用户组' }).click()
  await page.getByRole('option', { name: '市场二组' }).click()
  await expect(team.getByRole('button', { name: '王清' })).toBeVisible()
  await expect(team.getByText('周明')).toHaveCount(0)
  await expect(group).toContainText('1 / 1 人')
  await expect(targets.getByRole('radio', { name: '季度与年度' })).toBeChecked()
  await targets.getByText('周度与月度', { exact: true }).click()
  await expect(weeklyTotal).toHaveAccessibleDescription(/达成率 50%/)
  await expect(targets.getByRole('button', { name: '查看月度目标商机金额明细' })).toHaveText('75 万')
  await expect(members.getByRole('radio', { name: '周度' })).toBeChecked()
  await expect(team.getByRole('columnheader')).toHaveText(headers)
  await expect(page.getByText(/含本人/)).toHaveCount(0)
  await page.getByRole('button', { name: '下一周' }).click()
  await expect(page.getByLabel('选择计划周')).toHaveText('2030-03-04 – 2030-03-10')
  await expect(team.getByRole('button', { name: '王清' })).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('date=2030-03-04&groupId=other')
  revoked = true
  await page.getByRole('button', { name: '刷新计划看板' }).click()
  await expect(team).toHaveCount(0)
  await expect(page.getByText('王清')).toHaveCount(0)
  await page.getByRole('button', { name: '重新载入看板' }).click()
  await expect(team.getByRole('button', { name: '周明' })).toBeVisible()
  await expect(page.getByLabel('查看用户组')).toHaveCount(0)
})

test('drill-down', { tag: '@本人、全组和成员明细使用对应周期，成员弹窗只读，搜索和逐层焦点恢复' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const queries = await mockDetails(page)
  await page.goto(boardUrl)
  const details = page.getByRole('dialog', { name: '商机明细', exact: true })
  const amounts = page.getByRole('dialog', { name: '商机金额明细' })
  await page.getByRole('button', { name: '查看商机数量明细', exact: true }).press('Enter')
  await expect(details.getByText('商机 6 个 · 金额合计 ¥750,000.00')).toBeVisible()
  await expect(details.getByText('周明的项目 1')).toHaveCount(0)
  expect(queries.at(-1)?.get('scope')).toBe('personal')
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await page.getByRole('button', { name: '查看全组月度目标商机金额明细' }).click()
  await expect(amounts.getByText('金额合计 ¥1,500,000.00', { exact: true })).toBeVisible()
  expect(queries.at(-1)?.toString()).toBe('kind=month&date=2030-02-01&scope=team&dimension=opportunities&groupId=team')
  await page.keyboard.press('Escape')
  await expect(amounts).toHaveCount(0)
  const sales = page.getByRole('dialog', { name: '业绩完成明细' })
  await page.getByRole('button', { name: '查看周度目标业绩金额明细' }).click()
  await expect(sales.getByText('赢单 3 个 · 业绩合计 ¥30,000.03')).toBeVisible()
  await expect(sales.getByRole('columnheader', { name: '完结日期' })).toBeVisible()
  expect(queries.at(-1)?.get('dimension')).toBe('performance')
  await page.keyboard.press('Escape')
  await expect(sales).toHaveCount(0)
  const button = table(page).getByRole('button', { name: '周明' })
  await table(page).getByRole('row').filter({ hasText: '周明' }).click()
  const member = page.getByRole('dialog', { name: '周明 · 个人看板' })
  await expect(member.getByRole('link')).toHaveCount(0)
  await expect(member.getByRole('checkbox')).toHaveCount(0)
  await expect(member.getByRole('button', { name: '查看月度目标商机金额明细' })).toHaveCSS('font-size', '28px')
  await expect(member.getByText('周明的任务 1')).toBeVisible()
  expect(queries.at(-1)?.get('memberId')).toBe('peer')
  expect(queries.at(-1)?.get('dimension')).toBe('execution')
  await page.screenshot({ path: testInfo.outputPath('member.png'), animations: 'disabled' })
  await member.getByRole('button', { name: '查看项目推进明细', exact: true }).click()
  const progress = page.getByRole('dialog', { name: '项目推进明细' })
  await expect(progress.getByRole('columnheader')).toHaveText(['项目名称 / 编号', '关联客户', '计划成员', '最近跟进', '执行状态'])
  await expect(progress.getByText('已完成 2 / 3 项', { exact: true })).toBeVisible()
  await expect(progress.getByRole('row').nth(1)).toContainText('未完成')
  await expect(progress).not.toContainText('¥')
  await page.keyboard.press('Escape')
  await expect(progress).toHaveCount(0)
  await member.getByText('季度与年度', { exact: true }).click()
  const drill = member.getByRole('button', { name: /季度.*商机金额/ })
  await drill.click()
  await expect(amounts.getByText('周明的项目 1')).toBeVisible()
  await expect(amounts.getByText('陈晓的项目 1')).toHaveCount(0)
  expect(queries.at(-1)?.toString()).toBe('kind=quarter&date=2030-01-01&scope=team&dimension=opportunities&groupId=team&memberId=peer')
  const search = amounts.getByRole('textbox')
  await search.fill('XMpeer3')
  await expect(amounts.getByText('金额合计 ¥125,000.00', { exact: true })).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(amounts).toHaveCount(0)
  await expect(drill).toBeFocused()
  const quantity = member.getByRole('button', { name: '查看商机数量明细', exact: true })
  await quantity.click()
  await expect(details.getByText('周明的项目 1')).toBeVisible()
  await details.getByRole('button', { name: '关闭窗口' }).click()
  await expect(quantity).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await table(page).getByRole('button', { name: '赵敏' }).click()
  const blankWeek = page.getByRole('dialog', { name: '赵敏 · 个人看板' })
  await expect(blankWeek).toContainText('待填写')
  await expect(blankWeek.getByRole('link')).toHaveCount(0)
})

test('new-links', { tag: '@跨年周只按周一确定四级计划，新建直接预选所属周期' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/marketing?date=2043-01-01')
  for (const [label, kind, start] of [['周', 'week', '2042-12-29'], ['月', 'month', '2042-12-01'], ['年', 'year', '2042-01-01'], ['季度', 'quarter', '2042-10-01']]) {
    if (kind === 'year') await page.getByText('季度与年度', { exact: true }).click()
    await expect(page.getByRole('link', { name: `新建${label}计划` })).toHaveAttribute('href', new RegExp(`create=${kind}&date=${start}$`))
  }
})

test('permissions', { tag: '@同组互看不要求组长身份，撤权移除他人数据，渠道无权限不计执行率' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  await page.evaluate(() => {
    localStorage.setItem('mantine-color-scheme-value', 'dark')
    localStorage.setItem('custom-theme', '#6655CC')
  })
  const personal = person('陈晓', 'me', 0, 100, false)
  let removed = false
  await page.route(endpoint, (route) => route.fulfill({ json: {
    ...overview, groups: groups.slice(0, 1), canUseChannels: false, personal,
    members: removed ? [personal] : [personal, person('周明', 'peer', 20, 100, false)],
  } }))
  await page.route('**/api/marketing-plans/board/details?**', (route) => {
    removed = true
    return route.fulfill({ status: 403, json: {} })
  })
  await page.goto(boardUrl)
  await expect(page.getByLabel('查看用户组')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查看渠道工作明细', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '任务统计说明' })).toHaveAccessibleDescription(/无渠道权限/)
  await expect(page.getByRole('group', { name: '本周任务进度' })).toContainText('40%')
  await expect(table(page).getByRole('row').filter({ hasText: '周明' })).toContainText('85.71%')
  await expect(page.getByRole('button', { name: '查看全组任务执行率明细' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('board-dark.png'), animations: 'disabled', fullPage: true })
  await table(page).getByRole('button', { name: '周明' }).click()
  await expect(page.getByText(/组内暂无其他成员/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/周明/)).toHaveCount(0)
})
