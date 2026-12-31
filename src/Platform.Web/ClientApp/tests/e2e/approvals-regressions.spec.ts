import { expect, test, type Page } from '@playwright/test'
import { read, utils, write } from 'xlsx'
import type {
  ApprovalConfiguration,
  ProjectDetail,
  ProjectMetadata,
  ProjectQuote,
  ProjectSalesOrder,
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
const line: ProjectQuote['lines'][number] = { groupKey: 1, category: 'service', amount: 120.5, product: '服务包', name: '实施服务', quantity: 1, specification: '', unit: '项',
  costPrice: 50, unitPrice: 120.5, taxRate: '', remark: '' }
const date = '2026-12-10'
const timestamp = Date.parse(date)

function standardSettings(levels = steps, version = 1, allowSelfApproval = false): ApprovalConfiguration {
  return { version, routes: [{ id: 'standard', name: '标准审批', allowSelfApproval, steps: levels }], defaultRouteId: 'standard', assignments: [] }
}

function quoteIdentity(number: number) {
  return { id: `01900000-0000-7000-8001-${String(number).padStart(12, '0')}`, code: `BJ${String(number).padStart(4, '0')}` }
}

function draftQuote(number: number): ProjectQuote {
  return {
    ...quoteIdentity(number), status: 'draft', lines: [{ ...line }], note: '', total: line.unitPrice,
    partners: [], winningTier: 0, companyRoles: [], costTotal: line.costPrice, pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 1, cloud: 1, service: 0.5 } },
    projectName: '', customerName: '', submittedBy: null, submittedByName: '', submittedAt: null,
    withdrawnBy: null, withdrawnByName: '', withdrawnAt: null, steps: [], approvalRouteId: null, approvalRouteName: null,
  }
}

function projectFixture(): ProjectDetail {
  return {
    id: '01900000-0000-7000-8000-000000000021', code: 'XM21', name: '末页报价项目', stage: 4, result: 'open', opportunityAmount: 50000, estimatedGrossProfit: 10000,
    projectStatus: 'sprint', isImportant: false, isLowRisk: false, projectType: 'initialContact', expectedSigningDate: date,
    stagePath: [1, 2, 3, 4, 5, 6], allowedProjectTypes: ['initialContact', 'other'],
    createdAt: timestamp, updatedAt: timestamp, ownerId: 'owner', ownerName: users[0].name,
    customerId: 'customer', customerName: '报价测试客户', contacts: [{ id: 'contact', name: '客户代表' }], contactsUnknown: false, channels: null,
    completedDate: null, version: 1, stageReady: false, canComplete: false, salesOrders: [],
    content: { requirement: '', budget: '', stages: {}, quotes: [draftQuote(1)],
      followUps: [], events: [], completedBy: null },
  }
}

function submitQuote(project: ProjectDetail, quote = project.content.quotes[0]) {
  quote.status = 'pending'
  quote.projectName = project.name
  quote.customerName = project.customerName
  quote.submittedBy = project.ownerId
  quote.submittedByName = project.ownerName
  quote.submittedAt = timestamp
  quote.approvalRouteId = 'standard'
  quote.approvalRouteName = '标准审批'
  quote.steps = steps.map((step, index) => ({
    ...step, userName: users[index + 1].name, status: index ? 'waiting' : 'pending', opinion: '', decidedAt: null,
  }))
  return quote
}

function approveFirstStep(quote: ProjectQuote) {
  Object.assign(quote.steps[0], { status: 'approved', decidedAt: timestamp })
  quote.steps[1].status = 'pending'
}

function approveQuote(quote: ProjectQuote) {
  quote.status = 'approved'
  for (const step of quote.steps) Object.assign(step, { status: 'approved', decidedAt: timestamp })
}

function rejectQuote(quote: ProjectQuote) {
  quote.status = 'rejected'
  Object.assign(quote.steps[0], { status: 'rejected', opinion: '请补充说明', decidedAt: timestamp })
  quote.steps[1].status = 'skipped'
}

function withdrawQuote(quote: ProjectQuote) {
  quote.status = 'withdrawn'
  quote.withdrawnBy = quote.submittedBy
  quote.withdrawnByName = quote.submittedByName
  quote.withdrawnAt = timestamp + 60000
  for (const step of quote.steps) {
    if (step.status === 'pending' || step.status === 'waiting') step.status = 'skipped'
  }
}

function quoteList(page: Page) {
  return page.getByRole('table', { name: '报价单列表', exact: true })
}

function quoteRow(page: Page, quote: ProjectQuote) {
  return quoteList(page).getByRole('row').filter({ has: page.getByRole('link', { name: `查看报价单 ${quote.code}`, exact: true }) })
}

function quotePaper(page: Page) {
  return page.getByRole('region', { name: '报价单', exact: true })
}

async function expectGrossProfit(page: Page) {
  const profit = page.getByRole('group', { name: '项目毛利' })
  await expect(profit).toContainText(/毛利金额\s*[¥￥]70\.50/)
  await expect(profit).toContainText(/毛利率\s*58\.51%/)
}

async function expectQuote(page: Page, quote: Pick<ProjectQuote, 'id' | 'code'>, status?: string) {
  await expect(page).toHaveURL(url => url.searchParams.get('view') === 'quote' && url.searchParams.get('quoteId') === quote.id)
  const paper = quotePaper(page)
  await expect(paper.getByRole('heading', { level: 1 })).toHaveText(`报价单 ${quote.code}`)
  if (status) await expect(paper.getByText(status, { exact: true })).toBeVisible()
}

async function openQuote(page: Page, quote: ProjectQuote) {
  await quoteRow(page, quote).getByRole('link').click()
  await expectQuote(page, quote)
}

async function backToQuotes(page: Page) {
  await quotePaper(page).getByRole('link', { name: '返回报价单列表' }).click()
  await expect(quoteList(page)).toBeVisible()
}

async function expectSubmitted(page: Page) {
  await expect(page.getByRole('heading', { name: '审批轨迹' })).toBeVisible()
  await expect(page.getByRole('button', { name: /编辑报价|导入合同清单|删除报价|保存报价|提交审批|重新提交/ })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: /行销售单价|行采购单价|原厂折扣率|目标毛利率/ })).toHaveCount(0)
}

async function mockQuoteAction(page: Page, project: ProjectDetail, method: 'POST' | 'PUT' | 'DELETE', suffix: string, update: () => void, body = {}) {
  await page.route(`**${api}/${project.id}/quotes${suffix}`, (route) => {
    expect(route.request().method()).toBe(method)
    expect(route.request().headers()['x-csrf-token']).toBe('approval-test')
    expect(route.request().postDataJSON()).toEqual({ version: project.version, ...body })
    update()
    project.version++
    return route.fulfill({ json: project })
  }, { times: 1 })
}

