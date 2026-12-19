import { expect, test, type Page } from '@playwright/test'
import type {
  ApprovalConfiguration,
  ProjectDetail,
  ProjectMetadata,
  ProjectQuote,
} from '../../src/features/projects/public/contracts'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectCenteredRow, loginAdmin } from './helpers'

const api = '/api/sales-projects'
const users = [
  { id: 'owner', name: '负责销售' },
  { id: 'reviewer', name: '初审人员' },
  { id: 'final', name: '终审人员' },
  { id: 'alternate', name: '复核人员' },
]
const steps = [{ label: '初审', userId: 'reviewer' }, { label: '终审', userId: 'final' }]
const line = { name: '实施服务', quantity: 1, specification: '', unit: '项', unitPrice: 120.5 }
const date = '2026-12-10'
const timestamp = Date.parse(date)

function standardSettings(levels = steps, version = 1): ApprovalConfiguration {
  return { version, routes: [{ id: 'standard', name: '标准审批', steps: levels }], defaultRouteId: 'standard', assignments: [] }
}

function projectFixture(): ProjectDetail {
  const quote: ProjectQuote = {
    revision: 1, status: 'draft', lines: [line], note: '', total: line.unitPrice,
    customerName: '', submittedBy: null, submittedAt: null, steps: [], approvalRouteId: null, approvalRouteName: null,
  }
  return {
    id: '01900000-0000-7000-8000-000000000021', code: 'XM21', name: '末页报价项目', stage: 4, result: 'open', opportunityAmount: 50000,
    projectStatus: 'sprint', projectType: 'initialContact', expectedSigningDate: date,
    stagePath: [1, 2, 3, 4, 5], allowedProjectTypes: ['initialContact'],
    createdAt: timestamp, updatedAt: timestamp, ownerId: 'owner', ownerName: users[0].name,
    customerId: 'customer', customerName: '报价测试客户', contacts: [{ id: 'contact', name: '客户代表' }], channels: null,
    leadId: null, leadCode: null,
    completedDate: null, version: 1, stageReady: false, canComplete: false,
    content: { requirement: '', budget: '', stages: {}, quotes: [quote], followUps: [], events: [], completionNote: '', completedBy: null },
  }
}

function submitQuote(project: ProjectDetail) {
  const quote = project.content.quotes[0]
  quote.status = 'pending'
  quote.customerName = project.customerName
  quote.submittedBy = project.ownerId
  quote.submittedAt = timestamp
  quote.approvalRouteId = 'standard'
  quote.approvalRouteName = '标准审批'
  quote.steps = steps.map((step, index) => ({
    ...step, userName: users[index + 1].name, status: index ? 'waiting' : 'pending', opinion: '', decidedAt: null,
  }))
}

async function setup(page: Page, userId: string, isAdmin = false) {
  await loginAdmin(page)
  const metadata: ProjectMetadata = {
    userId, isAdmin, canApprove: userId === 'reviewer' || isAdmin, canReadChannels: isAdmin, requestToken: 'approval-test', users,
    stages: [
      { number: 1, name: '需求识别', fields: [], tasks: ['确认需求'] },
      { number: 2, name: '价值认可', fields: [], tasks: [] },
      { number: 3, name: '推动立项', fields: [], tasks: [] },
      { number: 4, name: '引导采购', fields: [], tasks: [] },
      { number: 5, name: '制定投标策略', fields: ['投标策略'], tasks: [] },
    ],
  }
  const project = projectFixture()
  if (isAdmin) project.channels = []
  await page.route(`**${api}/**`, (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.slice(api.length)
    if (request.method() === 'GET') {
      if (path === '/metadata') return route.fulfill({ json: metadata })
      if (path === '/customers') return route.fulfill({ json: [] })
      if (path === '/approval-settings') return route.fulfill({ json: standardSettings() })
      if (path === `/${project.id}`) return route.fulfill({ json: project })
    }
    throw new Error(`意外请求：${request.method()} ${path}`)
  })
  return project
}

