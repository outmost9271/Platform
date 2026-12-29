import { expect, test, type Page } from '@playwright/test'
import { getBusinessToday } from '../../src/shared/utils/businessDate'
import { getCalendarWeek } from '../../src/shared/utils/calendarWeek'
import { expectCenteredRow, loginAdmin } from './helpers'

const plansUrl = '/marketing?tab=weekly-monthly'
const api = '/api/marketing-plans'
const dialog = (page: Page) => page.getByRole('dialog', { name: '新建计划' })
const back = (page: Page) => page.getByRole('link', { name: '返回计划列表' })
const editor = (page: Page) => page.getByRole('form', { name: '计划制定' })
const review = (page: Page) => page.getByRole('form', { name: '计划完成' })
const save = (page: Page) => page.getByRole('button', { name: '保存', exact: true })
const selected = (page: Page) => page.getByRole('region', { name: '所选计划' })
const tab = (page: Page, name: string) => page.getByRole('tablist', { name: '工作类别' }).getByRole('tab', { name, exact: true })

function planRow(page: Page, kind: string, start: string) {
  return page.getByRole('table', { name: /计划列表$/ }).getByRole('row')
    .filter({ has: page.locator(`a[href*="kind=${kind}&date=${start}"]`) })
}

async function revealMonth(page: Page, date: string) {
  const nav = page.getByRole('navigation', { name: '计划日历' })
  const picker = nav.getByRole('button', { name: '计划年度' })
  const year = Number((await picker.innerText()).slice(0, 4))
  const target = Number(date.slice(0, 4))
  if (year !== target) {
    await picker.click()
    const calendar = page.locator('[data-dates-dropdown]')
    const distance = Math.floor(target / 10) - Math.floor(year / 10)
    for (let step = 0; step < Math.abs(distance); step++) {
      await calendar.getByRole('button', { name: distance > 0 ? '后十年' : '前十年' }).click()
    }
    await calendar.getByRole('button', { name: String(target), exact: true }).click()
  }
  const month = Number(date.slice(5, 7))
  const quarter = nav.getByRole('button', { name: `第${'一二三四'[Math.floor((month - 1) / 3)]}季度` })
  if (await quarter.getAttribute('aria-expanded') === 'false') await quarter.press('Enter')
  return nav.getByRole('button', { name: `${target} 年 ${month} 月` })
}

async function createParents(page: Page, date: string) {
  const { requestToken } = await (await page.request.get(`${api}/entries`)).json()
  for (const kind of ['year', 'quarter', 'month']) {
    const result = await page.request.post(`${api}/entries`, { headers: { 'X-CSRF-TOKEN': requestToken }, data: { kind, date } })
    expect(result.status()).toBe(201)
  }
}

async function create(page: Page, kind: string, date: string) {
  const modal = dialog(page)
  await expect(modal.getByRole('textbox')).toHaveCount(0)
  await expect(modal.getByRole('button')).toHaveCount(3) // Period picker, cancel, create.
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`${api}/entries`))
  await modal.getByRole('button', { name: '创建', exact: true }).click()
  expect((await request).postDataJSON()).toEqual({ kind, date })
  await expect(editor(page)).toBeVisible()
  await expect(page).toHaveURL(`${plansUrl}&kind=${kind}&date=${date}`)
  await expect(editor(page).getByLabel('预估毛利（元）')).toHaveValue('')
  await expect(back(page)).toHaveCount(1)
  await expect(page.getByRole('button', { name: /暂存|提交|完结|清空|取消|切换到/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '计划完成' })).toHaveCount(0)
}

async function saveEditor(page: Page) {
  const response = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`${api}/`))
  await save(page).click()
  const result = await response
  expect(result.status()).toBe(200)
  await expect(editor(page)).toBeVisible()
  await expect(save(page)).toBeEnabled()
  return result.request().postDataJSON()
}