async function setup(page: Page, userId: string, isAdmin = false) {
  await loginAdmin(page)
  const metadata: ProjectMetadata = {
    stageLayout: 'horizontal',
    userId, isAdmin, canApprove: userId === 'reviewer' || isAdmin, canReadChannels: isAdmin, requestToken: 'approval-test', users,
    stages: [
      { number: 1, name: '需求识别', fields: [], tasks: ['确认需求'] },
      { number: 2, name: '价值认可', fields: [], tasks: [] },
      { number: 3, name: '推动立项', fields: [], tasks: [] },
      { number: 4, name: '引导采购', fields: [], tasks: [] },
      { number: 5, name: '制定投标策略', fields: ['投标策略'], tasks: [] },
      { number: 6, name: '项目完结', fields: ['项目结果'], tasks: [] },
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
  const quote = submitQuote(project)
  project.content.quotes.push(draftQuote(2))
  await page.goto(`/projects/${project.id}`)
  await expect(page.getByLabel('项目基本信息')).toContainText(project.code)
  await expect(page.getByRole('heading', { name: '引导采购' })).toBeVisible()
  await expect(page.getByRole('group', { name: '报价单', exact: true }).getByText('审批中', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toBeDisabled()
  await expectCenteredRow(page.getByRole('button', { name: '刷新项目' }), page.getByRole('button', { name: '编辑项目资料' }))
  await page.getByRole('tab', { name: '报价单' }).click()
  await openQuote(page, quote)
  await expectSubmitted(page)
  await expect(page.getByRole('button', { name: /^(驳回|通过)$/ })).toHaveCount(0)
})

test('short-procurement', { tag: '@简化流程第二步等待审批，通过后进入完结，赢单须关联订单但金额不必与报价一致' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  project.projectType = 'renewal'
  project.stagePath = [1, 4, 6]
  project.allowedProjectTypes = ['under100k', 'renewal']
  const quote = submitQuote(project)
  project.content.quotes.push(draftQuote(2))
  await page.goto(`/projects/${project.id}`)
  const close = page.getByRole('button', { name: '进入项目完结' })
  await expect(close).toBeDisabled()
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toHaveCount(0)
  await expect(page.getByText('报价审批通过后可进入项目完结')).toBeVisible()
  await expect(page.getByRole('group', { name: '项目毛利' })).toHaveCount(0)
  approveQuote(quote)
  project.stageReady = true
  project.version++
  await page.getByRole('button', { name: '刷新项目' }).click()
  await expect(close).toBeEnabled()
  await expectGrossProfit(page)
  await page.route(`**${api}/${project.id}/advance`, (route) => {
    project.stage = 6
    project.stageReady = false
    project.version++
    return route.fulfill({ json: project })
  })
  const order: ProjectSalesOrder = { id: 'sale', number: 'SO-040', name: '增值服务', projectName: null, orderDate: '2026-11-30',
    amount: '999.8765432109876543210', currency: 'CNY', status: '已审核' }
  await page.route(`**${api}/${project.id}/sales-order-options`, route => route.fulfill({ json: [order] }))
  await close.click()
  await expect(page.getByRole('heading', { name: '项目完结' })).toBeVisible()
  await page.getByRole('radio', { name: '赢单' }).check()
  await expect(page.getByLabel('实际签约金额')).toHaveCount(0)
  await expect(page.getByRole('group', { name: '项目完结确认事项' })).toHaveCount(0)
  const save = page.getByRole('button', { name: '保存阶段' })
  const confirm = page.getByRole('button', { name: '确认完结' })
  await expect(save).toBeDisabled()
  await page.getByRole('combobox', { name: /关联销售订单/ }).click()
  await page.getByRole('option', { name: /SO-040/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('table', { name: '销售订单明细' })).toContainText('999.8765432109876543210 CNY')
  await expect(save).toBeEnabled()
  await expect(confirm).toBeDisabled()
  await page.route(`**${api}/${project.id}/stage`, route => {
    const saved = { fields: { 项目结果: 'won' }, completedTasks: [], salesOrderIds: [order.id] }
    expect(route.request().method()).toBe('PUT')
    expect(route.request().postDataJSON()).toEqual({ version: project.version, stage: 6, ...saved })
    project.content.stages[6] = saved
    project.salesOrders = [order]
    project.stageReady = project.canComplete = true
    project.version++
    return route.fulfill({ json: project })
  })
  await save.click()
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect(page.getByRole('dialog', { name: '确认完结' })).toContainText('SO-040')
})

test('procurement-gate', { tag: '@审批通过后单独推进，投标策略阶段仍可编辑报价，回退不生成新单' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const quote = submitQuote(project)
  approveQuote(quote)
  const draft = draftQuote(2)
  draft.total = draft.lines[0].amount = draft.lines[0].unitPrice = 200
  project.content.quotes.push(draft)
  project.stageReady = true
  await page.route(`**${api}/${project.id}/advance`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ version: project.version })
    project.stage = 5
    project.stageReady = false
    project.version++
    return route.fulfill({ json: project })
  })
  await page.route(`**${api}/${project.id}/rollback`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ version: project.version, targetStage: 4 })
    project.stage = 4
    project.stageReady = true
    project.version++
    return route.fulfill({ json: project })
  })
  await page.goto(`/projects/${project.id}`)
  const quoteSummary = page.getByRole('group', { name: '报价单', exact: true })
  await expect(quoteSummary.getByText('已通过', { exact: true })).toBeVisible()
  await expect(quoteSummary.getByText(quote.code, { exact: true })).toBeVisible()
  await expectGrossProfit(page)
  await page.getByRole('button', { name: '查看报价' }).click()
  await expectQuote(page, quote, '已通过')
  await backToQuotes(page)
  await page.getByRole('tab', { name: '项目进展' }).click()
  await page.getByRole('button', { name: '进入下一阶段' }).click()
  await expect(page.getByRole('heading', { name: '制定投标策略' })).toBeVisible()
  await expect(page.getByRole('button', { name: '进入项目完结' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /编制报价|查看报价/ })).toHaveCount(0)
  await expectGrossProfit(page)
  await page.getByRole('button', { name: /推动立项/ }).click()
  await expect(page.getByRole('group', { name: '项目毛利' })).toHaveCount(0)
  await page.getByRole('tab', { name: '报价单' }).click()
  await openQuote(page, quote)
  await expectSubmitted(page)
  await backToQuotes(page)
  await openQuote(page, draft)
  await expect(page.getByRole('button', { name: '保存报价' })).toBeEnabled()
  await expect(page.getByRole('button', { name: '提交审批', disabled: false })).toHaveCount(0)
  await backToQuotes(page)
  await page.getByRole('tab', { name: '项目进展' }).click()
  await page.getByRole('button', { name: '回退项目阶段' }).click()
  const dialog = page.getByRole('dialog', { name: '回退项目阶段' })
  await expect(dialog.getByRole('combobox', { name: '退回到' })).toHaveValue('引导采购')
  await expect(dialog).not.toContainText('并生成新')
  await dialog.getByRole('button', { name: '确认回退' }).click()
  await expect(page.getByRole('heading', { name: '引导采购' })).toBeVisible()
  await expect(quoteSummary.getByText('已通过', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '报价单' }).click()
  await expect(quoteList(page).getByRole('link')).toHaveCount(2)
  await expect(quoteRow(page, quote)).toContainText('已通过')
  await expect(quoteRow(page, quote)).toContainText('已生效')
  await expect(quoteRow(page, draft)).toContainText('编制中')
})

test('review-comments', { tag: '@评审页长客户名和环节名可折行；驳回时定位意见，原单只读并保留意见和跳过的环节' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  project.customerName = 'Customer'.repeat(20)
  const quote = submitQuote(project)
  quote.steps[1].label = '跨部门联合报价终审'.repeat(8)
  project.content.quotes.push(draftQuote(2))
  await page.setViewportSize({ width: desktopMinWidth, height: 600 })
  const url = `/projects/${project.id}?view=quote&quoteId=${quote.id}`
  let writes = 0
  await page.route(`**${api}/${project.id}/quotes/${quote.id}/decision`, (route) => {
    writes++
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ version: 1, step: 0, approve: false, opinion: '请补充说明' })
    rejectQuote(quote)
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
  await page.goto(url)
  await expectSubmitted(page)
  await expect(page.getByText('请补充说明')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: quote.steps[1].label })).toContainText(/未执行|已跳过/)
  await expect(reject).toHaveCount(0)
})