test('reviewer-access', { tag: '@管理员不是指定审批人时不能审批，待审批报价不能推进到投标策略' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  submitQuote(project)
  project.leadCode = 'XS21'
  await page.goto(`/projects/${project.id}`)
  await expect(page.getByLabel('项目基本信息')).toContainText(/XM21.*XS21/)
  await expect(page.getByRole('heading', { name: '引导采购' })).toBeVisible()
  await expect(page.getByText('报价审批中', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toBeDisabled()
  await expectCenteredRow(page.getByRole('button', { name: '刷新项目' }), page.getByRole('button', { name: '编辑项目资料' }))
  await page.getByRole('tab', { name: '报价单' }).click()
  await expect(page.getByRole('heading', { name: '审批轨迹' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(驳回|通过)$/ })).toHaveCount(0)
})

test('short-procurement', { tag: '@简化流程的第二步等待审批，通过后直接登记完结' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  project.projectType = 'renewal'
  project.stagePath = [1, 4]
  project.allowedProjectTypes = ['under100k', 'renewal']
  submitQuote(project)
  await page.goto(`/projects/${project.id}`)
  const close = page.getByRole('button', { name: '登记完结' })
  await expect(close).toBeDisabled()
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toHaveCount(0)
  await expect(page.getByText('报价审批通过后可登记完结')).toBeVisible()
  const quote = project.content.quotes[0]
  quote.status = 'approved'
  for (const step of quote.steps) Object.assign(step, { status: 'approved', decidedAt: date })
  project.stageReady = project.canComplete = true
  project.version++
  await page.getByRole('button', { name: '刷新项目' }).click()
  await expect(close).toBeEnabled()
  await close.click()
  await expect(page.getByRole('dialog', { name: '登记完结' })).toBeVisible()
})

test('procurement-gate', { tag: '@引导采购审批通过后单独推进，投标策略阶段报价只读' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  submitQuote(project)
  const quote = project.content.quotes[0]
  quote.status = 'approved'
  for (const step of quote.steps) Object.assign(step, { status: 'approved', decidedAt: date })
  project.stageReady = true
  await page.route(`**${api}/${project.id}/advance`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ version: project.version })
    project.stage = 5
    project.stageReady = false
    project.version++
    return route.fulfill({ json: project })
  })
  await page.goto(`/projects/${project.id}`)
  await expect(page.getByText('报价已通过审批')).toBeVisible()
  await page.getByRole('button', { name: '进入下一阶段' }).click()
  await expect(page.getByRole('heading', { name: '制定投标策略' })).toBeVisible()
  await expect(page.getByRole('button', { name: '登记完结' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /编制报价|查看报价/ })).toHaveCount(0)
  await page.getByRole('tab', { name: '报价单' }).click()
  await expect(page.getByRole('heading', { name: '审批轨迹' })).toBeVisible()
  await expect(page.getByRole('button', { name: /修订报价|编辑报价|提交审批/ })).toHaveCount(0)
})

test('review-comments', { tag: '@评审页长客户名和环节名可折行；驳回时定位意见，历史轮次保留意见并只读' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  project.customerName = 'Customer'.repeat(20)
  submitQuote(project)
  project.content.quotes[0].steps[1].label = '跨部门联合报价终审'.repeat(8)
  await page.setViewportSize({ width: desktopMinWidth, height: 600 })
  const url = `/projects/${project.id}?view=quote&revision=1`
  let writes = 0
  await page.route(`**${api}/${project.id}/quote/decision`, (route) => {
    writes++
    expect(route.request().postDataJSON()).toEqual({ version: 1, revision: 1, step: 0, approve: false, opinion: '请补充说明' })
    const quote = project.content.quotes[0]
    quote.status = 'rejected'
    Object.assign(quote.steps[0], { status: 'rejected', opinion: '请补充说明', decidedAt: timestamp })
    project.version++
    return route.fulfill({ json: project })
  })
  await page.goto(url)
  const field = page.getByLabel('审批意见')
  const reject = page.getByRole('button', { name: '驳回', exact: true })
  await expect(field).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await field.fill('   ')
  await reject.click()
  await expect(field).toBeFocused()
  await expect(page.getByText('驳回时请说明修改要求')).toBeVisible()
  expect(writes).toBe(0)
  await field.fill('请补充说明')
  await reject.click()
  await expect(page.getByRole('tab', { name: '操作记录' })).toHaveAttribute('aria-selected', 'true')
  expect(writes).toBe(1)
  project.content.quotes.push({ ...project.content.quotes[0], revision: 2, status: 'draft', steps: [] })
  await page.goto(url)
  await expect(page.getByText('请补充说明')).toBeVisible()
  await expect(reject).toHaveCount(0)
})