test('hierarchy', { tag: '@年季月只创建周期、进入制定后填报目标，缺上级与重复创建禁用，历史可改' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto(`${plansUrl}&create=quarter&date=2022-04-01`)
  const modal = dialog(page)
  await expect(modal).toContainText('请先创建 2022 年 的年计划')
  await expect(modal.getByRole('button', { name: '创建', exact: true })).toBeDisabled()
  await modal.getByText('年计划', { exact: true }).click()
  const picker = modal.getByLabel('选择计划年')
  await expect(picker).toHaveText('2022 年')
  const calendar = page.locator('[data-dates-dropdown]')
  await picker.click()
  await calendar.getByRole('button', { name: '2021', exact: true }).press('Enter')
  await expect(picker).toHaveText('2021 年')
  await picker.click()
  await calendar.getByRole('button', { name: '2022', exact: true }).click()
  for (const [kind, date, amount, share] of [
    ['year', '2022-01-01', '1000', ''], ['quarter', '2022-04-01', '250', '占年目标：25%'],
    ['month', '2022-04-01', '100', '占季度目标：40%'],
  ]) {
    if (kind !== 'year') await page.getByRole('button', { name: '新建计划' }).click()
    if (kind === 'quarter') {
      await modal.getByLabel('选择计划季度').click()
      await calendar.getByRole('button', { name: 'Q2', exact: true }).click()
    }
    if (kind === 'month') {
      await modal.getByLabel('选择计划月').click()
      await expect(calendar.getByRole('button', { name: '3 月', exact: true })).toBeEnabled()
      await page.keyboard.press('Escape')
    }
    await create(page, kind, date)
    const form = editor(page)
    await expect(form.getByLabel('业绩金额（万元）')).toHaveValue('')
    await expect(form.getByLabel('商机金额（万元）')).toHaveValue('')
    await expect(form.getByRole('button', { name: '新增商机' })).toHaveCount(0)
    await form.getByLabel('商机金额（万元）').fill(amount)
    if (share) await expect(form).toContainText(share)
    await tab(page, '项目推进').click()
    await form.getByRole('button', { name: '新增项目推进' }).click()
    const project = page.getByRole('dialog', { name: '新增项目推进' })
    await expect(project.getByLabel('当前阶段')).not.toBeEditable()
    await project.getByRole('button', { name: '取消' }).click()
    await expect(form.getByRole('button', { name: '新增项目推进' })).toBeFocused()
    await save(page).click()
    await expect(form.getByLabel('业绩金额（万元）')).toBeFocused()
    await form.getByLabel('业绩金额（万元）').fill('60.23')
    const profit = form.getByLabel('预估毛利（元）')
    await expect(profit).toHaveAttribute('aria-invalid', 'true')
    await profit.fill('12345')
    expect(await saveEditor(page)).toEqual({ kind, date, version: 0, opportunityAmount: Number(amount) * 10000,
      performanceGoal: 602300, grossProfitGoal: 12345, projects: [], breakthroughs: [] })
    await back(page).click()
    await expect(selected(page).getByRole('link', { name: '计划制定', exact: true })).toBeFocused()
  }
  await page.getByRole('button', { name: /第二季度/ }).click()
  const row = planRow(page, 'month', '2022-04-01')
  await expect(row).toContainText('第二季度 250 万元 × 40%')
  await row.getByRole('link', { name: '计划制定' }).click()
  await expect(editor(page).getByLabel('业绩金额（万元）')).toHaveValue('60.23')
  await expect(editor(page).getByLabel('预估毛利（元）')).toHaveValue('12345')
  await editor(page).getByLabel('预估毛利（元）').fill('9999999999')
  await editor(page).getByLabel('商机金额（万元）').fill('125')
  await expect(editor(page)).toContainText('占季度目标：50%')
  expect(await saveEditor(page)).toMatchObject({ version: 1, grossProfitGoal: 9999999999, opportunityAmount: 1250000 })
  await back(page).click()
  await expect(row).toContainText('9,999,999,999 元')
  await expect(row).toContainText('第二季度 250 万元 × 50%')
  await page.goto(`${plansUrl}&create=year&date=2022-01-01`)
  await expect(modal).toContainText('该周期已有计划')
  await expect(modal.getByRole('button', { name: '创建', exact: true })).toBeDisabled()
  await expect(modal.getByText('定位已有计划')).toHaveCount(0)
})