test('import-quote', { tag: '@导入采购单价后独立填写原厂折扣率，不反算原价或改变销售报价、毛利和合同链' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  const quote = project.content.quotes[0]
  await page.route('**/api/channels/options', route => route.fulfill({ json: [
    { id: '01900000-0000-7000-8001-000000000011', fullName: '渠道甲' },
    { id: '01900000-0000-7000-8001-000000000012', fullName: '渠道乙' },
  ] }))
  const sheet = utils.aoa_to_sheet([
    ['项目', '名称', '产品说明', '数量', '单位', '单价（元）', '小计（元）', '适用税率（%）', '备注'],
    ['1', '设备 A-1'], ['1.1', '主机', '硬件', 2, '台', 80, 160, '13%'], ['1.2', '网络服务费', '升级', 1, '年', 40, 40, '6%'],
  ])
  const file = { name: '05_合同产品清单.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: write(utils.book_new(sheet, '合同模板清单导出'), { type: 'buffer', bookType: 'xlsx' }) }
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${quote.id}`)
  const open = page.getByRole('button', { name: '导入合同清单' })
  const dialog = page.getByRole('dialog', { name: '导入合同清单' })
  const input = dialog.locator('input[type=file]')
  const replace = dialog.getByRole('button', { name: '确认替换明细' })
  await open.click()
  await input.setInputFiles(file)
  await expect(dialog.getByRole('table')).toContainText('网络服务费')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.getByLabel('第 1 行物料名称')).toHaveValue(line.name)
  await page.getByLabel('产品配置说明', { exact: true }).fill('保留说明')
  await page.getByLabel('服务原厂折扣率', { exact: true }).fill('0.7')
  await open.click()
  await input.setInputFiles({ ...file, buffer: Buffer.from('invalid') })
  await expect(dialog).toContainText('无法读取合同清单')
  await expect(replace).toBeDisabled()
  await input.setInputFiles(file)
  await expect(dialog).toContainText('200.00')
  await replace.click()
  await expect(page.getByLabel('第 1 组产品名称')).toHaveValue('设备 A-1')
  await expect(page.getByLabel('第 2 行物料名称')).toHaveValue('网络服务费')
  await expect(page.getByLabel('产品配置说明', { exact: true })).toHaveValue('保留说明')
  await expect(page.getByText(/还有 1 组产品未选择分类/)).toBeVisible()
  await page.getByRole('combobox', { name: '第 1 组产品分类', exact: true }).click()
  await page.getByRole('option', { name: '网关产品', exact: true }).click()
  const gateway = page.getByLabel('网关产品原厂折扣率')
  await expect(gateway).toHaveValue('1')
  await gateway.fill('80')
  await expect(gateway).toHaveAttribute('aria-invalid', 'true')
  await gateway.fill('0.2')
  await expect(quotePaper(page)).not.toContainText('原厂原价')
  const sale = page.getByLabel('第 1 行销售单价')
  await expect(sale).toHaveValue('')
  await page.getByLabel('网关产品目标毛利率').fill('20')
  await page.getByRole('button', { name: '网关产品 · 计算报价' }).click()
  await expect(sale).toHaveValue('100')
  await expect(quotePaper(page).locator('output')).toHaveText(/250\.00$/)
  await gateway.fill('0.5')
  await expect(sale).toHaveValue('100')
  await expect(page.getByLabel('第 1 行采购单价')).toHaveValue('80.00')
  await expect(quotePaper(page).locator('output')).toHaveText(/250\.00$/)
  const modes = page.getByRole('radiogroup', { name: '计价方式' })
  await modes.getByText('按分类总价', { exact: true }).click()
  await page.getByLabel('网关产品分类报价').fill('251.23')
  await expect(quotePaper(page).locator('output')).toHaveText(/251\.23$/)
  await modes.getByText('按整单总价', { exact: true }).click()
  await expect(gateway).toHaveValue('0.5')
  await page.getByLabel('整单含税总价').fill('250')
  await expect(quotePaper(page).locator('output')).toHaveText(/250\.00$/)
  const chain = page.getByRole('table', { name: '利润分配' })
  await expect(chain.getByRole('radio', { name: '我司出货 · 中标方' })).toBeChecked()
  await page.getByRole('button', { name: '新增渠道' }).click()
  const reseller = chain.getByRole('combobox', { name: '与客户签约 · 渠道', exact: true })
  await reseller.fill('甲')
  await page.getByRole('option', { name: '渠道甲' }).click()
  await expect(reseller).toHaveValue('渠道甲')
  await chain.getByLabel('与客户签约 · 角色分工').click()
  for (const role of ['实施交付', '中标投标']) await page.getByRole('option', { name: role }).click()
  await page.keyboard.press('Escape')
  await chain.getByRole('radio', { name: '与客户签约 · 中标方' }).check()
  await expect(chain.getByRole('radio', { checked: true })).toHaveCount(1)
  await chain.getByLabel('与客户签约 · 成交金额').fill('400')
  await expect(chain.getByLabel('与客户签约 · 毛利率')).toHaveValue('37.50')
  await chain.getByLabel('与客户签约 · 毛利金额').fill('50')
  await expect(chain.getByLabel('与客户签约 · 成交金额')).toHaveValue('300.00')
  await chain.getByLabel('与客户签约 · 毛利率').fill('20')
  await expect(chain.getByLabel('与客户签约 · 成交金额')).toHaveValue('312.50')
  await page.getByRole('button', { name: '提交审批' }).click()
  await expect(page.getByRole('dialog', { name: '提交报价审批？' })).toContainText('250.00')
})

test('export-quote', { tag: '@按原九列清单导出我司含税报价，保留未保存修改，不使用下游价格' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  const quote = project.content.quotes[0]
  quote.partners = [{ channelId: 'a', name: '渠道甲', amount: 160, roles: ['过单垫资'] },
    { channelId: 'b', name: '渠道乙', amount: 200, roles: ['实施交付'] }]
  quote.winningTier = 2
  await page.route('**/api/channels/options', route => route.fulfill({ json: quote.partners.map(p => ({ id: p.channelId, fullName: p.name })) }))
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${quote.id}`)
  const price = page.getByLabel('第 1 行销售单价')
  await price.fill('135.51')
  await page.getByRole('button', { name: '导出报价单' }).click()
  const dialog = page.getByRole('dialog', { name: '导出报价单' })
  await expect(dialog).toContainText('05_合同产品清单.xlsx')
  await expect(dialog).not.toContainText('报价对象')
  await expect(dialog).toContainText('包含未保存的修改')
  const original = (quantity: number) => {
    const sheet = utils.aoa_to_sheet([
      ['项目', '名称', '产品说明', '数量', '单位', '单价（元）', '小计（元）', '适用税率（%）', '备注'],
      ['1', line.product], ['1.1', line.name, line.specification, quantity, line.unit, 50, 50 * quantity, line.taxRate, '原有备注'],
      ['1.2', '原清单服务说明'],
    ])
    sheet['!merges'] = ['B2:H2', 'B4:E4'].map(ref => utils.decode_range(ref))
    sheet['!rows'] = [{}, {}, { hpt: 60 }, { hpt: 30 }]
    return { name: '05_合同产品清单.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: write(utils.book_new(sheet, '合同模板清单导出'), { type: 'buffer', bookType: 'xlsx' }) }
  }
  const input = dialog.locator('input[type=file]')
  await input.setInputFiles(original(2))
  await expect(dialog.getByRole('alert')).toContainText('不一致')
  await expect(dialog.getByRole('button', { name: '下载 Excel' })).toBeDisabled()
  await input.setInputFiles(original(1))
  const table = dialog.getByRole('table')
  await expect(table.getByText('原清单服务说明')).toHaveAttribute('colspan', '4')
  await expect(table.getByText('原有备注')).toBeVisible()
  await expect(table.locator('tbody tr').nth(1)).toHaveCSS('height', '80px')
  await expect(table.locator('tbody tr').nth(1).getByRole('cell').nth(5)).toHaveText('135.51')
  const pending = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '下载 Excel' }).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('05_合同产品清单.xlsx')
  const parts: Buffer[] = []
  for await (const chunk of await download.createReadStream()) parts.push(chunk)
  const book = read(Buffer.concat(parts), { type: 'buffer' })
  const sheet = book.Sheets['合同模板清单导出']
  expect(sheet.A1.v).toBe('项目')
  expect(sheet.I1.v).toBe('备注')
  expect(sheet.F3.v).toBe(135.51)
  expect(sheet.G3.v).toBe(135.51)
  expect(sheet.I3.v).toBe('原有备注')
  expect(sheet.B4.v).toBe('原清单服务说明')
  expect(sheet.A6.v).toBe('小写合计： ￥135.51')
  expect(JSON.stringify(utils.sheet_to_json(sheet, { header: 1 }))).not.toMatch(/渠道甲|渠道乙|采购成本|折扣|毛利|过单垫资/)
  await expect(dialog).toHaveCount(0)
  await expect(price).toHaveValue('135.51')
  await expect(page.getByRole('button', { name: '撤销更改' })).toBeVisible()
})