test('unit-price-validation', { tag: '@报价漏填时保存和提交均定位到单价，明确的零元行可随正额报价保存并提交' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const quote = project.content.quotes[0]
  quote.lines = [{ ...line, unitPrice: 100 }]
  quote.total = 100
  const writes: string[] = []
  await page.route(`**${api}/${project.id}/quote**`, (route) => {
    const request = route.request()
    const body = request.postDataJSON()
    expect(request.headers()['x-csrf-token']).toBe('approval-test')
    expect(body.version).toBe(project.version)
    writes.push(request.method())
    if (request.method() === 'PUT') {
      expect(body.lines).toEqual([line, { ...line, name: '赠送服务', unitPrice: 0 }])
      quote.lines = body.lines
      quote.total = line.unitPrice
    } else {
      expect(request.url()).toMatch(/\/quote\/submit$/)
      expect(body).toEqual({ version: project.version, approvalVersion: 1 })
      submitQuote(project)
    }
    project.version++
    return route.fulfill({ json: project })
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto(`/projects/${project.id}?view=quote`)
  await page.getByRole('button', { name: '编辑报价' }).click()
  const draftTotal = page.getByRole('region', { name: '报价单' }).locator('output')
  await expect(draftTotal).toHaveText(/100\.00$/)
  await expect(page.getByText(/当前报价总额|已保存 · 第|含税报价总额/)).toHaveCount(0)
  await page.getByRole('button', { name: '添加明细' }).click()
  await page.getByLabel('第 2 行产品名称').fill('赠送服务')
  await page.getByLabel('第 2 行单位').fill('项')
  const prices = page.getByLabel(/行含税单价/)
  const price = prices.nth(1)
  await expect(price).toHaveValue('')
  await expect(draftTotal).toHaveText('—')
  await price.fill('15')
  await expect(draftTotal).toHaveText(/115\.00$/)
  await price.clear()
  await expect(draftTotal).toHaveText('—')
  const save = page.getByRole('button', { name: '保存草稿', exact: true })
  const submit = page.getByRole('button', { name: '提交审批', exact: true })
  for (const button of [save, submit]) {
    await button.click()
    await expect(price).toBeFocused()
    await expect(price).toBeInViewport({ ratio: 0.95 })
    await expect(price).toHaveAccessibleDescription(/2.*请填写含税单价/)
    expect(writes).toEqual([])
  }
  await price.fill('-1')
  await save.click()
  await expect(price).toBeFocused()
  await expect(price).toHaveValue('-1')
  await price.fill('0')
  await expect(price).not.toHaveAttribute('aria-invalid', 'true')
  await prices.first().fill('0')
  await submit.click()
  await expect(page.getByText(/报价总额须大于零/)).toBeVisible()
  expect(writes).toEqual([])
  await prices.first().fill(String(line.unitPrice))
  await expect(draftTotal).toHaveText(/120\.50$/)
  await expect(page.getByText(/100\.00/)).toHaveCount(0)
  await save.click()
  await expect(page.getByText('报价草稿已保存', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '退出编辑' }).click()
  await expect(page.getByText('报价合计（含税）')).toBeVisible()
  await page.getByRole('button', { name: '编辑报价' }).click()
  await expect(draftTotal).toHaveText(/120\.50$/)
  await expect(price).toHaveValue('0')
  await submit.click()
  await expect(page.getByRole('heading', { name: '审批轨迹' })).toBeVisible()
  await expect(prices).toHaveCount(0)
  expect(writes).toEqual(['PUT', 'PUT', 'POST'])
})

test('route-recheck', { tag: '@审批设置在保存草稿后变化时重新核对路线，不自动重新提交' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const settings = standardSettings()
  const submissions: number[] = []
  await page.route(`**${api}/approval-settings`, (route) => route.fulfill({ json: settings }))
  await page.route(`**${api}/${project.id}/quote**`, (route) => {
    if (route.request().method() === 'PUT') {
      project.version++
      return route.fulfill({ json: project })
    }
    submissions.push(route.request().postDataJSON().approvalVersion)
    settings.version++
    settings.routes[0].name = '新审批路线'
    return route.fulfill({ status: 400, json: { code: 'approval_settings_changed' } })
  })
  await page.goto(`/projects/${project.id}?view=quote`)
  await page.getByRole('button', { name: '编辑报价' }).click()
  const submit = page.getByRole('button', { name: '提交审批', exact: true })
  await submit.click()
  await expect(page.getByText(/草稿已保存，审批路线已更新/)).toBeVisible()
  await expect(page.getByRole('region', { name: '审批预览' })).toContainText('新审批路线')
  await expect(submit).toBeEnabled()
  expect(submissions).toEqual([1])
})

test('missing-round', { tag: '@不存在的报价轮次不回退到当前可编辑或可审批版本，超过三轮使用选择器' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const draft = project.content.quotes[0]
  project.content.quotes = Array.from({ length: 6 }, (_, i) => ({ ...draft, revision: i + 1, status: i === 5 ? 'draft' : 'rejected' }))
  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  await page.goto(`/projects/${project.id}?view=quote`)
  await expect(page.getByRole('combobox', { name: '报价轮次' })).toHaveValue(/R6/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const query of ['view=quote&revision=7', 'view=quote&revision=bad&from=approvals']) {
    await page.goto(`/projects/${project.id}?${query}`)
    await expect(page.getByText('未找到指定报价轮次')).toBeVisible()
    await expect(page.getByRole('button', { name: /保存草稿|编辑报价|通过|驳回/ })).toHaveCount(0)
    await expect(page.getByText('报价合计（含税）')).toHaveCount(0)
  }
})

test('historical-round', { tag: '@带历史轮次的地址只读，编辑入口只对应最新草稿' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const draft = project.content.quotes[0]
  project.content.quotes = [
    { ...draft, status: 'rejected', submittedAt: timestamp, submittedBy: project.ownerId, customerName: project.customerName,
      approvalRouteId: 'standard', approvalRouteName: '标准审批', lines: [{ ...line, unitPrice: 80 }], total: 80 },
    { ...draft, revision: 2 },
  ]
  await page.goto(`/projects/${project.id}?view=quote&revision=1`)
  await expect(page.getByText('历史轮次 · 只读')).toBeVisible()
  await expect(page.locator('output')).toHaveText(/80\.00/)
  await expect(page.getByText(/120\.50|本次草稿合计/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑报价' })).toHaveCount(0)
  await expect(page.getByLabel(/行含税单价/)).toHaveCount(0)
  await page.getByRole('combobox', { name: '报价轮次' }).click()
  await page.getByRole('option', { name: /^R2/ }).click()
  await expect(page.locator('output')).toHaveText(/120\.50/)
  await expect(page.getByText(/80\.00/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑报价' })).toBeVisible()
  await page.getByRole('tab', { name: '操作记录' }).click()
  await expect(page.getByText(/120\.50/)).toHaveCount(0)
})

test('decision-status', { tag: '@已处理行与报价单区分本人决定和整单状态，点击末列直达同一项目的指定轮次' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  submitQuote(project)
  const cases = [
    ['approved', 'rejected', '通过', '已驳回'],
    ['approved', 'approved', '通过', '已通过'],
    ['rejected', 'rejected', '驳回', '已驳回'],
    ['approved', 'pending', '通过', '审批中'],
  ] as const
  const items = cases.map(([decision, status], index) => {
    const quote = structuredClone(project.content.quotes[0])
    quote.revision = index + 1
    quote.status = status
    quote.steps[0].status = decision
    quote.steps[0].decidedAt = timestamp
    if (decision === 'approved') {
      quote.steps[1].status = status
      quote.steps[1].decidedAt = status === 'pending' ? null : timestamp
    }
    return { id: project.id, name: project.name, code: project.code, version: project.version, quote }
  })
  project.content.quotes = items.map(({ quote }) => quote)
  await page.route(`**${api}/approvals?*`, (route) => {
    expect(new URL(route.request().url()).searchParams.get('handled')).toBe('true')
    return route.fulfill({ json: { items, total: items.length } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/projects/approvals?handled=true')
  const inbox = page.getByRole('table', { name: '我已处理' })
  await expect(inbox.getByRole('columnheader', { name: '我的决定' })).toBeVisible()
  await expect(inbox.getByRole('columnheader', { name: '整单状态' })).toBeVisible()
  await expect(inbox.getByRole('columnheader', { name: '操作' })).toHaveCount(0)
  await expect(inbox.getByRole('button')).toHaveCount(0)
  await expect(inbox.getByRole('link')).toHaveCount(items.length)
  for (const [index, [, , mine, overall]] of cases.entries()) {
    const { id, name, quote } = items[index]
    const trigger = page.getByRole('link', { name: `查看 ${name} R${quote.revision}`, exact: true })
    const row = inbox.getByRole('row').filter({ has: trigger })
    await expect(row.getByRole('cell')).toHaveCount(6)
    await expect(row.getByText(`我已${mine}`, { exact: true })).toBeVisible()
    await expect(row.getByText(overall, { exact: true })).toBeVisible()
    await expect(trigger).toHaveAttribute('href', `/projects/${id}?view=quote&revision=${quote.revision}&from=approvals&handled=true`)
    const bounds = (await row.boundingBox())!
    await row.click({ position: { x: bounds.width - 8, y: bounds.height / 2 } })
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: '报价轮次' })).toHaveValue(new RegExp(`^R${quote.revision} · ${overall}`))
    const mineStep = page.getByRole('region', { name: '审批轨迹' }).getByRole('listitem').filter({ hasText: '初审人员（我）' })
    await expect(mineStep.getByText(`已${mine}`, { exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: '报价单' }).getByText(overall, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /^(通过|驳回)$/ })).toHaveCount(0)
    const back = page.getByRole('link', { name: '返回报价审批' })
    await expect(back).toHaveAttribute('href', '/projects/approvals?handled=true')
    await back.click()
    await expect(trigger).toBeFocused()
  }
})

test('return-position', { tag: '@已办第二页显式返回和后退均恢复滚动，刷新和直达仅使用有效审批来源参数' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  submitQuote(project)
  project.content.quotes = Array.from({ length: 40 }, (_, index) => {
    const quote = structuredClone(project.content.quotes[0])
    quote.revision = index + 1
    quote.status = 'rejected'
    Object.assign(quote.steps[0], { status: 'rejected', decidedAt: timestamp })
    return quote
  })
  const items = project.content.quotes.slice(0, 20).reverse().map((quote) => ({
    id: project.id, name: project.name, code: project.code, version: project.version, quote,
  }))
  await page.route(`**${api}/approvals?*`, (route) => {
    const params = new URL(route.request().url()).searchParams
    expect(params.get('handled')).toBe('true')
    expect(params.get('page')).toBe('2')
    return route.fulfill({ json: { items, total: 40 } })
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  const inbox = '/projects/approvals?handled=true&page=2'
  const detail = `/projects/${project.id}?view=quote&revision=10&from=approvals&handled=true&page=2`
  await page.goto(inbox)
  const trigger = page.getByRole('link', { name: `查看 ${project.name} R10`, exact: true })
  const back = page.getByRole('link', { name: '返回报价审批' })
  const round = page.getByRole('combobox', { name: '报价轮次' })
  await expect(trigger).toHaveAttribute('href', detail)
  await trigger.evaluate((node) => node.scrollIntoView({ block: 'center' }))
  const top = await page.evaluate(() => scrollY)
  expect(top).toBeGreaterThan(0)
  for (const explicit of [true, false]) {
    await trigger.press('Enter')
    await expect(round).toHaveValue(/^R10 · 已驳回/)
    await expect(page.getByText('历史轮次 · 只读')).toBeVisible()
    await page.getByRole('tab', { name: '操作记录' }).click()
    await page.getByRole('tab', { name: '报价单' }).click()
    await expect(round).toHaveValue(/^R10 · 已驳回/)
    await expect(back).toHaveAttribute('href', inbox)
    if (explicit) await back.click()
    else await page.goBack()
    await expect(page).toHaveURL(inbox)
    await expect(trigger).toBeFocused()
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0)
  }
  await trigger.click()
  await expect(round).toHaveValue(/^R10 · 已驳回/)
  await page.reload()
  await expect(round).toHaveValue(/^R10 · 已驳回/)
  await expect(back).toHaveAttribute('href', inbox)
  await page.goto(`${detail}&returnTo=https://example.org/`)
  await expect(round).toHaveValue(/^R10 · 已驳回/)
  await expect(back).toHaveAttribute('href', inbox)
  await back.click()
  await expect(page).toHaveURL(inbox)
  await expect(trigger).toBeVisible()
  await expect(page.getByRole('region', { name: '审批记录' })).toHaveAttribute('aria-busy', 'false')
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.goto(`/projects/${project.id}?view=quote&revision=10&from=approvals&handled=true&page=100001`)
  await expect(round).toHaveValue(/^R10 · 已驳回/)
  await expect(back).toHaveAttribute('href', '/projects/approvals?handled=true')
})

async function mockPending(page: Page, project: ProjectDetail, getTotal: (pageNumber: number) => number) {
  submitQuote(project)
  const quote = structuredClone(project.content.quotes[0])
  const requests: number[] = []
  await page.route(`**${api}/approvals?*`, (route) => {
    const params = new URL(route.request().url()).searchParams
    expect(params.get('handled')).toBe('false')
    const pageNumber = Number(params.get('page'))
    requests.push(pageNumber)
    const total = getTotal(pageNumber)
    const start = (pageNumber - 1) * 20
    const items = Array.from({ length: total }, (_, index) => {
      const n = index + 1
      return {
        id: n === 21 ? project.id : `project-${n}`, name: n === 21 ? project.name : `待审批项目 ${n}`,
        code: `XM${n}`, version: 1, quote,
      }
    }).slice(start, start + 20)
    return route.fulfill({ json: { items, total } })
  })
  await page.goto('/projects/approvals')
  return requests
}

test('direct-access', { tag: '@直达审批等待权限时不假选项目，未获审批权限仍能只读查看设置' }, async ({ page }) => {
  await setup(page, 'owner')
  const metadata = Promise.withResolvers<void>()
  await page.route(`**${api}/metadata`, async (route) => {
    await metadata.promise
    await route.fallback()
  })
  await page.goto('/projects/approvals')
  const selected = page.getByRole('tab', { selected: true })
  try {
    await expect(page.locator('[aria-busy="true"] .mantine-Loader-root').first()).toBeVisible()
    await expect(page.getByRole('tab', { name: '项目管理' })).toBeVisible()
    await expect(page.getByRole('tab', { name: '线索池' })).toBeVisible()
    await expect(selected).toHaveCount(0)
    await expect(page.getByRole('link', { name: '查看审批设置' })).toHaveCount(0)
  } finally {
    metadata.resolve()
  }
  await expect(page.getByRole('alert').filter({ hasText: '没有报价审批权限' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '报价审批' })).toHaveCount(0)
  await expect(selected).toHaveCount(0)
  await page.getByRole('link', { name: '查看审批设置' }).click()
  await expect(page.getByText('仅管理员可修改审批路线。')).toBeVisible()
  await expect(selected).toHaveAccessibleName('审批设置')
  await expect(page.getByRole('button', { name: '保存设置' })).toHaveCount(0)
})

test('empty-refresh', { tag: '@同键复核已确认的空待办时全程保留空态，不插入列表骨架' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  const requests = await mockPending(page, project, () => 0)
  const empty = page.getByText('暂无待我审批的报价', { exact: true })
  await expect(empty).toBeVisible()
  const held = Promise.withResolvers<void>()
  await page.route(`**${api}/approvals?*`, async (route) => {
    await held.promise
    await route.fallback()
  }, { times: 1 })
  const probe = await empty.evaluateHandle((node) => {
    const panel = node.closest('[role="region"][aria-label="审批记录"]')!
    let detached = false
    let skeleton = false
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if ([...record.removedNodes].some((removed) => removed.contains(node))) detached = true
        for (const added of record.addedNodes) {
          const placeholder = '.mantine-Skeleton-root, [aria-label="正在读取审批记录"]'
          if (added instanceof Element && (added.matches(placeholder) || added.querySelector(placeholder))) {
            skeleton = true
          }
        }
      }
    })
    observer.observe(panel, { subtree: true, childList: true })
    return () => {
      observer.disconnect()
      return { detached: detached || !node.isConnected, skeleton }
    }
  })
  const refresh = page.getByRole('button', { name: '刷新报价审批', exact: true })
  try {
    await refresh.click()
    await expect(refresh).toHaveAttribute('data-loading', 'true')
    await expect(empty).toBeVisible()
  } finally {
    held.resolve()
  }
  await expect(refresh).not.toHaveAttribute('data-loading', 'true')
  await expect(empty).toBeVisible()
  expect(requests).toEqual([1, 1])
  expect(await probe.evaluate((stop) => stop())).toEqual({ detached: false, skeleton: false })
})

test('last-page-review', { tag: '@审批第 21 项后重读第一页，仍显示其余 20 条待办' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  let total = 21
  const requests = await mockPending(page, project, () => total)
  await page.route(`**${api}/${project.id}/quote/decision`, (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ version: 1, revision: 1, step: 0, approve: true })
    const quote = project.content.quotes[0]
    quote.steps[0].status = 'approved'
    quote.steps[0].decidedAt = timestamp
    quote.steps[1].status = 'pending'
    project.version++
    total--
    return route.fulfill({ json: project })
  })
  await page.getByRole('button', { name: '2', exact: true }).click()
  const review = page.getByRole('link', { name: `去审批 ${project.name} R1`, exact: true })
  await expect(review).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: '审批范围' })).toBeInViewport({ ratio: 1 })
  await expect(review).toHaveAttribute('href', `/projects/${project.id}?view=quote&revision=1&from=approvals&page=2`)
  await review.click()
  await expect(page.getByRole('region', { name: '报价单' })).toContainText(project.customerName)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const history = page.getByRole('region', { name: '审批轨迹' })
  await expect(history).toContainText('初审')
  await expect(history).toContainText('待我审批')
  await page.getByRole('button', { name: '驳回', exact: true }).click()
  await expect(page.getByLabel('审批意见')).toBeFocused()
  await page.getByRole('button', { name: '通过', exact: true }).click()
  await expect(page.getByText('共 20 条待审批记录')).toBeVisible()
  await expect(page.getByRole('link', { name: /^去审批 / })).toHaveCount(20)
  await expect(page).toHaveURL('/projects/approvals')
  await expect(page.getByText('暂无待我审批的报价')).toHaveCount(0)
  expect(requests.slice(-2)).toEqual([2, 1])
})