test('plan-results', { tag: '@列表按周期比较达成率，复盘单选对应项目，不匹配时两个原因字段均必填' }, async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2026-12-31T04:00:00Z'))
  const year = { id: 'year', kind: 'year', start: '2026-01-01', end: '2026-12-31', version: 1,
    opportunityCount: 0, opportunityAmount: 2000, performanceGoal: 3000, completedPerformance: 4567.89, completedAmount: 1000,
    grossProfitGoal: 1000, completedGrossProfit: 1234.56 }
  const quarter = { ...year, id: 'quarter', kind: 'quarter', start: '2026-10-01', completedPerformance: 0, completedAmount: 0,
    completedGrossProfit: 0 }
  const month = { ...quarter, id: 'month', kind: 'month', start: '2026-12-01', opportunityAmount: 600, performanceGoal: 200 }
  const deals = ['甲', '乙'].map((key, i) => ({ id: key, name: `跨年项目${key}`, date: '2027-01-01', amount: i ? 50 : 100,
    customerId: 'c', customerName: '示例客户' }))
  const plan = { ...month, id: 'week', kind: 'week', start: '2026-12-28', end: '2027-01-03',
    opportunityCount: 1, opportunityAmount: 10000, performanceGoal: 90.5, completedPerformance: 45.25, completedAmount: 150,
    grossProfitGoal: 10000, completedGrossProfit: -1234.56, opportunities: deals, projects: [], breakthroughs: [],
    opportunityItems: [{ customerId: 'c', customerName: '示例客户', name: '计划扩容', amount: 10000, description: '需求调研' }] }
  await page.route(`**${api}/entries`, (route) => route.fulfill({ json: { requestToken: '', items: [year, quarter, month, plan] } }))
  await page.route(`**${api}?**`, (route) => route.fulfill({ json: { requestToken: '', parentAmount: 600, plan } }))
  const posts: unknown[] = []
  await page.route(`**${api}/week/review`, (route) => {
    const evidence = { plan, deals }
    if (route.request().method() === 'GET') return route.fulfill({ json: { requestToken: '', review: { evidence, evidenceKey: '0', input: null } } })
    const input = route.request().postDataJSON()
    posts.push(input)
    return route.fulfill({ json: { evidence, evidenceKey: String(posts.length), input } })
  })
  await page.goto(plansUrl)
  await page.getByRole('button', { name: /年度计划/ }).click()
  await expect(selected(page).getByRole('group', { name: '商机金额' })).toContainText(/50%.*0\.1 万元.*0\.2 万元/)
  await expect(selected(page).getByRole('group', { name: '业绩' })).toContainText(/152\.26%.*0\.456789 万元.*0\.3 万元/)
  const profit = selected(page).getByRole('group', { name: '毛利' })
  await expect(profit).toContainText(/123\.46%.*1,234\.56 元.*1,000 元/)
  await expect(profit.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  await (await revealMonth(page, plan.start)).click()
  await expect(profit).toContainText(/0%.*0 元.*1,000 元/)
  const row = planRow(page, plan.kind, plan.start)
  await expect(row.getByRole('cell')).toHaveText([
    /2026-12-28 – 2027-01-03/, '执行中', /0\.004525 万元 \/ 0\.00905 万元\s*50%/,
    /-1,234\.56 元 \/ 10,000 元\s*-12\.35%/, /0\.015 万元 \/ 1 万元\s*1\.5%\s*占月目标 25%/,
  ])
  await row.getByRole('link', { name: '计划制定' }).click()
  await expect(page.getByLabel('业绩目标（万元）')).toHaveValue('0.00905')
  await expect(page.getByLabel('预估毛利（元）')).toHaveValue('10000')
  await expect(page.getByLabel('商机金额目标合计')).toHaveValue('1 万元')
  await expect(page.getByLabel('实际商机金额')).toHaveValue('0.015 万元')
  await expect(page.getByLabel('占月目标')).toHaveValue('25%')
  await back(page).click()
  await row.getByRole('link', { name: '计划完成' }).click()
  const form = review(page)
  await expect(form).toBeVisible()
  await expect(form).not.toContainText(/目标达成|完结总结|本期工作总结|目标未达成原因|下期改进措施|暂存|提交|确认完结|计划制定/)
  await expect(form.getByRole('link')).toHaveCount(1)
  await expect(form.getByRole('radio')).toHaveCount(2)
  await save(page).click()
  await expect(form.getByText('请选择未完成原因')).toBeVisible()
  await expect(form.getByText('请填写原因说明')).toBeVisible()
  await form.getByText('调整计划', { exact: true }).click()
  await form.getByLabel('原因说明').fill('项目时间调整')
  await save(page).click()
  await expect.poll(() => posts.length).toBe(1)
  const match = form.getByRole('combobox', { name: '匹配实际项目' })
  await match.click()
  await page.getByRole('option', { name: /跨年项目甲/ }).click()
  await expect(form.getByText('已完成', { exact: true })).toBeVisible()
  await expect(form.getByLabel('原因说明')).toHaveCount(0)
  await expect(form.getByRole('radio')).toHaveCount(0)
  await save(page).click()
  await expect.poll(() => posts.length).toBe(2)
  expect(posts).toEqual([
    { version: 1, evidenceKey: '0', decisions: [{ kind: 'opportunities', index: 0, projectId: null, action: 'adjust', reason: '项目时间调整' }] },
    { version: 1, evidenceKey: '1', decisions: [{ kind: 'opportunities', index: 0, projectId: '甲', action: '', reason: '' }] },
  ])
  await expect(form).toBeVisible()
  await back(page).click()
  await expect(row.getByRole('link', { name: '计划完成' })).toBeFocused()
})