test('quote-channel-reference', { tag: '@合同链从渠道档案重选失效引用，排除其他层已选项，保存只提交编号' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  const quote = project.content.quotes[0]
  const directory = [{ id: 'a', fullName: '渠道甲新全称' }, { id: 'b', fullName: '渠道乙' }]
  quote.partners = [
    { channelId: 'a', name: '渠道甲旧全称', roles: ['过单垫资'], amount: 130 },
    { channelId: 'removed', name: '旧渠道', roles: ['实施交付'], amount: 155 },
  ]
  quote.winningTier = 2
  await page.route('**/api/channels/options', route => route.fulfill({ json: directory }))
  await page.route(`**${api}/${project.id}/quotes/${quote.id}`, route => {
    const { partners, winningTier } = route.request().postDataJSON()
    expect(winningTier).toBe(2)
    expect(partners).toEqual([
      { channelId: 'a', amount: 130, roles: ['过单垫资'] }, { channelId: 'b', amount: 155, roles: ['实施交付'] },
    ])
    quote.partners = quote.partners.map((item, i) => ({ ...item, channelId: directory[i].id, name: directory[i].fullName }))
    project.version++
    return route.fulfill({ json: project })
  })
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${quote.id}`)
  const chain = page.getByRole('table', { name: '利润分配' })
  await expect(chain.getByText('渠道已失效，请重新选择或移除此行')).toBeVisible()
  await expect(chain.getByRole('combobox', { name: '二级渠道 · 渠道', exact: true })).toHaveValue('渠道甲新全称')
  const end = chain.getByRole('combobox', { name: '与客户签约 · 渠道', exact: true })
  await end.click()
  await expect(page.getByRole('option', { name: '渠道甲新全称' })).toHaveCount(0)
  await page.getByRole('option', { name: '渠道乙' }).click()
  await page.getByRole('button', { name: '保存报价' }).click()
  await expect(page.getByText('报价已保存', { exact: true })).toBeVisible()
  await expect(end).toHaveValue('渠道乙')
})

test('unit-price-validation', { tag: '@报价漏填时定位到单价；没有历史阶段时仍可随正额报价保存并提交零元行' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const quote = project.content.quotes[0]
  quote.lines = [{ ...line, unitPrice: 100, amount: 100 }]
  quote.total = 100
  const other = draftQuote(2)
  project.content.quotes.push(other)
  const writes: string[] = []
  const path = `${api}/${project.id}/quotes/${quote.id}`
  await page.route(`**${path}`, (route) => {
    const request = route.request()
    const body = request.postDataJSON()
    writes.push(request.method())
    expect(request.method()).toBe('PUT')
    expect(request.headers()['x-csrf-token']).toBe('approval-test')
    expect(body).toEqual({ version: project.version, partners: [], winningTier: 0, companyRoles: [], pricing: quote.pricing,
      lines: [line, { ...line, name: '赠送服务', costPrice: 0, unitPrice: 0, amount: 0 }], note: '' })
    quote.lines = body.lines
    quote.total = line.unitPrice
    project.version++
    return route.fulfill({ json: project })
  })
  await page.route(`**${path}/submit`, (route) => {
    const request = route.request()
    writes.push(request.method())
    expect(request.method()).toBe('POST')
    expect(request.headers()['x-csrf-token']).toBe('approval-test')
    expect(request.postDataJSON()).toEqual({ version: project.version, approvalVersion: 1 })
    submitQuote(project, quote)
    project.version++
    return route.fulfill({ json: project })
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${quote.id}`)
  await expect(page.getByRole('button', { name: /编辑报价|退出编辑/ })).toHaveCount(0)
  const draftTotal = quotePaper(page).locator('output')
  await expect(draftTotal).toHaveAccessibleName('含税报价')
  await expect(draftTotal).toHaveText(/100\.00$/)
  await expect(page.getByText(/当前报价总额|已保存 · 第|含税报价总额/)).toHaveCount(0)
  await page.getByRole('button', { name: '添加物料' }).click()
  await page.getByLabel('第 2 行物料名称').fill('赠送服务')
  await page.getByLabel('第 2 行单位').fill('项')
  await page.getByLabel('第 2 行采购单价').fill('0')
  const prices = page.getByLabel(/行销售单价/)
  const price = prices.nth(1)
  await expect(price).toHaveValue('')
  await expect(draftTotal).toHaveText('—')
  await price.fill('15')
  await expect(draftTotal).toHaveText(/115\.00$/)
  await price.clear()
  await expect(draftTotal).toHaveText('—')
  const save = page.getByRole('button', { name: '保存报价', exact: true })
  const submit = page.getByRole('button', { name: '提交审批', exact: true })
  for (const button of [save, submit]) {
    await button.click()
    await expect(price).toBeFocused()
    await expect(price).toBeInViewport({ ratio: 0.95 })
    await expect(price).toHaveAccessibleDescription(/请填写销售单价/)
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
  await save.click()
  await expect(page.getByText('报价已保存', { exact: true })).toBeVisible()
  await expect(price).toBeEditable()
  await expect(draftTotal).toHaveText(/120\.50$/)
  await backToQuotes(page)
  await openQuote(page, other)
  await expect(page.getByLabel('第 2 行物料名称')).toHaveCount(0)
  await backToQuotes(page)
  await openQuote(page, quote)
  await expect(page.getByLabel('第 2 行物料名称')).toHaveValue('赠送服务')
  await expect(draftTotal).toHaveText(/120\.50$/)
  await expect(price).toHaveValue('0')
  await submit.click()
  const confirm = page.getByRole('dialog', { name: '提交报价审批？' })
  await expect(confirm).toContainText(quote.code)
  await expect(confirm).toContainText('120.50')
  await confirm.getByRole('button', { name: '确认提交' }).click()
  await expectSubmitted(page)
  await expectQuote(page, quote, '审批中')
  expect(writes).toEqual(['PUT', 'PUT', 'POST'])
})