test('return-page', { tag: '@审批详情停留期间末页被其他会话处理，返回时重新计算页码' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  let total = 21
  const requests = await mockPending(page, project, () => total)
  await page.getByRole('button', { name: '2', exact: true }).click()
  const trigger = page.getByRole('link', { name: `去审批 ${project.name} R1`, exact: true })
  await trigger.press('Enter')
  await expect(page.getByLabel('审批意见')).toBeVisible()
  const back = page.getByRole('link', { name: '返回报价审批' })
  await expect(back).toBeVisible()
  await expect(back).toHaveAttribute('href', '/projects/approvals?page=2')
  total = 20
  await back.click()
  await expect(page.getByText('共 20 条待审批记录')).toBeVisible()
  await expect(trigger).toHaveCount(0)
  expect(requests.slice(-2)).toEqual([2, 1])
})

test('return-denied', { tag: '@返回时审批权限已被撤销，不再显示缓存行或误报空待办' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  await mockPending(page, project, () => 21)
  await page.getByRole('button', { name: '2', exact: true }).click()
  await page.getByRole('link', { name: `去审批 ${project.name} R1`, exact: true }).click()
  await expect(page.getByLabel('审批意见')).toBeVisible()
  await page.route(`**${api}/approvals?*`, (route) => route.fulfill({ status: 403, json: {} }))
  await page.goBack()
  await expect(page.getByRole('alert')).toContainText('当前账号无法查看报价审批')
  await expect(page).toHaveURL('/projects/approvals?page=2')
  await expect(page.getByRole('link', { name: /^去审批 / })).toHaveCount(0)
  await expect(page.getByText('暂无待我审批的报价')).toHaveCount(0)
})

