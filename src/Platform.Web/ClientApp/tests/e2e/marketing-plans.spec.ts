import { expect, test, type Page } from '@playwright/test'
import { getBusinessToday } from '../../src/shared/utils/businessDate'
import { getCalendarWeek } from '../../src/shared/utils/calendarWeek'
import { expectCenteredRow, loginAdmin } from './helpers'

const plansUrl = '/marketing?tab=weekly-monthly'

function planRow(page: Page, kind: string, start: string) {
  return page.getByRole('table', { name: /计划列表$/ }).getByRole('row')
    .filter({ has: page.locator(`a[href*="kind=${kind}&date=${start}"]`) })
}

async function revealMonth(page: Page, date: string) {
  const nav = page.getByRole('navigation', { name: '计划日历' })
  const year = `${date.slice(0, 4)} 年`
  const picker = nav.getByRole('button', { name: '计划年度' })
  const selected = Number((await picker.innerText()).slice(0, 4))
  const target = Number(date.slice(0, 4))
  if (selected !== target) {
    await picker.click()
    const calendar = page.locator('[data-dates-dropdown]')
    const distance = Math.floor(target / 10) - Math.floor(selected / 10)
    for (let step = 0; step < Math.abs(distance); step++) {
      await calendar.getByRole('button', { name: distance > 0 ? '后十年' : '前十年' }).click()
    }
    await calendar.getByRole('button', { name: String(target), exact: true }).click()
  }
  const month = Number(date.slice(5, 7))
  const quarter = nav.getByRole('button', { name: `第${'一二三四'[Math.floor((month - 1) / 3)]}季度` })
  if (await quarter.getAttribute('aria-expanded') === 'false') await quarter.press('Enter')
  return nav.getByRole('button', { name: `${year} ${month} 月` })
}

async function createParents(page: Page, monday: string) {
  const url = '/api/marketing-plans'
  const { requestToken } = await (await page.request.get(`${url}/entries`)).json()
  for (const kind of ['year', 'quarter', 'month']) {
    const result = await page.request.post(url, { headers: { 'X-CSRF-TOKEN': requestToken },
      data: { kind, date: monday, performanceGoal: 20, opportunityAmount: 100, projects: [], breakthroughs: [] } })
    expect(result.status()).toBe(201)
  }
}