test('category-drafts', { tag: '@周计划跨类别编辑与离开保护，关键人需期内成功跟进覆盖所有联系人' }, async ({ page }) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  const { requestToken } = await (await page.request.get(`${api}/entries`)).json()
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
  const start = '2019-02-25'
  await createParents(page, start)
  await page.goto(`${plansUrl}&create=week&date=2019-03-01`)
  await create(page, 'week', start)
  const form = editor(page)
  for (const field of ['实际商机数量', '实际商机金额', '商机金额目标合计', '占月目标']) await expect(form.getByLabel(field)).not.toBeEditable()
  await tab(page, '商机工作').press('ArrowDown')
  await expect(tab(page, '项目推进')).toBeFocused()
  await save(page).click()
  await expect(form.getByLabel('业绩目标（万元）')).toBeFocused()
  await form.getByLabel('业绩目标（万元）').fill('16.50')
  const profit = form.getByLabel('预估毛利（元）')
  for (const invalid of ['', '0', '1.0', '10000000000']) {
    await profit.fill(invalid)
    await save(page).click()
    await expect(profit).toBeFocused()
    await expect(profit).toHaveAttribute('aria-invalid', 'true')
  }
  await profit.fill('34567')
  await back(page).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(form.getByLabel('业绩目标（万元）')).toHaveValue('16.50')
  for (const key of ['商机', '关键人突破']) {
    if (key === '关键人突破') await tab(page, key).click()
    const add = form.getByRole('button', { name: `新增${key}` })
    await add.click()
    const item = page.getByRole('dialog', { name: `新增${key}` })
    await item.getByRole('combobox', { name: /^客户/ }).fill(name)
    await page.getByRole('option', { name }).click()
    if (key === '商机') {
      await item.getByLabel('商机名称').fill('机房扩容')
      const amount = item.getByLabel('商机金额（万元）')
      for (const invalid of ['', '-1', '1.0000001', '1000000']) {
        await amount.fill(invalid)
        await item.getByRole('button', { name: '确定' }).click()
        await expect(amount).toHaveAttribute('aria-invalid', 'true')
      }
      await amount.fill('12.000001')
    } else {
      const people = item.getByRole('combobox', { name: /^联系人/ })
      for (const person of ['王工', '赵工']) {
        await people.fill(person)
        await page.getByRole('option', { name: person }).click()
      }
      await item.getByLabel('描述').click()
    }
    await item.getByRole('button', { name: '确定' }).click()
    await expect(item.getByLabel('描述')).toBeFocused()
    await item.getByLabel('描述').fill(`${key}安排`)
    await item.getByRole('button', { name: '确定' }).click()
    await expect(add).toBeFocused()
  }
  await tab(page, '商机工作').click()
  await expect(form.getByLabel('商机金额目标合计')).toHaveValue('12.000001 万元')
  await expect(profit).toHaveValue('34567')
  expect(await saveEditor(page)).toEqual({ kind: 'week', date: start, version: 0, performanceGoal: 165000, grossProfitGoal: 34567,
    opportunityItems: [{ customerId, name: '机房扩容', amount: 120000.01, description: '商机安排' }], projects: [],
    breakthroughs: [{ customerId, contactIds, description: '关键人突破安排' }] })
  await back(page).click()
  const row = planRow(page, 'week', start)
  await row.getByRole('link', { name: '计划完成' }).click()
  for (const [index, achieved] of [true, false, true].entries()) {
    const follow = await page.request.post(`${customerUrl}/follow-ups`, {
      headers, data: { date: ['2019-02-28', '2019-03-01', '2019-03-02'][index], followUpType: 'keyContactBreakthrough',
        breakthroughAchieved: achieved, contactIds: [contactIds[index ? 1 : 0]], content: '确认需求' },
    })
    expect(follow.status()).toBe(201)
    await page.reload()
    await tab(page, '关键人突破').click()
    await expect(review(page).getByLabel('原因说明')).toHaveCount(index === 2 ? 0 : 1)
  }
  await expect(review(page)).toContainText('全部成功跟进 · 2019-03-02')
  await tab(page, '商机工作').click()
  await expect(review(page)).toContainText('12.000001 万元')
  await review(page).getByText('不在跟进', { exact: true }).click()
  await review(page).getByLabel('原因说明').fill('客户取消')
  await save(page).click()
  await expect(page.getByText('计划完成情况已保存')).toBeVisible()
  await back(page).click()
  await expect(row).toContainText('已复盘')
  await row.getByRole('link', { name: '计划制定' }).click()
  await expect(editor(page).getByLabel('业绩目标（万元）')).toHaveValue('16.5')
  await expect(editor(page).getByLabel('商机金额目标合计')).toHaveValue('12.000001 万元')
  await expect(profit).toHaveValue('34567')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('detail-scroll', { tag: '@项目当前阶段可作目标，保存时校验，复盘未达标或回退即使有跟进也必填说明' }, async ({ page }) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  const projects = Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, name: `项目${i}`, currentStage: 2,
    actualStage: i === 0 ? 1 : i === 1 ? 6 : 4, targetStage: i === 0 ? 2 : i === 1 ? 7 : 4, stagePath: [1, 2, 3, 4, 5, 6],
    completed: i > 1, followUpDate: '2024-01-02', description: '需求确认' }))
  const plan = { id: 'w', kind: 'week', start: '2024-01-01', end: '2024-01-07', version: 1, opportunityCount: 0,
    performanceGoal: 10000, completedPerformance: 0, grossProfitGoal: 1000, completedGrossProfit: 0,
    opportunityAmount: 0, opportunities: [], opportunityItems: [], projects, breakthroughs: [] }
  await page.route(`**${api}?**`, (route) => route.fulfill({ json: { requestToken: '', parentAmount: null, plan } }))
  await page.route(`**${api}/w/review`, (route) => route.fulfill({ json: { requestToken: '',
    review: { evidence: { plan, deals: [] }, evidenceKey: 'key', input: null } } }))
  const url = `${plansUrl}&kind=week&date=${plan.start}`
  await page.goto(url)
  await tab(page, '项目推进').click()
  const last = editor(page).getByRole('button', { name: '项目23', exact: true })
  await last.scrollIntoViewIfNeeded()
  await expect(tab(page, '项目推进')).toBeInViewport()
  await last.click()
  const item = page.getByRole('dialog', { name: '编辑项目推进' })
  const original = await item.getByLabel('首次保存时阶段').inputValue()
  await item.getByLabel('目标阶段').click()
  await expect(page.getByRole('option', { name: '项目完结', exact: true })).toHaveCount(1)
  await expect(page.getByRole('option', { name: '已完结', exact: true })).toHaveCount(1)
  await page.getByRole('option', { name: original, exact: true }).click()
  await item.getByRole('button', { name: '确定' }).click()
  await expect(last).toBeFocused()
  await back(page).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await page.goto(`${url}&review=1`)
  await expect(review(page)).toContainText('目标阶段：已完结')
  await expect(review(page)).toContainText('实际阶段：项目完结')
  await expect(review(page).getByLabel('原因说明')).toHaveCount(2)
  await save(page).click()
  await expect(review(page).getByLabel('原因说明').first()).toBeFocused()
  await expect(review(page).getByText('请填写原因说明')).toHaveCount(2)
})