test('concurrent-pagination', { tag: '@并发处理使 41 条待办连续缩页，最后一条消失后才显示空态' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  let total = 41
  const requests = await mockPending(page, project, (pageNumber) => {
    if (total === 40 && pageNumber === 2) total = 1
    return total
  })
  await page.getByRole('button', { name: '3', exact: true }).click()
  await expect(page.getByRole('link', { name: '去审批 待审批项目 41 R1' })).toBeVisible()
  const refresh = page.getByRole('button', { name: '刷新报价审批', exact: true })
  total = 40
  await refresh.click()
  await expect(page.getByText('共 1 条待审批记录')).toBeVisible()
  await expect(page.getByRole('link', { name: '去审批 待审批项目 1 R1', exact: true })).toBeVisible()
  expect(requests.slice(-3)).toEqual([3, 2, 1])

  // A missing slice on a valid page is not proof that the queue is empty.
  await page.route(`**${api}/approvals?*`, (route) => route.fulfill({ json: { items: [], total } }), { times: 1 })
  await refresh.click()
  const retry = page.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeVisible()
  const empty = page.getByText('暂无待我审批的报价')
  await expect(empty).toHaveCount(0)
  total = 0
  await retry.click()
  await expect(empty).toBeVisible()
})

test('reorder-reviewers', { tag: '@最小桌面宽度下同屏核对层级和审批人，调整后保存并按新顺序回显' }, async ({ page }) => {
  await setup(page, 'owner', true)
  const writes: ApprovalConfiguration[] = []
  await page.route(`**${api}/approval-settings`, (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    expect(route.request().method()).toBe('PUT')
    const input = route.request().postDataJSON()
    writes.push(input)
    return route.fulfill({ json: { ...input, version: 2 } })
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await page.goto('/projects/settings')
  const name = page.getByLabel('第 1 级名称', { exact: true })
  const approver = page.getByRole('combobox', { name: '第 1 级审批人', exact: true })
  await expect(name).toHaveValue('初审')
  await name.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await expect(name).toBeInViewport({ ratio: 0.99 })
  await expect(approver).toBeInViewport({ ratio: 0.99 })
  const down = page.getByRole('button', { name: '下移第 1 级' })
  await expect(down).toBeInViewport({ ratio: 0.99 })
  await expectCenteredRow(name, approver, down)
  await expect(page.getByRole('button', { name: '删除第 1 级' })).toBeDisabled()
  await name.fill('复核')
  await approver.fill('复核人员')
  await page.getByRole('option', { name: '复核人员' }).click()
  await down.click()
  await expect(name).toHaveValue('终审')
  await expect(approver).toHaveValue('终审人员')
  await page.getByRole('button', { name: '保存设置' }).click()
  await expect(page.getByText('审批设置已保存')).toBeVisible()
  expect(writes).toEqual([standardSettings([steps[1], { label: '复核', userId: 'alternate' }])])
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.getByLabel('第 2 级名称', { exact: true })).toHaveValue('复核')
  await expect(page.getByRole('combobox', { name: '第 2 级审批人', exact: true })).toHaveValue('复核人员')
})

test('duplicate-reviewers', { tag: '@审批设置定位首错，末级重复显示冲突层级，调序和改选后重新核对' }, async ({ page }) => {
  await setup(page, 'owner', true)
  const writes: ApprovalConfiguration[] = []
  await page.route(`**${api}/approval-settings`, (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    const input = route.request().postDataJSON()
    writes.push(input)
    return route.fulfill({ json: { ...input, version: 2 } })
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await page.goto('/projects/settings')
  await page.getByRole('button', { name: '添加一级' }).click()
  const name = page.getByLabel('第 3 级名称', { exact: true })
  const approver = page.getByRole('combobox', { name: '第 3 级审批人', exact: true })
  const save = page.getByRole('button', { name: '保存设置' })
  await save.click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription('请填写层级名称')
  await name.fill('名'.repeat(101))
  await save.click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription('层级名称不能超过 100 字')
  await name.fill('  复核  ')
  await save.click()
  await expect(approver).toBeFocused()
  await expect(approver).toHaveAccessibleDescription('请选择审批人')
  await approver.fill('初审人员')
  await page.getByRole('option', { name: '初审人员' }).click()
  await save.click()
  const duplicate = /与第 1 级审批人重复/
  await expect(approver).toBeFocused()
  await expect(approver).toHaveAccessibleDescription(duplicate)
  await expect(approver).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByText(duplicate)).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('listbox')).toHaveCount(0)
  expect(writes).toEqual([])
  await page.getByRole('button', { name: '下移第 1 级' }).click()
  await expect(approver).toHaveAccessibleDescription(/与第 2 级审批人重复/)
  await approver.fill('复核人员')
  await page.getByRole('option', { name: '复核人员' }).click()
  await expect(approver).not.toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText(/审批人重复/)).toHaveCount(0)
  await save.click()
  await expect(page.getByText('审批设置已保存')).toBeVisible()
  expect(writes).toEqual([standardSettings([steps[1], steps[0], { label: '复核', userId: 'alternate' }])])
})