test('hierarchy', { tag: '@年季月分别填写双金额和工作安排，上级占比只读，不建商机' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto(`${plansUrl}&create=quarter&date=2022-04-01`)
  const dialog = page.getByRole('dialog', { name: '新建计划' })
  await expect(dialog).toContainText('请先为 2022 年 创建年计划')
  await expect(dialog.getByLabel('商机金额（万元）')).toHaveCount(0)
  await dialog.getByRole('button', { name: '切换到年计划' }).click()
  await expect(dialog).toContainText('期后补建')
  const yearPicker = dialog.getByLabel('选择计划年')
  await expect(yearPicker).toHaveText('2022年')
  await yearPicker.click()
  const calendar = page.locator('[data-dates-dropdown]')
  await calendar.getByRole('button', { name: '2021', exact: true }).press('Enter')
  await expect(yearPicker).toHaveText('2021年')
  await yearPicker.click()
  await calendar.getByRole('button', { name: '2022', exact: true }).click()
  await expect(dialog.getByRole('textbox', { name: /占.*目标/ })).toHaveCount(0)
  await dialog.getByLabel('业绩金额（万元）').fill('600')
  await dialog.getByText('周计划', { exact: true }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(dialog.getByLabel('业绩金额（万元）')).toHaveValue('600')
  await dialog.getByLabel('商机金额（万元）').fill('1000')
  await expect(dialog.getByRole('button', { name: '新增商机' })).toHaveCount(0)
  await dialog.getByRole('button', { name: '创建', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const scope = page.getByRole('region', { name: '所选计划' })
  for (const [parent, start, kind, label, rate, amount] of [
    ['year', '2022-01-01', '季度计划', '占年目标', '25', '250.00'],
    ['quarter', '2022-04-01', '月计划', '占季度目标', '40', '100.00'],
  ]) {
    await expect(scope.getByRole('link').first()).toHaveAttribute('href', new RegExp(`kind=${parent}&date=${start}`))
    await page.getByRole('button', { name: '新建计划' }).click()
    await expect(dialog.getByRole('radio', { name: kind, exact: true })).toBeChecked()
    await expect(dialog.getByRole('button', { name: /上个月|下个月|上一季度|下一季度|回到/ })).toHaveCount(0)
    if (parent === 'year') {
      const quarter = dialog.getByLabel('选择计划季度')
      await quarter.click()
      await expect(calendar.locator('[data-picker-control]')).toHaveCount(4)
      await calendar.getByRole('button', { name: '第2季度', exact: true }).click()
      await expect(quarter).toHaveText('2022年第2季度')
    } else {
      await expect(dialog.getByLabel('选择计划月')).toHaveText('2022年4月')
      await dialog.getByLabel('选择计划月').click()
      const months = page.locator('[data-dates-dropdown]')
      await expect(months.getByRole('button', { name: '3月', exact: true })).toBeEnabled()
      await expect(months.getByRole('button', { name: '7月', exact: true })).toBeEnabled()
      await page.keyboard.press('Escape')
      await expect(months).toBeHidden()
    }
    await expect(dialog.getByLabel('商机数量')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '新增商机' })).toHaveCount(0)
    await dialog.getByLabel('商机金额（万元）').fill(amount)
    await expect(dialog).toContainText(`${label}：${rate}%`)
    await dialog.getByRole('tab', { name: '项目推进' }).click()
    await dialog.getByRole('button', { name: '新增项目推进' }).click()
    const project = page.getByRole('dialog', { name: '新增项目推进' })
    await expect(project.getByLabel('当前阶段')).not.toBeEditable()
    await project.getByRole('button', { name: '取消' }).click()
    await expect(dialog.getByRole('button', { name: '新增项目推进' })).toBeFocused()
    await dialog.getByRole('tab', { name: '关键人突破' }).click()
    await expect(dialog.getByRole('button', { name: '新增关键人突破' })).toBeVisible()
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog.getByLabel('业绩金额（万元）')).toBeFocused()
    await dialog.getByLabel('业绩金额（万元）').fill('60.23')
    await expect(dialog.getByLabel('商机金额（万元）')).toHaveValue(amount)
    await dialog.getByRole('button', { name: '创建', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  await expect(scope.getByRole('heading', { level: 2 })).toHaveText('2022 年 4 月')
  await page.getByRole('button', { name: /第二季度/ }).click()
  const row = planRow(page, 'month', '2022-04-01')
  await expect(row.getByRole('cell')).toHaveText([
    /4 月/, /逾期/, /0 万元 \/ 60\.23 万元\s*0%/, /0 万元 \/ 100 万元\s*0%\s*第二季度 250 万元 × 40%/,
  ])
  await row.click()
  await page.getByRole('button', { name: '返回计划', exact: true }).click()
  await expect(page.getByText('期后补建', { exact: true })).toBeVisible()
  await expect(page.getByRole('tablist', { name: '工作类别' }).getByRole('tab')).toHaveCount(3)
  const progress = page.getByRole('group', { name: '月计划完成情况' })
  const sales = progress.getByRole('group', { name: '业绩（已完成 / 目标）' })
  await expect(sales).toContainText('0 万元 / 60.23 万元')
  await expect(sales).toContainText('达成率 0%')
  await expect(progress).not.toContainText('商机数量')
  await page.getByRole('button', { name: '编辑月计划' }).click()
  await expect(page.getByLabel('业绩金额（万元）')).toHaveValue('60.23')
  await page.getByLabel('商机金额（万元）').fill('125')
  await expect(page.getByText('占季度目标：50%')).toBeVisible()
  const update = page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/api/marketing-plans/'))
  await page.getByRole('button', { name: '保存月计划' }).click()
  expect((await update).postDataJSON()).toEqual({ kind: 'month', date: '2022-04-01', version: 1,
    opportunityAmount: 1250000, performanceGoal: 602300, projects: [], breakthroughs: [] })
  await expect(progress.getByRole('group', { name: '商机金额（已完成 / 目标）' })).toContainText('0 万元 / 125 万元')
  await expect(sales).toContainText('0 万元 / 60.23 万元')
  await page.getByRole('link', { name: '返回计划列表' }).click()
  await expect(row).toContainText('第二季度 250 万元 × 50%')
})

test('plan-results', { tag: '@列表与详情独立比较商机和赢单业绩，跨年周商机区分数量达成率、金额达成率和占月目标比例' }, async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2026-12-31T04:00:00Z'))
  const year = { id: 'year', kind: 'year', start: '2026-01-01', end: '2026-12-31', version: 1,
    opportunityCount: 0, opportunityAmount: 2000, performanceGoal: 3000, completedPerformance: 4567.89 }
  const quarter = { ...year, id: 'quarter', kind: 'quarter', start: '2026-10-01', completedPerformance: 0 }
  const month = { ...quarter, id: 'month', kind: 'month', start: '2026-12-01', opportunityAmount: 600, performanceGoal: 200 }
  const week = { ...month, id: 'week', kind: 'week', start: '2026-12-28', end: '2027-01-03',
    opportunityCount: 1, opportunityAmount: 10000, performanceGoal: 90.5, completedPerformance: 45.25 }
  await page.route('**/api/marketing-plans/entries', (route) => route.fulfill({ json: { requestToken: '', items: [
    { ...year, completedAmount: 1000 }, { ...quarter, completedAmount: 0 }, { ...month, completedAmount: 0 }, { ...week, completedAmount: 150 },
  ] } }))
  await page.route('**/api/marketing-plans?**', (route) => {
    const weekly = new URL(route.request().url()).searchParams.get('kind') === 'week'
    return route.fulfill({ json: { requestToken: '', parentAmount: weekly ? month.opportunityAmount : null, plan: {
      ...(weekly ? week : year), projects: [], breakthroughs: [],
      opportunityItems: weekly ? [{ customerId: 'c', customerName: '示例客户', name: '计划扩容', amount: 10000, description: '需求调研' }] : [],
      opportunities: weekly ? [
        { id: 'b', name: '跨年项目甲', date: '2027-01-01', amount: 100 },
        { id: 'c', name: '跨年项目乙', date: '2027-01-02', amount: 50 },
      ] : [{ id: 'a', name: '年度新增项目', date: '2026-02-01', amount: 1000 }],
    } } })
  })
  await page.goto(plansUrl)
  await page.getByRole('button', { name: /年度计划/ }).click()
  const scope = page.getByRole('region', { name: '所选计划' })
  await expect(scope.getByRole('group', { name: '商机金额' })).toContainText(/50%.*0\.1 万元.*0\.2 万元/)
  await expect(scope.getByRole('group', { name: '业绩' })).toContainText(/152\.26%.*0\.456789 万元.*0\.3 万元/)
  await scope.getByRole('link', { name: '查看年计划' }).click()
  const amount = page.getByRole('group', { name: '商机金额（已完成 / 目标）' })
  const sales = page.getByRole('group', { name: '业绩（已完成 / 目标）' })
  await expect(amount).toContainText('0.1 万元 / 0.2 万元')
  await expect(amount).toContainText('达成率 50%')
  await expect(sales).toContainText('0.456789 万元 / 0.3 万元')
  await expect(sales).toContainText('达成率 152.26%')
  await expect(sales.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  await page.getByRole('link', { name: '返回计划列表' }).click()
  await expect(scope.getByRole('link', { name: '查看年计划' })).toBeFocused()
  await (await revealMonth(page, week.start)).click()
  const weekRow = planRow(page, week.kind, week.start)
  await expect(weekRow.getByRole('cell')).toHaveText([
    /2026-12-28 – 2027-01-03/, '执行中', /0\.004525 万元 \/ 0\.00905 万元\s*50%/, /0\.015 万元 \/ 1 万元\s*1\.5%\s*占月目标 25%/,
  ])
  await weekRow.getByRole('link').click()
  const count = page.getByRole('group', { name: '商机数量（实际 / 计划）' })
  await expect(count).toContainText('2 / 1')
  await expect(count).toContainText('达成率 200%')
  await expect(amount).toContainText('0.015 万元 / 1 万元')
  await expect(amount).toContainText('占 2026 年 12 月商机目标：25%')
  await expect(amount).toContainText('达成率 1.5%')
  await expect(amount.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1.5')
  await expect(sales).toContainText('0.004525 万元 / 0.00905 万元')
  await expect(sales).toContainText('达成率 50%')
  await expect(page.getByText('计划扩容')).toBeVisible()
  await expect(page.getByRole('table', { name: '实际商机' }).getByRole('link')).toHaveText(['跨年项目甲', '跨年项目乙'])
  await page.getByRole('button', { name: '编辑周计划' }).click()
  await expect(page.getByLabel('业绩目标（万元）')).toHaveValue('0.00905')
  await expect(page.getByLabel('商机金额目标合计')).toHaveValue('1 万元')
  await expect(page.getByLabel('实际商机金额')).toHaveValue('0.015 万元')
  await expect(page.getByLabel('占月目标')).toHaveValue('25%')
})

test('category-drafts', { tag: '@周计划按类别保留草稿，商机只读统计，跨月关键人跟进覆盖全部联系人后完成' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  const { requestToken } = await (await page.request.get('/api/marketing-plans/entries')).json()
  const headers = { 'X-CSRF-TOKEN': requestToken }
  const name = `周计划客户${Date.now()}`
  const customer = await page.request.post('/api/customers', { headers, data: { fullName: name, registrationStatus: 'normal' } })
  expect(customer.status()).toBe(201)
  const { id: customerId } = await customer.json()
  const customerUrl = `/api/customers/${customerId}`
  const contactIds: string[] = []
  for (const contactName of ['王工', '赵工']) {
    const contact = await page.request.post(`${customerUrl}/contacts`, { headers, data: { name: contactName, phones: ['0731-12345678'] } })
    expect(contact.status()).toBe(201)
    contactIds.push((await contact.json()).id)
  }
  const date = '2019-03-01'
  const categories = page.getByRole('tablist', { name: '工作类别' })
  const tab = (name: string) => categories.getByRole('tab', { name, exact: true })
  const start = '2019-02-25'
  await createParents(page, start)
  await test.step('weekly-draft', async () => {
    const kind = '周计划'
    await page.goto(`${plansUrl}&kind=week&date=${date}`)
    await expect(page.getByRole('tab', { name: '计划管理' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('link', { name: '新建计划' }).click()
    const create = page.getByRole('dialog', { name: '新建计划' })
    await expect(create.getByLabel('选择计划周')).toBeVisible()
    await create.getByRole('button', { name: '创建', exact: true }).click()
    await expect(create).toHaveCount(0)
    await expect(page).toHaveURL(plansUrl)
    const row = planRow(page, 'week', start)
    await expect(row).toContainText('未填报')
    await expect(page.getByLabel('商机数量')).toHaveCount(0)
    await page.reload()
    await (await revealMonth(page, start)).click()
    await row.click()
    await page.getByRole('button', { name: '返回计划', exact: true }).click()
    const form = page.getByRole('form', { name: `填写${kind}` })
    for (const field of ['实际商机数量', '实际商机金额', '商机金额目标合计', '占月目标']) await expect(form.getByLabel(field)).not.toBeEditable()
    await expect(form.getByLabel('实际商机数量')).toHaveValue('0')
    await expect(form.getByLabel('商机金额目标合计')).toHaveValue('0 万元')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(categories).toHaveAttribute('aria-orientation', 'vertical')
    await expect(categories.getByRole('tab')).toHaveCount(3)
    await expect(form.getByRole('tabpanel')).toHaveCount(1)
    await page.screenshot({ path: testInfo.outputPath('empty.png'), animations: 'disabled' })
    await tab('商机工作').press('ArrowDown')
    await expect(tab('项目推进')).toBeFocused()
    await expect(form.getByRole('button', { name: '新增项目推进' })).toBeVisible()
    await expect(form.getByLabel('商机数量')).toHaveCount(0)
    await form.getByRole('button', { name: `保存${kind}` }).click()
    await expect(tab('商机工作')).toHaveAttribute('aria-selected', 'true')
    await expect(form.getByLabel('业绩目标（万元）')).toBeFocused()
    await form.getByLabel('业绩目标（万元）').fill('16.50')
    await expect(form.getByLabel('占月目标')).toHaveValue('0%')
    await form.getByRole('link', { name: '返回计划列表' }).click()
    await page.getByRole('button', { name: '继续编辑' }).click()
    await expect(form.getByLabel('业绩目标（万元）')).toHaveValue('16.50')
    await expect(page).toHaveURL(`${plansUrl}&kind=week&date=${start}`)
    for (const key of ['商机', '关键人突破']) {
      if (key === '关键人突破') await tab(key).click()
      const add = form.getByRole('button', { name: `新增${key}` })
      await add.click()
      const dialog = page.getByRole('dialog', { name: `新增${key}` })
      await dialog.getByRole('combobox', { name: /^客户/ }).fill(name)
      await page.getByRole('option', { name }).click()
      if (key === '商机') {
        await dialog.getByLabel('商机名称').fill('机房扩容')
        const amount = dialog.getByLabel('商机金额（万元）')
        await expect(amount).toHaveValue('')
        for (const invalid of ['', '-1', '1.5']) {
          await amount.fill(invalid)
          await dialog.getByRole('button', { name: '确定' }).click()
          await expect(amount).toBeFocused()
          await expect(amount).toHaveAttribute('aria-invalid', 'true')
        }
        await amount.fill('12')
      } else {
        const people = dialog.getByRole('combobox', { name: /^联系人/ })
        await expect(people).toBeEnabled()
        for (const person of ['王工', '赵工']) {
          await people.fill(person)
          await page.getByRole('option', { name: person }).click()
        }
        await dialog.getByLabel('描述').click()
      }
      await dialog.getByRole('button', { name: '确定' }).click()
      await expect(dialog.getByLabel('描述')).toBeFocused()
      await dialog.getByLabel('描述').fill(`${key}安排`)
      await dialog.getByRole('button', { name: '确定' }).click()
      await expect(add).toBeFocused()
      await expect(form.getByText(`${key}安排`)).toBeVisible()
    }
    await tab('商机工作').click()
    await expect(form.getByLabel('实际商机数量')).toHaveValue('0')
    await expect(form.getByLabel('商机金额目标合计')).toHaveValue('12 万元')
    await expect(tab('商机工作')).toContainText('1')
    await expect(form.getByLabel('业绩目标（万元）')).toHaveValue('16.50')
    const update = page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/api/marketing-plans/'))
    await form.getByRole('button', { name: `保存${kind}` }).click()
    expect((await update).postDataJSON()).toEqual({ kind: 'week', date: start, version: 0, performanceGoal: 165000,
      opportunityItems: [{ customerId, name: '机房扩容', amount: 120000, description: '商机安排' }], projects: [],
      breakthroughs: [{ customerId, contactIds, description: '关键人突破安排' }] })
    await expect(form).toHaveCount(0)
    const progress = page.getByRole('group', { name: `${kind}完成情况` })
    await expect(progress.getByRole('tabpanel')).toHaveCount(1)
    await expect(progress.getByText('机房扩容')).toBeVisible()
    await expect(progress.getByRole('group', { name: '商机金额（已完成 / 目标）' })).toContainText('0 万元 / 12 万元')
    await expect(tab('商机工作')).toContainText('0 / 1')
    await tab('关键人突破').click()
    await expect(progress.getByText('王工、赵工')).toBeVisible()
    await expect(tab('关键人突破')).toContainText('0 / 1')
  })
  await page.getByRole('button', { name: '编辑周计划' }).click()
  const editor = page.getByRole('form', { name: '编辑周计划' })
  await expect(tab('关键人突破')).toHaveAttribute('aria-selected', 'true')
  await editor.getByRole('button', { name }).click()
  const revise = page.getByRole('dialog', { name: '编辑关键人突破' })
  await revise.getByLabel('描述').fill('改约下周')
  await revise.getByRole('button', { name: '确定' }).click()
  await expect(editor.getByText('改约下周')).toBeVisible()
  await editor.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(page.getByText('关键人突破安排')).toBeVisible()
  for (const [i, day] of ['2019-02-28', '2019-03-01'].entries()) {
    const follow = await page.request.post(`${customerUrl}/follow-ups`, {
      headers, data: { date: day, followUpType: 'keyContactBreakthrough', breakthroughAchieved: i === 1, contactIds: [contactIds[i]], content: '确认需求' },
    })
    expect(follow.status()).toBe(201)
    await page.reload()
    await tab('关键人突破').click()
    await expect(tab('关键人突破')).toContainText(`${i} / 1`)
  }
  await expect(page.getByText('已完成 · 2019-03-01')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('progress.png'), animations: 'disabled', fullPage: true })
  await page.goto(`/marketing?date=${date}`)
  await page.getByRole('button', { name: '查看关键人突破明细', exact: true }).click()
  const details = page.getByRole('dialog', { name: '关键人突破明细' })
  await expect(details.getByText(name, { exact: true })).toBeVisible()
  await expect(details.getByText('2019-03-01')).toBeVisible()
  await expect(details).not.toContainText('王工')
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('detail-scroll', { tag: '@计划详情左侧类别保持可见，右侧项目长表可滚动并在编辑时保留当前类别' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const projects = Array.from({ length: 24 }, (_, i) => ({
    id: String(i + 1), name: `项目 ${i + 1} · ${i === 2 ? '长名称'.repeat(30) : '园区信息化改造'}`,
    followUpDate: i < 3 ? '2030-03-02' : null, currentStage: 1, targetStage: 4, stagePath: [1, 4], description: '确认采购',
  }))
  await page.route('**/api/marketing-plans?**', (route) => route.fulfill({ json: { requestToken: '', parentAmount: 0, plan: {
    kind: 'week', start: '2030-02-25', end: '2030-03-03', id: 'example', version: 1,
    opportunityCount: 0, opportunityAmount: 0, performanceGoal: 9999999999.99, completedPerformance: 12345.67,
    opportunities: [], projects, opportunityItems: [], breakthroughs: [],
  } } }))
  await page.route('**/api/marketing-plans/options?**', (route) => route.fulfill({ json: {
    items: [{ id: '25', name: '新增推进项目', code: 'XM025', currentStage: 1, stagePath: [1, 4] }], total: 1,
  } }))
  for (const dark of [false, true]) {
    await page.evaluate((night) => {
      localStorage.setItem('mantine-color-scheme-value', night ? 'dark' : 'light')
      localStorage.setItem('custom-theme', night ? '#6655CC' : 'brand')
    }, dark)
    await page.setViewportSize(dark ? { width: 1366, height: 560 } : { width: 1440, height: 900 })
    await page.goto(`${plansUrl}&kind=week&date=2030-03-01`)
    await expect(page.getByRole('group', { name: '业绩（已完成 / 目标）' })).toContainText('1.234567 万元 / 999999.999999 万元')
    await expect(page.getByRole('group', { name: '商机金额（已完成 / 目标）' })).toContainText('占 2030 年 2 月商机目标：—')
    const rail = page.getByRole('tablist', { name: '工作类别' })
    const projectsTab = rail.getByRole('tab', { name: '项目推进' })
    await projectsTab.click()
    await expect(projectsTab).toContainText('3 / 24')
    const panel = page.getByRole('tabpanel', { name: '项目推进' })
    await expect(panel.getByRole('columnheader')).toHaveText(['项目名称', '当前阶段', '目标阶段', '描述', '跟进状态'])
    await expect(panel).not.toContainText(/金额|¥/)
    const left = (await rail.boundingBox())!
    const right = (await panel.boundingBox())!
    expect(left.x + left.width).toBeLessThan(right.x)
    expect(right.width).toBeGreaterThan(left.width * 2)
    await page.screenshot({ path: testInfo.outputPath(dark ? 'projects-dark.png' : 'projects.png'), animations: 'disabled' })
    const last = panel.getByRole('link', { name: /^项目 24/ })
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport()
    await expect(rail).toBeInViewport({ ratio: 1 })
    await page.getByRole('button', { name: '编辑周计划' }).click()
    await expect(panel.getByText('计划明细（24）')).toBeVisible()
    await expect(panel).not.toContainText(/金额|¥/)
    await panel.getByRole('button', { name: '新增项目推进' }).click()
    const picker = page.getByRole('dialog', { name: '新增项目推进' })
    await picker.getByRole('combobox', { name: /^项目/ }).click()
    await page.getByRole('option', { name: /新增推进项目/ }).click()
    await expect(picker.getByLabel('当前阶段')).toHaveValue('需求识别')
    await expect(picker.getByLabel('当前阶段')).not.toBeEditable()
    await picker.getByLabel('目标阶段').click()
    await expect(page.getByRole('option')).toHaveText(['引导采购', '项目完结'])
    await page.getByRole('option', { name: '引导采购' }).click()
    await picker.getByLabel('描述').fill('准备报价')
    await picker.getByRole('button', { name: '确定' }).click()
    await expect(panel.getByText('计划明细（25）')).toBeVisible()
    await page.getByRole('button', { name: '取消' }).click()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
})

test('board-creation', { tag: '@看板新建后留在列表，待填写不计为零目标，清空或离开保留条目' }, async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2025-07-14T04:00:00Z'))
  const url = '/marketing?date=2025-07-14'
  await createParents(page, '2025-07-14')
  await page.goto(url)
  await expect(page.getByLabel('选择计划周')).toContainText('2025-07-14')
  await expect(page.getByRole('radiogroup', { name: '看板周期' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '新建月计划' })).toHaveCount(0)
  await page.getByRole('link', { name: '新建周计划' }).click()
  await expect(page).toHaveURL(/tab=weekly-monthly&create=week&date=/)
  const create = page.getByRole('dialog', { name: '新建计划' })
  await create.getByRole('button', { name: '创建', exact: true }).click()
  await expect(create).toHaveCount(0)
  await expect(page).toHaveURL(plansUrl)
  const current = planRow(page, 'week', '2025-07-14')
  await expect(current.getByRole('cell')).toHaveText([/07\.14/, '待填写', '—', '—'])
  await page.goto(url)
  await expect(page.getByRole('button', { name: '查看任务执行率明细', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: '填写周计划' }).click()
  const form = page.getByRole('form', { name: '填写周计划' })
  await form.getByRole('tab', { name: '项目推进' }).click()
  const choose = form.getByRole('button', { name: '新增项目推进' })
  await choose.click()
  await page.getByRole('dialog', { name: '新增项目推进' }).getByRole('button', { name: '取消' }).click()
  await expect(choose).toBeFocused()
  await expect(form.getByRole('button', { name: '刷新周计划' })).toBeEnabled()
  await form.getByRole('tab', { name: '商机工作' }).click()
  const goal = form.getByLabel('业绩目标（万元）')
  await goal.fill('12')
  await form.getByRole('button', { name: '清空' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(goal).toHaveValue('')
  await goal.fill('15')
  await form.getByRole('link', { name: '返回计划列表' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(current).toContainText('待填写')
  await current.click()
  await expect(goal).toHaveValue('')
  await goal.fill('0')
  await form.getByRole('button', { name: '保存周计划' }).click()
  await expect(page.getByRole('button', { name: '编辑周计划' })).toBeVisible()
  const sales = page.getByRole('group', { name: '业绩（已完成 / 目标）' })
  await expect(sales).toContainText('0 万元 / 0 万元')
  await expect(sales).toContainText('达成率 —')
  await expect(sales.getByRole('progressbar')).toHaveCount(0)
  await page.getByRole('link', { name: '返回计划列表' }).click()
  await expect(current).not.toContainText('待填写')
  await expect(current.getByRole('cell')).toHaveText([/07\.14/, /执行中/, /0 万元 \/ 0 万元\s*—/, /0 万元 \/ 0 万元\s*—\s*占月目标 0%/])
  await page.goto(url)
  await expect(page.getByRole('heading', { name: '本周工作' })).toBeVisible()
  await expect(page.getByRole('group', { name: '任务执行率' })).toContainText('—')
  await expect(page.getByRole('link', { name: '查看周计划' })).toBeVisible()
})

test('period-list', { tag: '@单列目录按季度开合、统一新建入口选择计划类型，清除筛选和详情返回保留位置' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const monday = getCalendarWeek(getBusinessToday()).start
  await createParents(page, monday)
  await page.goto(plansUrl)
  const calendar = page.getByRole('navigation', { name: '计划日历' })
  const month = await revealMonth(page, monday)
  const add = page.getByRole('button', { name: '新建计划', exact: true })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('市场计划')
  await expect(page.getByRole('button', { name: '回到本期' })).toHaveCount(0)
  await expectCenteredRow(page.getByRole('radiogroup', { name: '计划状态' }), page.getByRole('button', { name: '刷新计划列表' }), add)
  await month.click()
  await expect(page.getByText('还没有周计划')).toBeVisible()
  await expect(page.getByRole('button', { name: /^新建.*计划$/ })).toHaveCount(1)
  const create = page.getByRole('dialog', { name: '新建计划' })
  await add.click()
  await expect(create.getByLabel('选择计划周')).toContainText(monday)
  const kinds = create.getByRole('radiogroup', { name: '计划类型' })
  await expect(kinds.getByRole('radio')).toHaveCount(4)
  for (const label of ['年', '季度', '月', '周']) {
    await kinds.getByText(`${label}计划`, { exact: true }).click()
    await expect(create.getByLabel(`选择计划${label}`)).toBeVisible()
  }
  await create.getByRole('button', { name: '取消' }).click()
  await expect(add).toBeFocused()
  await add.click()
  await expect(create.getByLabel('商机数量')).toHaveCount(0)
  const created = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/api/marketing-plans/entries'))
  await create.getByRole('button', { name: '创建', exact: true }).click()
  await expect(create).toHaveCount(0)
  const body = (await created).postDataJSON()
  expect(body).toEqual({ kind: 'week', date: monday })
  const row = planRow(page, 'week', monday)
  await expect(row.getByRole('link')).toBeFocused()
  await expect(row).toContainText('待填写')
  await page.screenshot({ path: testInfo.outputPath('list.png'), animations: 'disabled' })
  await expect(page.getByRole('columnheader')).toHaveText(['计划周期', '状态', '业绩 完成 / 目标 · 达成率', '商机金额 完成 / 目标 · 达成率'])
  await calendar.getByRole('button', { name: /年度计划/ }).press('Enter')
  await expect(row).toHaveCount(0)
  await expect(page.getByRole('table', { name: '季度计划列表' })).toBeVisible()
  await expect(month).toHaveCount(0)
  await revealMonth(page, monday)
  await expect(month).toBeVisible()
  const quarter = calendar.locator('button[aria-expanded="true"]')
  await quarter.press('Space')
  await expect(month).toHaveCount(0)
  await revealMonth(page, monday)
  await month.press('Space')
  await expect(row).toBeVisible()
  await page.getByText('已完结 0', { exact: true }).click()
  await expect(page.getByText('没有符合该状态的计划')).toBeVisible()
  await page.getByRole('button', { name: '查看全部计划' }).click()
  await expect(month).toHaveAttribute('aria-pressed', 'true')
  await row.getByRole('link').press('Enter')
  await expect(page.getByRole('form', { name: '填写周计划' })).toBeVisible()
  await page.getByRole('link', { name: '返回计划列表' }).click()
  await expect(row).toBeVisible()
  await expect(month).toHaveAttribute('aria-pressed', 'true')
  await expect(row.getByRole('link')).toBeFocused()
  await page.goto(`${plansUrl}&create=week&date=${monday}`)
  await create.getByRole('button', { name: '定位已有计划' }).click()
  await expect(row.getByRole('link')).toBeFocused()
})

test('period-dialog', { tag: '@计划弹窗仅允许本期及历史，矮窗口内逐层关闭不创建条目' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2024-05-15T04:00:00Z'))
  await page.setViewportSize({ width: 1366, height: 560 })
  await page.goto(`${plansUrl}&create=week&date=2024-05-20`)
  await expect(page.getByText('不能创建未来周期的计划')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const creates: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/marketing-plans(\/entries)?$/.test(request.url())) creates.push(request.url())
  })
  for (const [kind, label, future] of [
    ['week', '周', '2024-05-20'], ['month', '月', '6月'], ['quarter', '季度', '第3季度'], ['year', '年', '2025'],
  ]) {
    const dialog = page.getByRole('dialog', { name: '新建计划' })
    await page.goto(`${plansUrl}&create=${kind}`)
    const picker = dialog.getByLabel(`选择计划${label}`)
    await expect(picker).toBeFocused()
    await expect(dialog).toBeInViewport({ ratio: 1 })
    if (kind === 'week' || kind === 'month') await page.screenshot({ path: testInfo.outputPath(`${kind}-dialog.png`), animations: 'disabled' })
    await picker.click()
    const popup = page.locator('[data-dates-dropdown]')
    await expect(popup).toBeVisible()
    await expect(popup.getByRole('button', { name: future, exact: true })).toBeDisabled()
    await expect(popup.locator('tbody button').last()).toBeInViewport({ ratio: 1 })
    if (kind === 'month') {
      const selected = await picker.innerText()
      const year = Number(selected.slice(0, 4))
      await expect(popup.locator('[data-picker-control]')).toHaveCount(12)
      await expect(popup.locator('[aria-current="date"][aria-pressed="true"]')).toHaveCount(1)
      await page.screenshot({ path: testInfo.outputPath('month-calendar.png'), animations: 'disabled' })
      await popup.getByRole('button', { name: '上一年' }).click()
      await expect(picker).toHaveText(selected)
      await popup.getByRole('button', { name: '2月', exact: true }).click()
      await expect(popup).toBeHidden()
      await expect(picker).toHaveText(`${year - 1}年2月`)
      await expect(dialog.getByRole('button', { name: '回到本月' })).toHaveCount(0)
      await picker.click()
      await expect(popup).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(popup).toBeHidden()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(plansUrl)
  }
  expect(creates).toHaveLength(0)
})