test('route-recheck', { tag: '@审批设置在保存报价后变化时重新核对路线，不自动重新提交' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const settings = standardSettings()
  const submissions: number[] = []
  await page.route(`**${api}/approval-settings`, (route) => route.fulfill({ json: settings }))
  const path = `${api}/${project.id}/quotes/${project.content.quotes[0].id}`
  await page.route(`**${path}`, (route) => {
    expect(route.request().method()).toBe('PUT')
    project.version++
    return route.fulfill({ json: project })
  })
  await page.route(`**${path}/submit`, (route) => {
    expect(route.request().method()).toBe('POST')
    submissions.push(route.request().postDataJSON().approvalVersion)
    settings.version++
    settings.routes[0].name = '新审批路线'
    return route.fulfill({ status: 400, json: { code: 'approval_settings_changed' } })
  })
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${project.content.quotes[0].id}`)
  const submit = page.getByRole('button', { name: '提交审批', exact: true })
  await submit.click()
  await page.getByRole('dialog').getByRole('button', { name: '确认提交' }).click()
  await expect(page.getByText(/报价已保存，审批路线已更新/)).toBeVisible()
  await expect(page.getByRole('region', { name: '审批预览' })).toContainText('新审批路线')
  await expect(submit).toBeEnabled()
  expect(submissions).toEqual([1])
})

test('quote-list', { tag: '@报价单按创建倒序排列，点击整行进入详情，后退和显式返回均回到列表' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  project.content.quotes = Array.from({ length: 6 }, (_, i) => draftQuote(i + 1))
  const listUrl = `/projects/${project.id}?view=quote`
  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  await page.goto(listUrl)
  const rows = quoteList(page).getByRole('row').filter({ has: page.getByRole('cell') })
  await expect(rows).toHaveCount(project.content.quotes.length)
  for (const [index, quote] of project.content.quotes.slice().reverse().entries()) {
    const link = rows.nth(index).getByRole('link')
    await expect(link).toHaveAccessibleName(`查看报价单 ${quote.code}`)
    await expect(link).toHaveAttribute('href', `${listUrl}&quoteId=${quote.id}`)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const quote = project.content.quotes[2]
  const cell = quoteRow(page, quote).getByRole('cell').filter({ hasNot: page.getByRole('link') }).last()
  await cell.scrollIntoViewIfNeeded()
  const bounds = (await cell.boundingBox())!
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await expectQuote(page, quote, '编制中')
  await expect(page.getByRole('link', { name: '项目管理', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toHaveCount(0)
  await expect(page.getByRole('tablist', { name: '项目详情' })).toHaveCount(0)
  await expect(page.getByLabel('项目基本信息')).toHaveCount(0)
  await expect(quoteList(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(listUrl)
  await expect(page.getByRole('tab', { name: '报价单', selected: true })).toBeVisible()
  await expect(quoteRow(page, quote).getByRole('link')).toBeFocused()
  const search = page.getByPlaceholder('搜索单号、产品、状态或提交人')
  await search.fill(quote.code)
  await expect(rows).toHaveCount(1)
  await quoteRow(page, quote).getByRole('link').press('Enter')
  await expectQuote(page, quote)
  await expect(quotePaper(page).getByRole('link', { name: '返回报价单列表' })).toHaveAttribute('href', listUrl)
  await backToQuotes(page)
  await expect(page).toHaveURL(listUrl)
  await expect(search).toHaveValue(quote.code)
  await expect(rows).toHaveCount(1)
  await search.press('Escape')
  await expect(rows).toHaveCount(project.content.quotes.length)
})

test('missing-quote', { tag: '@不存在或无效的单据标识不得回退到其他报价单' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  project.content.quotes.push(draftQuote(2))
  for (const query of [`view=quote&quoteId=${quoteIdentity(7).id}`, 'view=quote&quoteId=bad&from=approvals']) {
    await page.goto(`/projects/${project.id}?${query}`)
    await expect(page.getByText('未找到指定报价单')).toBeVisible()
    await expect(page.getByRole('button', { name: /新建报价|保存报价|编辑报价|删除报价|复制报价|撤回报价|提交审批|通过|驳回/ })).toHaveCount(0)
    await expect(quotePaper(page).locator('output')).toHaveCount(0)
  }
})

test('quote-snapshot', { tag: '@驳回单保留提交快照，从列表打开编制中的报价显示当前资料且可编辑' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const quote = submitQuote(project)
  rejectQuote(quote)
  quote.lines = [{ ...line, unitPrice: 80, amount: 80 }]
  quote.total = 80
  quote.submittedByName = '提交时的销售姓名'
  project.name = '更名后的项目'
  project.customerName = '更名后的客户'
  const draft = draftQuote(2)
  project.content.quotes.push(draft)
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${quote.id}`)
  await expectSubmitted(page)
  const paper = quotePaper(page)
  for (const value of [quote.projectName, quote.customerName, quote.submittedByName]) await expect(paper).toContainText(value)
  await expectQuote(page, quote, '已驳回')
  await expect(paper.locator('output')).toHaveText(/80\.00/)
  await expect(page.getByLabel('目标毛利率')).toHaveCount(0)
  await expect(page.getByText(/120\.50/)).toBeHidden()
  await backToQuotes(page)
  await openQuote(page, draft)
  await expect(paper).toContainText(project.customerName)
  await expect(paper).not.toContainText(quote.customerName)
  await expect(paper.locator('output')).toHaveText(/120\.50/)
  await expect(page.getByText(/80\.00/)).toBeHidden()
  await expect(page.getByLabel('第 1 行销售单价')).toBeEditable()
  await expect(page.getByRole('button', { name: '编辑报价' })).toHaveCount(0)
  await backToQuotes(page)
  await page.getByRole('tab', { name: '操作记录' }).click()
  await expect(page.getByText(/120\.50/)).toHaveCount(0)
})

test('draft-management', { tag: '@引导采购前可新建及删除编制中的报价但不能提交，完结后报价只读' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  project.stage = 3
  const first = project.content.quotes[0]
  const created = { ...draftQuote(2), lines: [], total: 0, costTotal: 0 }
  await mockQuoteAction(page, project, 'POST', '', () => project.content.quotes.push(created), { kind: 'standard' })
  await mockQuoteAction(page, project, 'DELETE', `/${first.id}`, () => {
    project.content.quotes = project.content.quotes.filter(item => item.id !== first.id)
  })
  const listUrl = `/projects/${project.id}?view=quote`
  const create = page.getByRole('button', { name: '新建报价' })
  const remove = page.getByRole('button', { name: '删除报价' })
  await page.goto(listUrl)
  await expect(quoteRow(page, first)).toBeVisible()
  await expect(remove).toHaveCount(0)
  await create.click()
  await page.getByRole('menuitem', { name: '标准报价单' }).click()
  await expectQuote(page, created, '编制中')
  await expect(create).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新增产品' })).toBeEnabled()
  await expect(page.getByLabel('产品配置说明', { exact: true })).toHaveValue('')
  await backToQuotes(page)
  await openQuote(page, first)
  await expect(create).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复制报价' })).toBeEnabled()
  await expect(page.getByLabel('第 1 行物料名称')).toHaveValue(line.name)
  await expect(remove).toBeEnabled()
  await expect(page.getByRole('button', { name: '保存报价' })).toBeEnabled()
  await expect(page.getByRole('button', { name: '提交审批', disabled: false })).toHaveCount(0)
  await remove.click()
  await page.getByRole('dialog').getByRole('button', { name: '确认删除' }).click()
  await expect(page).toHaveURL(listUrl)
  await expect(quoteList(page).getByRole('link')).toHaveCount(1)
  await expect(quoteRow(page, created)).toContainText('编制中')
  const approved = submitQuote(project, draftQuote(3))
  approveQuote(approved)
  project.content.quotes.push(approved)
  project.stage = 7
  project.result = 'won'
  project.completedDate = date
  project.content.completedBy = project.ownerId
  project.content.stages[6] = { fields: { 项目结果: 'won' }, completedTasks: [] }
  project.version++
  await page.reload()
  await expect(quoteRow(page, approved)).toBeVisible()
  await expect(create).toHaveCount(0)
  await openQuote(page, created)
  await expect(quotePaper(page).getByText('编制中', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /新建报价|复制报价|编辑报价|保存报价|删除报价|提交审批/ })).toHaveCount(0)
})