test('level-limits', { tag: '@未配置时从两级开始编排，插入和删除不丢失后续输入，达到十级停止添加' }, async ({ page }) => {
  await setup(page, 'owner', true)
  await page.route(`**${api}/approval-settings`, (route) => {
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: { version: 1, routes: [], defaultRouteId: null, assignments: [] } })
  })
  await page.goto('/projects/settings')
  await page.getByRole('button', { name: '创建审批路线' }).click()
  const names = page.getByRole('textbox', { name: /级名称/ })
  await expect(names).toHaveCount(2)
  await names.last().fill('终审')
  await page.getByRole('button', { name: '在第 1 级后插入一级' }).click()
  await expect(names.nth(1)).toBeFocused()
  await expect(names.nth(2)).toHaveValue('终审')
  await page.getByRole('button', { name: '删除第 2 级' }).click()
  await expect(names.nth(1)).toHaveValue('终审')
  const add = page.getByRole('button', { name: '添加一级' })
  for (let index = 2; index < 10; index++) await add.click()
  await expect(names).toHaveCount(10)
  await expect(add).toBeDisabled()
  await expect(page.getByRole('button', { name: '在第 1 级后插入一级' })).toBeDisabled()
})

test('settings-conflict', { tag: '@审批设置冲突后保留本地值和提交锁，只接受更新版本，不自动重放保存' }, async ({ page }) => {
  await setup(page, 'owner', true)
  let reads = 0
  const writes: ApprovalConfiguration[] = []
  await page.route(`**${api}/approval-settings`, (route) => {
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON())
      return route.fulfill({ status: 409 })
    }
    reads++
    if (reads === 2) return route.fulfill({ status: 503 })
    if (reads < 4) return route.fulfill({ json: standardSettings() })
    return route.fulfill({ json: standardSettings([steps[1], steps[0]], 2) })
  })
  await page.goto('/projects/settings')
  const name = page.getByLabel('第 1 级名称', { exact: true })
  const save = page.getByRole('button', { name: '保存设置' })
  const refresh = page.getByRole('button', { name: '刷新审批设置' })
  await name.fill('本地初审')
  await expect(refresh).toBeDisabled()
  await name.fill('初审')
  await expect(refresh).toBeEnabled()
  await name.fill('本地初审')
  await save.click()
  const reload = page.getByRole('button', { name: '刷新最新数据' })
  await expect(reload).toBeVisible()
  for (const count of [2, 3]) {
    await reload.click()
    await expect.poll(() => reads).toBe(count)
    await expect(page.getByText(/未能获取更新的版本/)).toBeVisible()
    await expect(name).toHaveValue('本地初审')
    await expect(save).toBeDisabled()
    await expect(refresh).toBeDisabled()
  }
  await reload.click()
  await expect(name).toHaveValue('终审')
  await expect(reload).toHaveCount(0)
  await expect(refresh).toBeEnabled()
  await expect(save).toBeDisabled()
  expect(writes).toEqual([standardSettings([{ label: '本地初审', userId: 'reviewer' }, steps[1]])])
})