test('board-creation', { tag: '@看板新建直达制定，离开未保存仍为待制定，业绩为零也须填写正整数毛利才能复盘' }, async ({ page }) => {
  await loginAdmin(page)
  const date = '2023-07-17'
  await createParents(page, date)
  await page.goto(`/marketing?date=${date}`)
  await page.getByRole('link', { name: '新建周计划' }).click()
  await create(page, 'week', date)
  const goal = editor(page).getByLabel('业绩目标（万元）')
  await goal.fill('15')
  await back(page).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  const row = planRow(page, 'week', date)
  await expect(row.getByRole('cell')).toHaveText([/07\.17/, '待制定', '—', '—', '—'])
  await expect(row.getByRole('button', { name: '计划完成' })).toBeDisabled()
  await row.getByRole('link', { name: '计划制定' }).click()
  await expect(goal).toHaveValue('')
  await goal.fill('0')
  const profit = editor(page).getByLabel('预估毛利（元）')
  await expect(profit).toHaveValue('')
  await profit.fill('1')
  expect(await saveEditor(page)).toMatchObject({ performanceGoal: 0, grossProfitGoal: 1 })
  await back(page).click()
  await expect(row.getByRole('link', { name: '计划完成' })).toBeVisible()
  await expect(row).toContainText('0 万元 / 0 万元')
  await expect(row).toContainText('0 元 / 1 元')
})