test('simple-quote', { tag: '@简易报价按整单金额联动，未保存保护、按分保存提交及授权一级自审' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  const quote: ProjectQuote = { ...draftQuote(2), kind: 'simple', lines: [], total: project.opportunityAmount,
    costTotal: project.opportunityAmount - project.estimatedGrossProfit }
  const settings = standardSettings([{ label: '核准', userId: project.ownerId }])
  const route = { ...settings.routes[0], allowSelfApproval: true }
  await page.route(`**${api}/approval-settings`, request => request.fulfill({ json: { ...settings, routes: [route] } }))
  await mockQuoteAction(page, project, 'POST', '', () => project.content.quotes.push(quote), { kind: 'simple' })
  const amounts = { total: 0.03, costTotal: 0.01 }
  await mockQuoteAction(page, project, 'PUT', `/${quote.id}/simple`, () => Object.assign(quote, amounts), amounts)
  await mockQuoteAction(page, project, 'POST', `/${quote.id}/submit`, () => {
    submitQuote(project, quote)
    quote.allowSelfApproval = true
    quote.steps = [{ ...quote.steps[0], ...route.steps[0], userName: project.ownerName }]
  }, { approvalVersion: settings.version })
  await mockQuoteAction(page, project, 'POST', `/${quote.id}/decision`, () => approveQuote(quote), { step: 0, approve: true, opinion: '' })
  await page.goto(`/projects/${project.id}?view=quote`)
  await page.getByRole('button', { name: '新建报价' }).click()
  await page.getByRole('menuitem', { name: '简易报价单' }).click()
  await expectQuote(page, quote, '编制中')
  const paper = quotePaper(page)
  const total = paper.getByRole('textbox', { name: '出货价格' })
  const cost = paper.getByRole('textbox', { name: '拿货成本' })
  const profit = paper.getByRole('textbox', { name: '毛利金额' })
  const margin = paper.getByRole('textbox', { name: '毛利率' })
  await expect(total).toHaveValue('50000')
  await expect(cost).toHaveValue('40000')
  await expect(profit).toHaveValue('10000')
  await expect(margin).toHaveValue('20.00')
  await cost.clear()
  await page.getByRole('button', { name: '保存报价' }).click()
  await expect(cost).toBeFocused()
  await cost.fill('0')
  await expect(margin).toHaveValue('100.00')
  await profit.fill('-0.01')
  await expect(cost).toHaveValue('50000.01')
  await expect(page.getByRole('button', { name: '复制报价' })).toBeDisabled()
  await paper.getByRole('link', { name: '返回报价单列表' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(profit).toHaveValue('-0.01')
  await total.fill('0.03')
  await margin.fill('50')
  await margin.blur()
  await expect(margin).toHaveValue('66.67')
  await expect(cost).toHaveValue('0.01')
  await page.getByRole('button', { name: '提交审批' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认提交' }).click()
  await expectSubmitted(page)
  await expect(paper).toContainText('66.67%')
  await page.getByRole('button', { name: '通过', exact: true }).click()
  await page.getByRole('tab', { name: '报价单' }).click()
  const row = quoteRow(page, quote)
  for (const value of ['简易报价单', '0.01', '0.03', '已生效']) await expect(row).toContainText(value)
})

test('copy-quote', { tag: '@复制指定报价单仅预填明细、金额与说明，不展示来源、提交快照或审批记录' }, async ({ page }) => {
  const project = await setup(page, 'owner')
  const source = submitQuote(project)
  rejectQuote(source)
  source.lines = [{ ...line, name: '驻场支持', specification: '工作日', quantity: 3, unit: '天', unitPrice: 88.5, amount: 265.5 }]
  source.total = 265.5
  source.costTotal = 150
  source.note = '含差旅费用'
  source.approvalRouteName = '原单专属路线'
  source.submittedByName = '原单提交人'
  project.name = '新项目名称'
  project.customerName = '新客户名称'
  project.content.quotes.push(draftQuote(2))
  await mockQuoteAction(page, project, 'POST', `/${source.id}/copy`, () => {
    project.content.quotes.push({ ...draftQuote(3), lines: structuredClone(source.lines), total: source.total, costTotal: source.costTotal, note: source.note })
  })
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${source.id}`)
  await expect(page.getByText('请补充说明')).toBeVisible()
  await page.getByRole('button', { name: '复制报价' }).click()
  await expectQuote(page, quoteIdentity(3), '编制中')
  await expect(page.getByLabel('第 1 行物料名称')).toHaveValue('驻场支持')
  await page.getByRole('button', { name: '规格、税率、备注' }).click()
  await expect(page.getByLabel('第 1 行规格说明')).toHaveValue('工作日')
  await expect(page.getByLabel('第 1 行数量')).toHaveValue('3')
  await expect(page.getByLabel('第 1 行单位')).toHaveValue('天')
  await expect(page.getByLabel('第 1 行销售单价')).toHaveValue('88.5')
  await expect(page.getByLabel('产品配置说明', { exact: true })).toHaveValue(source.note)
  const paper = quotePaper(page)
  await expect(paper.locator('output')).toHaveText(/265\.50$/)
  await expect(paper).toContainText(project.customerName)
  await expect(page.getByRole('region', { name: '审批轨迹' })).toHaveCount(0)
  await expect(page.getByText(source.code, { exact: false })).toBeHidden()
  await expect(page.getByText(/复制自|来源|原单专属路线|原单提交人|请补充说明|报价测试客户|末页报价项目/)).toHaveCount(0)
  await backToQuotes(page)
  await openQuote(page, source)
  await expectSubmitted(page)
  await expect(page.getByText('请补充说明')).toBeVisible()
})

for (const status of ['pending', 'approved'] as const) {
  test(`withdraw-${status}`, { tag: `@${status === 'pending' ? '审批中' : '已通过'}的单据阻止其他报价提交，撤回后解锁并保留原审批轨迹` }, async ({ page }) => {
    const project = await setup(page, 'owner')
    const quote = submitQuote(project)
    if (status === 'approved') {
      approveQuote(quote)
      quote.steps[1].opinion = '终审确认'
      project.stageReady = true
    } else approveFirstStep(quote)
    quote.steps[0].opinion = '初审核价无误'
    const draft = draftQuote(2)
    project.content.quotes.push(draft)
    await mockQuoteAction(page, project, 'POST', `/${quote.id}/withdraw`, () => {
      withdrawQuote(quote)
      project.stageReady = false
    })
    await page.goto(`/projects/${project.id}?view=quote&quoteId=${draft.id}`)
    await expect(page.getByRole('region', { name: '审批预览' })).toContainText('标准审批')
    await expect(page.getByRole('button', { name: '保存报价' })).toBeEnabled()
    await expect(page.getByRole('button', { name: '提交审批', disabled: false })).toHaveCount(0)
    await backToQuotes(page)
    await openQuote(page, quote)
    await expectSubmitted(page)
    await expect(page.getByRole('button', { name: '复制报价' })).toBeEnabled()
    await page.getByRole('button', { name: '撤回报价' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认撤回' }).click()
    await expectQuote(page, quote, '已撤回')
    await expectSubmitted(page)
    await expect(page.getByRole('button', { name: '撤回报价' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '复制报价' })).toBeEnabled()
    const history = page.getByRole('region', { name: '审批轨迹' })
    await expect(history).toContainText('标准审批')
    await expect(history.getByRole('listitem').filter({ hasText: '初审人员' })).toContainText('初审核价无误')
    await expect(history.getByRole('listitem').filter({ hasText: '终审人员' })).toContainText(status === 'approved' ? '终审确认' : /未执行|已跳过/)
    await backToQuotes(page)
    await page.getByRole('tab', { name: '项目进展' }).click()
    await expect(page.getByRole('heading', { name: '引导采购' })).toBeVisible()
    await expect(page.getByRole('group', { name: '项目毛利' })).toHaveCount(0)
    await page.getByRole('tab', { name: '报价单' }).click()
    await openQuote(page, draft)
    await expect(page.getByRole('button', { name: '提交审批' })).toBeEnabled()
  })
}

test('withdraw-access', { tag: '@管理员兼项目负责人不是原提交人时也不能撤回已通过报价' }, async ({ page }) => {
  const project = await setup(page, 'owner', true)
  const quote = submitQuote(project)
  approveQuote(quote)
  quote.submittedBy = users[3].id
  quote.submittedByName = users[3].name
  project.stageReady = true
  await page.goto(`/projects/${project.id}?view=quote&quoteId=${quote.id}`)
  await expectSubmitted(page)
  await expect(quotePaper(page)).toContainText(quote.submittedByName)
  await expect(page.getByRole('button', { name: '撤回报价' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复制报价' })).toBeEnabled()
})

test('decision-status', { tag: '@已处理行与报价单区分本人决定和整单状态，点击末列直达同一项目的指定单据' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  const other = { ...projectFixture(), id: '01900000-0000-7000-8000-000000000022', name: '另一审批项目', code: 'XM22' }
  await page.route(`**${api}/${other.id}`, (route) => route.fulfill({ json: other }))
  const cases = [
    ['approved', 'rejected', '通过', '已驳回'],
    ['approved', 'approved', '通过', '已通过'],
    ['rejected', 'rejected', '驳回', '已驳回'],
    ['approved', 'withdrawn', '通过', '已撤回'],
    ['approved', 'pending', '通过', '审批中'],
  ] as const
  project.content.quotes = []
  other.content.quotes = []
  const items = cases.map(([decision, status], index) => {
    const target = status === 'approved' ? other : project
    const quote = submitQuote(target, draftQuote(index + 1))
    if (decision === 'rejected') rejectQuote(quote)
    else {
      approveFirstStep(quote)
      if (status === 'withdrawn') withdrawQuote(quote)
      else if (status !== 'pending') {
        quote.status = status
        Object.assign(quote.steps[1], { status, decidedAt: timestamp, opinion: status === 'rejected' ? '终审驳回' : '' })
      }
    }
    target.content.quotes.push(quote)
    return { id: target.id, name: target.name, code: target.code, version: target.version, quote }
  })
  project.content.quotes.push(draftQuote(6))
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
    const trigger = page.getByRole('link', { name: `查看 ${name} ${quote.code}`, exact: true })
    const row = inbox.getByRole('row').filter({ has: trigger })
    await expect(row.getByRole('cell')).toHaveCount(6)
    await expect(row.getByText(`我已${mine}`, { exact: true })).toBeVisible()
    await expect(row.getByText(overall, { exact: true })).toBeVisible()
    await expect(trigger).toHaveAttribute('href', `/projects/${id}?view=quote&quoteId=${quote.id}&from=approvals&handled=true`)
    const bounds = (await row.boundingBox())!
    await row.click({ position: { x: bounds.width - 8, y: bounds.height / 2 } })
    await expectQuote(page, quote, overall)
    await expect(quotePaper(page)).toContainText(name)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expectSubmitted(page)
    const mineStep = page.getByRole('region', { name: '审批轨迹' }).getByRole('listitem').filter({ hasText: '初审人员（我）' })
    await expect(mineStep.getByText(`已${mine}`, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /^(通过|驳回)$/ })).toHaveCount(0)
    const back = quotePaper(page).getByRole('link', { name: '返回报价审批' })
    await expect(back).toHaveAttribute('href', '/projects/approvals?handled=true')
    await back.click()
    await expect(trigger).toBeFocused()
  }
})

test('return-position', { tag: '@已办第二页显式返回和后退均恢复滚动，刷新和直达仅使用有效审批来源参数' }, async ({ page }) => {
  const project = await setup(page, 'reviewer')
  project.content.quotes = Array.from({ length: 40 }, (_, index) => {
    const quote = submitQuote(project, draftQuote(index + 1))
    rejectQuote(quote)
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
  const quote = project.content.quotes[9]
  const detail = `/projects/${project.id}?view=quote&quoteId=${quote.id}&from=approvals&handled=true&page=2`
  await page.goto(inbox)
  const trigger = page.getByRole('link', { name: `查看 ${project.name} ${quote.code}`, exact: true })
  const back = quotePaper(page).getByRole('link', { name: '返回报价审批' })
  await expect(trigger).toHaveAttribute('href', detail)
  await trigger.evaluate((node) => node.scrollIntoView({ block: 'center' }))
  const top = await page.evaluate(() => scrollY)
  expect(top).toBeGreaterThan(0)
  for (const explicit of [true, false]) {
    await trigger.press('Enter')
    await expectQuote(page, quote, '已驳回')
    await expectSubmitted(page)
    await expect(page.getByRole('tablist', { name: '项目详情' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '返回报价单列表' })).toHaveCount(0)
    await expect(back).toHaveAttribute('href', inbox)
    if (explicit) await back.click()
    else await page.goBack()
    await expect(page).toHaveURL(inbox)
    await expect(trigger).toBeFocused()
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(top, 0)
  }
  await trigger.click()
  await expectQuote(page, quote, '已驳回')
  await page.reload()
  await expectQuote(page, quote, '已驳回')
  await expect(back).toHaveAttribute('href', inbox)
  await page.goto(`${detail}&returnTo=https://example.org/`)
  await expectQuote(page, quote, '已驳回')
  await expect(back).toHaveAttribute('href', inbox)
  await back.click()
  await expect(page).toHaveURL(inbox)
  await expect(trigger).toBeVisible()
  await expect(page.getByRole('region', { name: '审批记录' })).toHaveAttribute('aria-busy', 'false')
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.goto(detail.replace('page=2', 'page=100001'))
  await expectQuote(page, quote, '已驳回')
  await expect(back).toHaveAttribute('href', '/projects/approvals?handled=true')
})

async function mockPending(page: Page, project: ProjectDetail, getTotal: (pageNumber: number) => number) {
  const quote = structuredClone(submitQuote(project))
  project.content.quotes.push(draftQuote(2))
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
      const name = n === 21 ? project.name : `待审批项目 ${n}`
      return {
        id: n === 21 ? project.id : `project-${n}`, name, code: `XM${n}`, version: 1,
        quote: n === 21 ? quote : { ...quote, ...quoteIdentity(100 + n), projectName: name },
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
  const tabs = page.getByRole('tablist', { name: '项目管理' })
  const selected = tabs.getByRole('tab', { selected: true })
  try {
    await expect(page.locator('[aria-busy="true"] .mantine-Loader-root').first()).toBeVisible()
    await expect(tabs.getByRole('tab')).toHaveText(['项目管理', '审批设置'])
    await expect(selected).toHaveCount(0)
    await expect(page.getByRole('link', { name: '查看审批设置' })).toHaveCount(0)
  } finally {
    metadata.resolve()
  }
  await expect(page.getByRole('alert').filter({ hasText: '没有报价审批权限' })).toBeVisible()
  await expect(tabs.getByRole('tab')).toHaveText(['项目管理', '审批设置'])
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
  const quote = project.content.quotes[0]
  await page.route(`**${api}/${project.id}/quotes/${quote.id}/decision`, (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ version: 1, step: 0, approve: true, opinion: '' })
    approveFirstStep(quote)
    project.version++
    total--
    return route.fulfill({ json: project })
  })
  await page.getByRole('button', { name: '2', exact: true }).click()
  const review = page.getByRole('link', { name: `去审批 ${project.name} ${quote.code}`, exact: true })
  await expect(review).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: '审批范围' })).toBeInViewport({ ratio: 1 })
  await expect(review).toHaveAttribute('href', `/projects/${project.id}?view=quote&quoteId=${quote.id}&from=approvals&page=2`)
  await review.click()
  await expectQuote(page, quote, '审批中')
  await expect(quotePaper(page)).toContainText(project.customerName)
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
  const trigger = page.getByRole('link', { name: `去审批 ${project.name} BJ0001`, exact: true })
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
  await page.getByRole('link', { name: `去审批 ${project.name} BJ0001`, exact: true }).click()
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
  await expect(page.getByRole('link', { name: '去审批 待审批项目 41 BJ0141' })).toBeVisible()
  const refresh = page.getByRole('button', { name: '刷新报价审批', exact: true })
  total = 40
  await refresh.click()
  await expect(page.getByText('共 1 条待审批记录')).toBeVisible()
  await expect(page.getByRole('link', { name: '去审批 待审批项目 1 BJ0101', exact: true })).toBeVisible()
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
  await expect(page.getByRole('button', { name: '删除第 1 级' })).toBeEnabled()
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

test('level-limits', { tag: '@未配置时从一级开始且默认不允许自审，插入和删除不丢失后续输入，达到十级停止添加' }, async ({ page }) => {
  await setup(page, 'owner', true)
  await page.route(`**${api}/approval-settings`, (route) => {
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: { version: 1, routes: [], defaultRouteId: null, assignments: [] } })
  })
  await page.goto('/projects/settings')
  await page.getByRole('button', { name: '创建审批路线' }).click()
  const names = page.getByRole('textbox', { name: /级名称/ })
  const add = page.getByRole('button', { name: '添加一级' })
  const removeFirst = page.getByRole('button', { name: '删除第 1 级' })
  await expect(names).toHaveCount(1)
  await expect(removeFirst).toBeDisabled()
  await expect(page.getByRole('switch', { name: '允许提交人自审' })).not.toBeChecked()
  await add.click()
  await names.last().fill('终审')
  await page.getByRole('button', { name: '在第 1 级后插入一级' }).click()
  await expect(names.nth(1)).toBeFocused()
  await expect(names.nth(2)).toHaveValue('终审')
  await page.getByRole('button', { name: '删除第 2 级' }).click()
  await expect(names.nth(1)).toHaveValue('终审')
  await removeFirst.click()
  await expect(names).toHaveCount(1)
  await expect(names.first()).toHaveValue('终审')
  await expect(removeFirst).toBeDisabled()
  for (let index = 1; index < 10; index++) await add.click()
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
  const selfApproval = page.getByLabel('允许提交人自审', { exact: true })
  await name.fill('本地初审')
  await expect(refresh).toBeDisabled()
  await name.fill('初审')
  await expect(refresh).toBeEnabled()
  await selfApproval.press('Space')
  await expect(save).toBeEnabled()
  await name.fill('本地初审')
  await save.click()
  const reload = page.getByRole('button', { name: '刷新最新数据' })
  await expect(reload).toBeVisible()
  for (const count of [2, 3]) {
    await reload.click()
    await expect.poll(() => reads).toBe(count)
    await expect(page.getByText(/未能获取更新的版本/)).toBeVisible()
    await expect(name).toHaveValue('本地初审')
    await expect(selfApproval).toBeChecked()
    await expect(save).toBeDisabled()
    await expect(refresh).toBeDisabled()
  }
  await reload.click()
  await expect(name).toHaveValue('终审')
  await expect(reload).toHaveCount(0)
  await expect(refresh).toBeEnabled()
  await expect(save).toBeDisabled()
  await expect(selfApproval).not.toBeChecked()
  expect(writes).toEqual([standardSettings([{ label: '本地初审', userId: 'reviewer' }, steps[1]], 1, true)])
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
  const selfApproval = page.getByRole('switch', { name: '允许提交人自审' })
  await selfApproval.press('Space')
  const assign = page.getByRole('button', { name: '用户指派' })
  await assign.click()
  await save.click()
  await expect(page.getByLabel('第 1 级名称', { exact: true })).toBeFocused()
  expect(settings.version).toBe(1)
  await expect(selfApproval).toBeChecked()
  await page.getByLabel('第 1 级名称', { exact: true }).fill('专项复核')
  await page.getByRole('combobox', { name: '第 1 级审批人' }).click()
  await page.getByRole('option', { name: '复核人员' }).click()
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
  expect(settings.routes.map((route) => route.allowSelfApproval)).toEqual([false, true])
  expect(settings.routes[1].steps).toEqual([{ label: '专项复核', userId: 'alternate' }])
  expect(settings.defaultRouteId).toBe(settings.routes[1].id)
  expect(settings.assignments).toEqual([{ userId: 'owner', routeId: 'standard' }])
  const quote = `/projects/${project.id}?view=quote&quoteId=${project.content.quotes[0].id}`
  const preview = page.getByRole('region', { name: '审批预览' })
  await page.goto(quote)
  await expect(preview).toContainText('标准审批')
  await expect(preview).toContainText('用户指定')
  await page.goto('/projects/settings')
  await expect(selfApproval).toBeChecked()
  await assign.click()
  await ownerRow.click()
  await expect(userRoute).toHaveValue('标准审批')
  await userRoute.click()
  await page.getByRole('option', { name: '跟随全局默认' }).click()
  await save.click()
  await expect(page.getByText('审批设置已保存')).toBeVisible()
  await expect.poll(() => settings.version).toBe(3)
  expect(settings.assignments).toEqual([])
  expect(settings.routes.map((route) => route.allowSelfApproval)).toEqual([false, true])
  await page.goto(quote)
  await expect(preview).toContainText('专项审批')
  await expect(preview).toContainText('全局默认')
})

test('readonly-settings', { tag: '@普通审批人可查看层级和审批人但无修改入口' }, async ({ page }) => {
  await setup(page, 'reviewer')
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto('/projects/settings')
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await expect(page.getByText('不允许提交人自审', { exact: true })).toBeVisible()
  await expect(page.getByRole('switch', { name: '允许提交人自审' })).toHaveCount(0)
  await expect(page.getByText('初审', { exact: true })).toBeVisible()
  await expect(page.getByText('初审人员', { exact: true })).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /上移|下移|删除第|插入|添加一级|保存设置|创建审批路线|用户指派|设为全局默认|删除路线/ })).toHaveCount(0)
})