test('route-assignment', { tag: '@多条路线一起保存，指派为单选，撤销后报价预览使用新默认' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  let settings = standardSettings()
  await page.route(`**${api}/approval-settings`, async (route) => {
    if (route.request().method() === 'PUT') {
      const input = route.request().postDataJSON()
      expect(input.version).toBe(settings.version)
      settings = { ...input, version: settings.version + 1 }
    }
    await route.fulfill({ json: settings })
  })
  await page.goto('/projects/settings')
  await page.getByRole('button', { name: '创建审批路线' }).click()
  const save = page.getByRole('button', { name: '保存设置' })
  const name = page.getByRole('textbox', { name: '路线名称' })
  await name.fill('专项审批')
  const assign = page.getByRole('button', { name: '用户指派' })
  await assign.click()
  await save.click()
  await expect(page.getByLabel('第 1 级名称', { exact: true })).toBeFocused()
  expect(settings.version).toBe(1)
  for (const [i, user] of ['复核人员', '终审人员'].entries()) {
    await page.getByLabel(`第 ${i + 1} 级名称`, { exact: true }).fill(`专项审批 ${i + 1}`)
    await page.getByRole('combobox', { name: `第 ${i + 1} 级审批人` }).click()
    await page.getByRole('option', { name: user }).click()
  }
  await page.getByRole('button', { name: '设为全局默认' }).click()
  await assign.click()
  const ownerRow = page.getByRole('list', { name: '用户审批路线' }).getByRole('button', { name: /负责销售/ })
  const userRoute = page.getByRole('combobox', { name: '负责销售的审批路线' })
  for (const label of ['专项审批', '标准审批']) {
    await ownerRow.click()
    await userRoute.click()
    await page.getByRole('option', { name: label, exact: true }).click()
  }
  await save.click()
  await expect(page.getByText('审批设置已保存')).toBeVisible()
  await expect(save).toBeDisabled()
  await expect.poll(() => settings.version).toBe(2)
  expect(settings.routes).toHaveLength(2)
  expect(settings.defaultRouteId).toBe(settings.routes[1].id)
  expect(settings.assignments).toEqual([{ userId: 'owner', routeId: 'standard' }])
  const quote = `/projects/${project.id}?view=quote`
  const preview = page.getByRole('region', { name: '审批预览' })
  await page.goto(quote)
  await expect(preview).toContainText('标准审批')
  await expect(preview).toContainText('用户指定')
  await page.goto('/projects/settings')
  await assign.click()
  await ownerRow.click()
  await expect(userRoute).toHaveValue('标准审批')
  await userRoute.click()
  await page.getByRole('option', { name: '跟随全局默认' }).click()
  await save.click()
  await expect(page.getByText('审批设置已保存')).toBeVisible()
  await expect.poll(() => settings.version).toBe(3)
  expect(settings.assignments).toEqual([])
  await page.goto(quote)
  await expect(preview).toContainText('专项审批')
  await expect(preview).toContainText('全局默认')
})

test('readonly-settings', { tag: '@普通审批人可查看层级和审批人但无修改入口' }, async ({ page }) => {
  await setup(page, 'reviewer')
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto('/projects/settings')
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await expect(page.getByText('初审', { exact: true })).toBeVisible()
  await expect(page.getByText('初审人员', { exact: true })).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /上移|下移|删除第|插入|添加一级|保存设置|创建审批路线|用户指派|设为全局默认|删除路线/ })).toHaveCount(0)
})