test('period-list', { tag: '@单列目录按季度开合、统一创建入口选择类型，清除筛选和返回保留位置' }, async ({ page }) => {
  await loginAdmin(page)
  const monday = getCalendarWeek(getBusinessToday()).start
  await createParents(page, monday)
  await page.goto(plansUrl)
  const calendar = page.getByRole('navigation', { name: '计划日历' })
  const month = await revealMonth(page, monday)
  const add = page.getByRole('button', { name: '新建计划', exact: true })
  await expectCenteredRow(page.getByRole('radiogroup', { name: '计划状态' }), page.getByRole('button', { name: '刷新计划列表' }), add)
  await month.click()
  await expect(page.getByText('还没有周计划')).toBeVisible()
  await expect(page.getByRole('button', { name: /^新建.*计划$/ })).toHaveCount(1)
  await add.click()
  await expect(dialog(page).getByLabel('选择计划周')).toContainText(monday)
  const kinds = dialog(page).getByRole('radiogroup', { name: '计划类型' })
  await expect(kinds.getByRole('radio')).toHaveCount(4)
  for (const label of ['年', '季度', '月', '周']) {
    await kinds.getByText(`${label}计划`, { exact: true }).click()
    await expect(dialog(page).getByLabel(`选择计划${label}`)).toBeVisible()
  }
  await dialog(page).getByRole('button', { name: '取消' }).click()
  await expect(add).toBeFocused()
  await add.click()
  await create(page, 'week', monday)
  await back(page).click()
  const row = planRow(page, 'week', monday)
  await expect(row.getByRole('link', { name: '计划制定' })).toBeFocused()
  await calendar.getByRole('button', { name: /年度计划/ }).press('Enter')
  await expect(row).toHaveCount(0)
  await expect(page.getByRole('table', { name: '季度计划列表' })).toBeVisible()
  await expect(month).toHaveCount(0)
  await revealMonth(page, monday)
  await calendar.locator('button[aria-expanded="true"]').press('Space')
  await expect(month).toHaveCount(0)
  await revealMonth(page, monday)
  await month.press('Space')
  await page.getByText(/^待制定 \d+$/).click()
  await expect(row).toBeVisible()
  await page.getByText(/^全部 \d+$/).click()
  await expect(month).toHaveAttribute('aria-pressed', 'true')
  await row.getByRole('link', { name: '计划制定' }).press('Enter')
  await expect(editor(page)).toBeVisible()
  await back(page).click()
  await expect(month).toHaveAttribute('aria-pressed', 'true')
  await expect(row.getByRole('link', { name: '计划制定' })).toBeFocused()
})

test('period-dialog', { tag: '@计划弹窗仅允许本期及历史，矮窗口内逐层关闭不创建条目' }, async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2024-05-15T04:00:00Z'))
  await page.setViewportSize({ width: 1366, height: 560 })
  await page.goto(`${plansUrl}&create=week&date=2024-05-20`)
  await expect(page.getByText('不能创建未来周期的计划')).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)
  const creates: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/marketing-plans(\/entries)?$/.test(request.url())) creates.push(request.url())
  })
  for (const [kind, label, future] of [
    ['week', '周', '2024-05-20'], ['month', '月', '6 月'], ['quarter', '季度', 'Q3'], ['year', '年', '2025'],
  ]) {
    const modal = dialog(page)
    await page.goto(`${plansUrl}&create=${kind}`)
    const picker = modal.getByLabel(`选择计划${label}`)
    await expect(picker).toBeFocused()
    await expect(modal).toBeInViewport({ ratio: 1 })
    await picker.click()
    const popup = page.locator('[data-dates-dropdown]')
    await expect(popup.getByRole('button', { name: future, exact: true })).toBeDisabled()
    await expect(popup.locator('tbody button').last()).toBeInViewport({ ratio: 1 })
    if (kind === 'month') {
      await expect(popup.locator('[aria-current="date"][aria-pressed="true"]')).toHaveCount(1)
      await popup.getByRole('button', { name: '上一年' }).click()
      await popup.getByRole('button', { name: '2 月', exact: true }).click()
      await expect(picker).toHaveText('2023 年 2 月')
      await picker.click()
      await expect(popup).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(popup).toBeHidden()
    await expect(modal).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
    await expect(page).toHaveURL(plansUrl)
  }
  expect(creates).toHaveLength(0)
})
