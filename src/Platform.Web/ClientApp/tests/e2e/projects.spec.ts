import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ProjectDetail, ProjectIdentity, ProjectMetadata, ProjectQuote, ProjectSalesOrder } from '../../src/features/projects/public/contracts'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { loginAdmin } from './helpers'

const api = '/api/sales-projects'
const projectId = '01900000-0000-7000-8000-000000000001'
const ownerId = 'owner'
const customerId = 'customer'
const contacts = [{ id: 'contact', name: '客户代表', position: null }, { id: 'engineer', name: '陈工', position: '技术经理' }]
const channels = [{ id: 'east', fullName: '东海信息' }, { id: 'west', fullName: '西岭科技' }]
const channelContacts: Record<string, typeof contacts> = {
  east: [{ id: 'liu', name: '刘经理', position: '销售' }, { id: 'lin', name: '林工', position: null }],
  west: [{ id: 'zhou', name: '周总', position: null }],
}
const date = '2026-12-10'
const serverClosingDate = '2026-12-11'
const orders: ProjectSalesOrder[] = [
  { id: 'o1', number: 'SO-001', name: '设备增购', projectName: '机房升级', orderDate: '2026-12-08', amount: '98.90', currency: 'CNY', status: '已审核' },
  { id: 'o2', number: 'SO-002', name: '维保服务', projectName: null, orderDate: null, amount: '1.1030', currency: 'CNY', status: null },
]

function boardForecast(sprintCount: number, amount: number, riskCount = 0) {
  const zero = { count: 0, amount: 0 }
  const next = { start: '2027-01-01', performanceGoal: null, grossProfitGoal: null, completed: zero, completedGrossMargin: 0, predicted: zero,
    important: zero, grossProfit: zero, profitBreakdown: { completed: 0, committed: 0, lowRisk: 0 },
    committed: zero, lowRisk: zero, otherSprint: zero, highRisk: zero, pipeline: zero, gap: null }
  const current = { ...next, start: '2026-10-01', otherSprint: { count: sprintCount, amount: sprintCount * amount },
    highRisk: { count: riskCount, amount: riskCount * amount }, pipeline: { count: sprintCount + riskCount, amount: (sprintCount + riskCount) * amount } }
  return { current, next, weekNew: zero, monthNew: zero, createdAndWon: zero, nextSigning: zero }
}

function savedQuote(number = 1, product = '网络设备', cost = 80): ProjectQuote {
  return {
    id: `01900000-0000-7000-8001-${String(number).padStart(12, '0')}`, code: `BJ${String(number).padStart(4, '0')}`,
    status: 'draft', note: '', total: 120, costTotal: cost, pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 1, cloud: 1, service: 1 } }, partners: [], companyRoles: [], winningTier: 0,
    lines: [{ groupKey: 1, category: 'gateway', amount: 120, product, name: '交换机', specification: '', quantity: 1, unit: '台', unitPrice: 120,
      costPrice: cost, taxRate: '13%', remark: '' }],
    projectName: '', customerName: '', submittedBy: null, submittedByName: '', submittedAt: null,
    withdrawnBy: null, withdrawnByName: '', withdrawnAt: null, steps: [], approvalRouteId: null, approvalRouteName: null,
  }
}

function approvedQuote(): ProjectQuote {
  return {
    ...savedQuote(), status: 'approved', projectName: '回归验证项目', customerName: '回归验证客户',
    submittedBy: ownerId, submittedByName: '王晓', submittedAt: Date.parse(date), approvalRouteId: 'standard', approvalRouteName: '标准审批',
    steps: ['初审', '终审'].map(label => ({ label, userId: label, userName: label, status: 'approved' as const, opinion: '', decidedAt: Date.parse(date) })),
  }
}

const discovery = {
  '问题（客户的问题是什么）': '设备已过保',
  '动因（客户为什么要现在解决）': '厂商即将停服',
  '方法（我们建议怎么做）': '分批替换设备',
  '价值（客户得到什么 / 谁得利）': '减少业务中断',
  '阻碍（什么会拦住这一单）': '采购排期待定',
}
const stages = [
  { number: 1, name: '需求识别', fields: Object.keys(discovery), tasks: ['客户需求明确'] },
  { number: 2, name: '价值认可', fields: ['客户反馈'], tasks: ['获得关键人支持'] },
  { number: 3, name: '推动立项', fields: ['立项安排'], tasks: ['协助客户立项'] },
  { number: 4, name: '引导采购', fields: ['采购方式', '采购要求', '关键时间', '投标准备要求'], tasks: ['厂商/渠道竞合分析'] },
  { number: 5, name: '制定投标策略', fields: ['投标策略'], tasks: ['标书检查及投标预演'] },
  { number: 6, name: '项目完结', fields: ['项目结果'], tasks: [] },
]

function stageReady({ stage, content, salesOrders }: ProjectDetail) {
  const saved = content.stages[stage]
  if (stage === 6) {
    if (saved?.fields.项目结果 === 'won') return content.earlyClosingFrom == null && !!saved.salesOrderIds?.length &&
      saved.salesOrderIds.every(id => salesOrders?.some(order => order.id === id))
    return !!saved && ['lost', 'invalid'].includes(saved.fields.项目结果)
  }
  return !!saved && (stage !== 1 || !!(content.requirement.trim() && content.budget.trim())) &&
    (stage !== 4 || content.quotes.some(quote => quote.status === 'approved' && quote.withdrawnAt === null && quote.lines.length > 0)) &&
    stages[stage - 1].tasks.every(task => saved.completedTasks.includes(task)) && stages[stage - 1].fields.every(name => !!saved.fields[name]?.trim())
}

async function setup(page: Page, stage = 1) {
  await loginAdmin(page)
  const metadata: ProjectMetadata = {
    stageLayout: 'horizontal',
    userId: ownerId, isAdmin: true, canApprove: true, canReadChannels: true, requestToken: 'project-csrf', stages,
    users: [{ id: ownerId, name: '王晓' }, { id: 'other', name: '李明' }],
  }
  const project: ProjectDetail = {
    id: projectId, code: 'XM123456789ABC', name: '回归验证项目', stage, result: 'open', opportunityAmount: 100, estimatedGrossProfit: 25,
    projectStatus: 'sprint', isImportant: false, isLowRisk: false, projectType: 'initialContact', expectedSigningDate: date,
    stagePath: [1, 2, 3, 4, 5, 6], allowedProjectTypes: stage === 1 ? ['initialContact', 'other', 'under100k', 'renewal'] : ['initialContact', 'other'],
    createdAt: Date.parse(`${date}T02:00:00Z`), updatedAt: Date.parse(`${date}T02:00:00Z`), ownerId, ownerName: '王晓', customerId,
    customerName: '回归验证客户', contacts: [{ id: 'contact', name: '客户代表' }], contactsUnknown: false, channels: [], completedDate: null,
    version: 4, stageReady: false, canComplete: false, salesOrders: [],
    content: { requirement: '', budget: '', stages: {}, quotes: stage === 1 ? [] : [stage > 4 ? approvedQuote() : savedQuote()],
      followUps: [], events: [], completedBy: null },
  }
  function contactSnapshots(ids: string[], choices = contacts) {
    return ids.map((id) => ({ id, name: choices.find(item => item.id === id)!.name }))
  }
  function saveIdentity({ contactIds, channelIds, ...fields }: ProjectIdentity) {
    Object.assign(project, fields)
    project.ownerName = metadata.users.find(user => user.id === fields.ownerId)!.name
    project.stagePath = ['under100k', 'renewal'].includes(fields.projectType) ? [1, 4, 6] : [1, 2, 3, 4, 5, 6]
    project.contacts = contactSnapshots(contactIds)
    if (channelIds) project.channels = channelIds.map((id) => channels.find(item => item.id === id)!)
  }
  const writes: { action: string; input: Record<string, unknown> }[] = []
  const channelReads: (string | null)[] = []
  const orderReads: number[] = []
  let conflict = false
  await page.route(`**${api}**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const action = url.pathname.slice(api.length)
    if (request.method() === 'GET') {
      if (!action) {
        const statuses = url.searchParams.getAll('projectStatus')
        const items = !statuses.length || statuses.includes(project.projectStatus) ? [project] : []
        return route.fulfill({ json: { items, total: items.length, page: 1, stageCounts: [items.length, 0, 0, 0, 0, 0, 0] } })
      }
      if (action === '/metadata') return route.fulfill({ json: metadata })
      if (action === '/board') {
        const metrics = { count: 1, open: 1, opportunityAmount: 100, openAmount: 100, contractAmount: 0, highRisk: 0, overdue: 0, unfollowed: 0, pending: 0 }
        return route.fulfill({ json: { today: date, forecast: boardForecast(1, 100), summary: metrics, results: [{ key: 'open', metrics }],
          months: [], statuses: [{ key: 'sprint', metrics }] } })
      }
      if (action === '/customers') return route.fulfill({ json: [{ id: customerId, name: project.customerName }, { id: 'second', name: '另一客户' }] })
      if (action === '/contacts') return route.fulfill({ json: url.searchParams.get('customerId') === customerId ? contacts : [] })
      if (action === '/channels') {
        channelReads.push(url.searchParams.get('customerId'))
        return route.fulfill({ json: url.searchParams.get('customerId') === customerId ? channels : [] })
      }
      if (action === `/${project.id}/sales-order-options`) {
        expect(project.stage).toBe(6)
        expect(project.content.earlyClosingFrom).toBeUndefined()
        expect(project.salesOrders).not.toBeNull()
        expect(url.search).toBe('')
        orderReads.push(project.version)
        return route.fulfill({ json: orders })
      }
      if (action === `/${project.id}/follow-up-options`) return route.fulfill({ json: {
        version: project.version,
        contacts: contacts.filter(({ id }) => project.contacts.some(item => item.id === id)),
        channels: project.channels && channels.filter(({ id }) => project.channels?.some(item => item.id === id))
          .map(channel => ({ ...channel, contacts: channelContacts[channel.id] })),
      } })
      if (action === `/${project.id}`) return route.fulfill({ json: project })
    } else {
      const input = request.postDataJSON()
      expect(request.headers()['x-csrf-token']).toBe('project-csrf')
      writes.push({ action, input })
      if (action === '/stage-layout') {
        expect(request.method()).toBe('PUT')
        metadata.stageLayout = input.stageLayout
        return route.fulfill({ json: { stageLayout: metadata.stageLayout } })
      }
      if (action === '' && request.method() === 'POST') {
        saveIdentity(input)
        return route.fulfill({ status: 201, json: { id: project.id } })
      }
      expect(input.version).toBe(project.version)
      project.version++
      if (conflict) {
        conflict = false
        return route.fulfill({ status: 409, json: { message: '已更新' } })
      }
      if (action.endsWith('/stage')) {
        expect(request.method()).toBe('PUT')
        const salesOrderIds: string[] | undefined = input.salesOrderIds
        if (project.stage === 6 && input.fields.项目结果 === 'won') {
          expect(project.content.earlyClosingFrom).toBeUndefined()
          expect(project.salesOrders).not.toBeNull()
          expect(salesOrderIds?.length).toBeGreaterThan(0)
        } else expect(input).not.toHaveProperty('salesOrderIds')
        if (project.stage === 6 && project.salesOrders) {
          project.salesOrders = (salesOrderIds ?? []).flatMap(id => orders.filter(order => order.id === id))
          expect(project.salesOrders).toHaveLength(salesOrderIds?.length ?? 0)
        }
        project.content.stages[project.stage] = { fields: input.fields, completedTasks: input.completedTasks, ...(salesOrderIds && { salesOrderIds }) }
        if (project.stage === 1) {
          project.content.requirement = input.requirement
          project.content.budget = input.budget
        }
        project.stageReady = stageReady(project)
        project.canComplete = project.stage === 6 && project.stageReady
      } else if (action === `/${project.id}/follow-ups`) {
        expect(request.method()).toBe('POST')
        const selected: { channelId: string; contactIds: string[] }[] = input.channels
        project.content.followUps.unshift({
          id: String(project.version), date: input.date, content: input.content, nextPlan: input.nextPlan,
          contacts: contactSnapshots(input.contactIds),
          channels: project.channels && selected.map(({ channelId, contactIds }) => ({
            ...channels.find(item => item.id === channelId)!, contacts: contactSnapshots(contactIds, channelContacts[channelId]),
          })),
          userId: ownerId, userName: project.ownerName, createdAt: project.updatedAt,
        })
      } else if (action.endsWith('/advance')) {
        expect(project.stageReady).toBe(true)
        project.stage = project.stagePath[project.stagePath.indexOf(project.stage) + 1]
        project.stageReady = false
      } else if (action === `/${project.id}/early-closing`) {
        expect(request.method()).toBe('POST')
        const pending = project.content.quotes.find(quote => quote.status === 'pending')
        expect(input.withdrawQuoteId).toBe(pending?.id)
        if (pending) pending.status = 'withdrawn'
        project.content.earlyClosingFrom = project.stage
        project.stage = 6
        project.stageReady = project.canComplete = false
      } else if (action.endsWith('/rollback')) {
        expect(request.method()).toBe('POST')
        delete project.content.earlyClosingFrom
        project.stage = input.targetStage
        project.stageReady = stageReady(project)
        project.canComplete = false
      } else if (action.endsWith('/basic')) saveIdentity(input.input)
      else if (action.endsWith('/complete')) {
        expect(request.method()).toBe('POST')
        expect(input).toEqual({ version: project.version - 1 })
        expect(project.canComplete).toBe(true)
        expect(project.stage).toBe(6)
        project.stage = 7
        project.result = project.content.stages[6].fields.项目结果 as ProjectDetail['result']
        project.completedDate = serverClosingDate
        project.content.completedBy = metadata.userId
        project.stageReady = project.canComplete = false
      } else throw new Error(`意外请求：${request.method()} ${url.pathname}`)
      return route.fulfill({ json: project })
    }
    throw new Error(`意外请求：${request.method()} ${url.pathname}`)
  })
  return { project, metadata, channelReads, orderReads, writes, conflictNextWrite: () => { conflict = true } }
}

async function refreshWithSavedQuote(page: Page, project: ProjectDetail) {
  await page.getByRole('button', { name: '编制报价' }).click()
  await expect(page).toHaveURL(`/projects/${project.id}?view=quote`)
  await expect(page.getByRole('tab', { name: '报价单', selected: true })).toBeVisible()
  // A quote saved in another session updates the summary without changing discovery readiness.
  project.content.quotes = [savedQuote()]
  project.version++
  await page.getByRole('button', { name: '刷新项目' }).click()
  await expect(page.getByRole('table', { name: '报价单列表' })).toContainText('120.00')
  await page.getByRole('tab', { name: '项目进展' }).click()
  await expect(page.getByRole('group', { name: '报价单', exact: true })).toContainText('已保存明细')
}

test('team-filters', { tag: '@项目阶段按团队统计，筛选和分页在显式返回和浏览器后退时保留，刷新失败可恢复' }, async ({ page }) => {
  const { project } = await setup(page)
  await page.route((url) => url.pathname === api, (route) => {
    const query = new URL(route.request().url()).searchParams
    const current = Number(query.get('page'))
    const filtered = query.get('search') === '回归' && query.get('mine') === 'true' && query.get('stage') === '1'
    const name = current === 2 && filtered ? project.name : '第一行项目'
    return route.fulfill({ json: { items: [{ ...project, name }], page: current, total: filtered ? 21 : 1, stageCounts: [21, 3, 0, 0, 0, 0, 0] } })
  })
  await page.goto('/projects?view=list')
  const search = page.getByPlaceholder('搜索项目、客户或项目编号')
  await page.getByText('我负责的', { exact: true }).click()
  await search.fill('回归')
  await page.getByRole('button', { name: /需求识别.*21/ }).click()
  await page.getByRole('button', { name: '2', exact: true }).click()
  const row = page.getByRole('link', { name: /回归验证项目/ })
  await expect(row).toHaveAttribute('href', `/projects/${project.id}`)
  await row.press('Enter')
  await page.getByRole('tab', { name: '操作记录' }).click()
  await page.getByRole('link', { name: '返回项目列表' }).click()
  await expect(search).toHaveValue('回归')
  await row.click()
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await page.goBack()
  await expect(row).toBeVisible()
  await expect(search).toHaveValue('回归')
  await page.route((url) => url.pathname === api, (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  const retry = page.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeVisible()
  await expect(row).toBeVisible()
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(row).toBeVisible()
})

test('project-views', { tag: '@默认项目看板；只看星标与阶段筛选在列表、看板和详情返回时保留' }, async ({ page }) => {
  const { project } = await setup(page)
  project.isImportant = true
  await page.clock.setFixedTime(new Date('2026-03-31T16:00:00Z'))
  await page.goto('/projects')
  const quarters = page.getByRole('radiogroup', { name: '项目季度' })
  await expect(quarters.getByRole('radio', { name: 'Q2' })).toBeChecked()
  await page.getByRole('button', { name: '项目年度', exact: true }).click()
  await page.locator('[data-dates-dropdown]').getByRole('button', { name: '2025', exact: true }).click()
  await expect(page.getByText('2025-04-01 – 2025-06-30')).toBeVisible()
  await quarters.getByText('全年', { exact: true }).click()
  await expect(page.getByText('2025-01-01 – 2025-12-31')).toBeVisible()
  await quarters.getByText('Q4', { exact: true }).click()
  await expect(page.getByText('2025-10-01 – 2025-12-31')).toBeVisible()
  const board = page.getByRole('region', { name: '项目看板', exact: true })
  await board.getByLabel('当前完成毛利明细').hover()
  await expect(page.getByRole('tooltip')).toContainText('毛利金额')
  await expect(page.getByRole('tooltip')).toContainText('毛利率（不含税）')
  await expect(page.getByRole('tooltip')).toContainText('0.00%')
  await board.getByText('季度业绩预测', { exact: true }).hover()
  await expect(page.getByRole('tooltip')).toBeHidden()
  for (const label of ['预测完成组成', '预测毛利完成组成']) {
    await board.getByLabel(label, { exact: true }).hover()
    const tip = page.getByRole('tooltip')
    await expect(tip).toContainText('当前完成（赢单）')
    await expect(tip).toContainText('必签')
    await expect(tip).toContainText('冲刺勾选（低风险）')
    await expect(tip).toContainText('合计')
    await board.getByText('季度业绩预测', { exact: true }).hover()
    await expect(tip).toBeHidden()
  }
  const starred = page.getByRole('button', { name: '只看星标' })
  await expect(board.getByRole('region', { name: '冲刺项目' }).getByRole('img', { name: '重要项目' })).toBeVisible()
  await expect(board.getByRole('region', { name: '高风险项目' })).toContainText('暂无项目')
  await expect(board.getByRole('region', { name: '必签项目' })).toContainText('暂无项目')
  await expect(page).toHaveTitle(/项目看板/)
  await expect(starred).toHaveAttribute('aria-pressed', 'false')
  const filtered = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === `${api}/board` && url.searchParams.get('starred') === 'true'
  })
  await starred.click()
  await filtered
  await page.getByRole('button', { name: '项目列表', exact: true }).click()
  await expect(page).toHaveURL('/projects?view=list')
  await expect(starred).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('list', { name: '项目列表' }).getByRole('img', { name: '重要项目' })).toBeVisible()
  await page.getByRole('button', { name: /需求识别.*1/ }).click()
  const summary = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === `${api}/board` && url.searchParams.get('stage') === '1'
  })
  await page.getByRole('button', { name: '项目看板', exact: true }).click()
  await expect(page).toHaveURL('/projects')
  expect(Object.fromEntries(new URL((await summary).url()).searchParams)).toEqual({
    starred: 'true', stage: '1', dateField: 'expectedSigningDate', from: '2025-10-01', to: '2025-12-31',
  })
  await board.getByRole('link', { name: /回归验证项目/ }).click()
  await page.getByRole('link', { name: '返回项目看板' }).click()
  await expect(starred).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: '已选条件' })).toContainText('需求识别')
  await expect(quarters.getByRole('radio', { name: 'Q4' })).toBeChecked()
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(quarters).toHaveCount(0)
  await expect(starred).toHaveAttribute('aria-pressed', 'false')
})

test('grouped-board', { tag: '@项目看板独立翻页，进入详情后恢复展开栏和栏内滚动' }, async ({ page }) => {
  const { project } = await setup(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 768 })
  const metrics = (count: number) => ({ count, open: count, opportunityAmount: count * 10000, openAmount: count * 10000,
    contractAmount: 0, highRisk: 1, overdue: 0, unfollowed: 0, pending: 0 })
  await page.route(url => url.pathname === `${api}/board`, route => route.fulfill({ json: {
    today: date, forecast: boardForecast(40, 10000, 1), summary: metrics(41), results: [{ key: 'open', metrics: metrics(41) }], months: [],
    statuses: [{ key: 'sprint', metrics: metrics(40) }, { key: 'highRisk', metrics: metrics(1) }, { key: 'committed', metrics: metrics(0) }],
  } }))
  await page.route(url => url.pathname === api && url.searchParams.has('projectStatus'), route => {
    const query = new URL(route.request().url()).searchParams
    expect(query.getAll('result')).toEqual(['open'])
    const status = query.get('projectStatus')
    const current = Number(query.get('page'))
    const lowRisk = query.get('isLowRisk')
    if (lowRisk !== null) expect(status).toBe('sprint')
    if (lowRisk === 'true') {
      expect(current).toBe(1)
      return route.fulfill({ json: { items: [], total: 0, totalOpportunityAmount: 0, page: current } })
    }
    const total = status === 'sprint' ? 40 : status === 'highRisk' ? 1 : 0
    const items = Array.from({ length: Math.min(total, 20) }, (_, i) => ({
      ...project, projectStatus: status, opportunityAmount: 10000, id: `${status}-${current}-${i}`,
      name: `${status}-${current}-${i}`,
    }))
    if (current === 2) items[6] = { ...items[6], id: project.id, name: project.name }
    return route.fulfill({ json: { items, total, page: current, totalOpportunityAmount: lowRisk === 'false' ? total * 10000 : undefined } })
  })
  await page.goto('/projects')
  const lane = page.getByRole('region', { name: '冲刺项目', exact: true })
  const risk = lane.getByRole('combobox', { name: '冲刺项目风险筛选' })
  const pipeline = page.getByRole('table', { name: '季度商机保有量' })
  await expect(pipeline.getByRole('row', { name: /商机保有量/ })).toContainText('41.00 / 41')
  const markers = pipeline.getByRole('rowheader').locator('i')
  await expect(markers).toHaveCount(4)
  expect(await markers.evaluateAll(dots => new Set(dots.map(dot => dot.getBoundingClientRect().left)).size)).toBe(1)
  await expect(page.getByRole('region', { name: '必签项目' })).toContainText('暂无项目')
  await lane.getByRole('button', { name: '下一页' }).click()
  const row = lane.getByRole('link', { name: /回归验证项目/ })
  await expect(row).toBeVisible()
  await expect(lane).toContainText('40.00 万元')
  await expect(page.getByRole('link', { name: /highRisk-1-0/ })).toBeVisible()
  await expect(pipeline.getByRole('row', { name: /冲刺未勾选/ })).toContainText('40.00 / 40')
  await expect(risk).toHaveValue('全部')
  await risk.click()
  await expect(page.getByRole('option')).toHaveText(['全部', '冲刺勾选（低风险）', '冲刺未勾选'])
  await page.getByRole('option', { name: '冲刺勾选（低风险）' }).click()
  await expect(lane).toContainText('暂无项目')
  await expect(lane.getByText('0.00 万元', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '项目结果' }).getByRole('button', { name: /进行中/ })).toContainText('41.00')
  await expect(page.getByRole('link', { name: /highRisk-1-0/ })).toBeVisible()
  await lane.getByRole('button', { name: '展开冲刺项目' }).click()
  await expect(pipeline).toHaveCount(0)
  await expect(risk).toHaveValue('冲刺勾选（低风险）')
  await risk.click()
  await page.getByRole('option', { name: '冲刺未勾选' }).click()
  await expect(lane).toContainText('第 1 / 2 页 · 共 40 条')
  await lane.getByRole('button', { name: '下一页' }).click()
  await expect(row).toBeVisible()
  await expect(lane).toContainText('40.00 万元')
  // Navigate in the same frame, before the browser dispatches a deferred scroll event.
  await row.evaluate(link => {
    if (!(link instanceof HTMLAnchorElement)) throw new Error('项目行必须是详情链接')
    link.closest('ul')!.parentElement!.scrollTop = 240
    link.click()
  })
  await page.getByRole('link', { name: '返回项目看板' }).click()
  await expect(page).toHaveURL('/projects')
  await expect(lane.getByRole('button', { name: '收起冲刺项目' })).toBeVisible()
  await expect(risk).toHaveValue('冲刺未勾选')
  await expect(row).toBeVisible()
  expect(await row.evaluate(link => link.closest('ul')!.parentElement!.scrollTop)).toBeCloseTo(240, 0)
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(risk).toHaveValue('全部')
  await expect(lane).toContainText('第 1 / 2 页 · 共 40 条')
})

test('combined-filters', { tag: '@组合筛选按确认生效，支持多选、快捷日期、移除和详情返回' }, async ({ page }) => {
  const { project } = await setup(page)
  project.projectType = 'other'
  await page.clock.setFixedTime(new Date('2026-12-10T02:00:00Z'))
  await page.goto('/projects?view=list')
  const filters = page.getByRole('button', { name: /^组合筛选/ })
  const dialog = page.getByRole('dialog', { name: '组合筛选' })
  const summary = page.getByRole('group', { name: '已选条件' })
  await filters.click()
  const choose = async (label: string, names: string[]) => {
    const field = dialog.getByRole('combobox', { name: label })
    await field.click()
    if (label === '项目状态 / 风险') await expect(page.getByRole('option')).toHaveText(['必签', '冲刺', '高风险'])
    for (const name of names) await page.getByRole('option', { name, exact: true }).click()
    await field.press('Escape')
  }
  await choose('负责销售', ['王晓', '李明'])
  await choose('项目阶段', ['需求识别', '引导采购'])
  await choose('项目类型', ['其他'])
  await choose('项目状态 / 风险', ['冲刺'])
  const dateField = dialog.getByRole('button', { name: '时间范围' })
  await dateField.click()
  const picker = page.getByRole('dialog', { name: '时间范围' })
  await expect(picker.getByRole('group', { name: '快捷时间' }).getByRole('button')).toHaveCount(13)
  await picker.getByRole('button', { name: '下季度', exact: true }).click()
  await expect(picker.getByLabel('开始日期', { exact: true })).toHaveValue('2027-01-01')
  await expect(picker.getByLabel('结束日期', { exact: true })).toHaveValue('2027-03-31')
  await page.keyboard.press('Escape')
  await expect(dateField).toBeFocused()
  await expect(dateField).not.toContainText('2027')
  await dateField.click()
  await picker.getByRole('button', { name: '本月', exact: true }).click()
  await picker.getByRole('button', { name: '确定', exact: true }).click()
  await expect(dateField).toContainText('2026-12-31')
  const min = dialog.getByLabel('最低金额')
  const max = dialog.getByLabel('最高金额')
  const units = dialog.getByRole('radiogroup', { name: '商机金额单位' })
  await min.fill('99.999')
  await units.getByText('万元', { exact: true }).click()
  await expect(min).toHaveValue('99.999')
  await expect(dialog.getByText(/最多两位小数/)).toBeVisible()
  await min.fill('99.99')
  await max.fill('99.98')
  const apply = dialog.getByRole('button', { name: '应用筛选' })
  await apply.click()
  await expect(dialog.getByText('最高金额不能低于最低金额')).toBeVisible()
  await units.getByText('万元', { exact: true }).click()
  await expect(min).toHaveValue('0.009999')
  await max.fill('0.0150001')
  await apply.click()
  await expect(dialog.getByText(/最多六位小数/)).toBeVisible()
  await max.fill('0.015001')
  const sent = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === api && url.searchParams.has('minAmount')
  })
  await apply.click()
  const query = new URL((await sent).url()).searchParams
  expect(query.getAll('ownerId')).toEqual(['other', 'owner'])
  expect(query.getAll('stage')).toEqual(['1', '4'])
  expect(Object.fromEntries(query)).toMatchObject({ page: '1', minAmount: '99.99', maxAmount: '150.01', projectType: 'other', projectStatus: 'sprint',
    dateField: 'expectedSigningDate', from: '2026-12-01', to: '2026-12-31' })
  const row = page.getByRole('link', { name: new RegExp(project.name) })
  await expect(row).toContainText('其他')
  await row.click()
  await page.getByRole('link', { name: '返回项目列表' }).click()
  await expect(summary).toContainText('王晓、李明')
  await expect(summary).toContainText('需求识别、引导采购')
  await expect(summary).toContainText('项目类型 · 其他')
  await expect(summary).toContainText('商机金额（万元） · 0.009999 – 0.015001')
  await filters.click()
  await dialog.getByRole('button', { name: '重置条件' }).click()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(summary).toContainText('冲刺')
  await summary.getByRole('button', { name: '移除负责销售筛选' }).click()
  await expect(summary).not.toContainText('王晓')
  await page.getByRole('button', { name: '高风险', exact: true }).click()
  await expect(summary).toContainText('高风险')
  await page.getByRole('button', { name: '清空筛选', exact: true }).click()
  await expect(summary).toHaveCount(0)
})

test('inactive-owner', { tag: '@原销售停用后编辑资料必须重选启用的负责销售' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.ownerId = 'former'
  project.ownerName = '原销售'
  await page.goto(`/projects/${project.id}`)
  await expect(page.getByLabel('项目基本信息')).toContainText(project.ownerName)
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const form = page.getByRole('dialog', { name: '编辑项目资料' })
  const owner = form.getByRole('combobox', { name: /负责销售/ })
  await expect(owner).toHaveValue('')
  const save = form.getByRole('button', { name: '保存修改' })
  await save.click()
  await expect(form.getByText('请选择负责销售')).toBeVisible()
  expect(writes).toHaveLength(0)
  await owner.click()
  await expect(page.getByRole('option')).toHaveText(['王晓', '李明'])
  await page.getByRole('option', { name: '李明' }).click()
  await save.click()
  await expect(form).toHaveCount(0)
  expect(writes).toMatchObject([{ action: `/${project.id}/basic`, input: { input: { ownerId: 'other', contactIds: ['contact'] } } }])
  await expect(page.getByLabel('项目基本信息')).toContainText('李明')
})

test('closed-project', { tag: '@只读展示正式结果，有完结日期时展示，缺失时不取预签日期' }, async ({ page }) => {
  const { project } = await setup(page, 7)
  project.result = 'won'
  project.completedDate = date
  project.expectedSigningDate = '2026-12-31'
  project.content.completedBy = ownerId
  await page.goto(`/projects/${project.id}`)
  await expect(page.getByRole('heading', { name: '项目已完结' })).toBeVisible()
  await expect(page.getByText('赢单', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '关联销售订单' }).locator('..')).toContainText('未关联')
  const closingDate = page.getByRole('heading', { name: '完结日期' })
  await expect(closingDate.locator('..').locator('p')).toHaveText(date)
  project.completedDate = null
  project.content.stages[6] = { fields: { 项目结果: 'won' }, completedTasks: [] }
  project.version++
  await page.getByRole('button', { name: '刷新项目' }).click()
  await expect(closingDate).toHaveCount(0)
  await expect(page.getByText('赢单', { exact: true })).toBeVisible()
  await expect(page.getByText(/Invalid Date|实际签约日期/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /编辑项目资料|保存阶段|确认完结/ })).toHaveCount(0)
})

test('create-project', { tag: '@建档搜索并多选联系人和客户渠道，切换客户清空两者，创建后直接进入需求识别' }, async ({ page }) => {
  const { project, channelReads, writes } = await setup(page)
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  await page.goto('/projects')
  await page.getByRole('button', { name: '新建项目' }).click()
  const form = page.getByRole('dialog', { name: '新建项目' })
  await expect(form.getByRole('textbox')).toHaveCount(4)
  const profit = form.getByLabel('预估毛利（元）')
  const margin = form.getByLabel('预估毛利率')
  await expect(profit).toHaveValue('')
  await expect(profit).toHaveAttribute('required', '')
  await expect(margin).not.toHaveAttribute('required', '')
  const amount = form.getByLabel('商机金额（元）')
  await expect(amount).toHaveValue('')
  await expect(amount).toHaveAttribute('required', '')
  await expect(amount).toHaveAttribute('inputmode', 'decimal')
  await expect(form.getByRole('combobox')).toHaveCount(6)
  await expect(form.getByText(/需求|预算/)).toHaveCount(0)
  await expect(form.getByRole('button', { name: /预签时间/ })).toHaveText('请选择日期')
  const contact = form.getByRole('combobox', { name: /联系人/ })
  const channel = form.getByRole('combobox', { name: '关联渠道' })
  await expect(contact).toBeDisabled()
  await expect(channel).toBeDisabled()
  expect(channelReads).toHaveLength(0)
  await form.getByLabel('项目名称').fill(project.name)
  const select = async (field: string, value: string) => {
    await form.getByRole('combobox', { name: new RegExp(`^${field}`) }).click()
    if (field === '项目状态') await expect(page.getByRole('option')).toHaveText(['必签', '冲刺', '高风险'])
    await page.getByRole('option', { name: value }).click()
  }
  await select('客户', project.customerName)
  await select('联系人', '客户代表')
  await contact.press('Escape')
  await select('关联渠道', '西岭科技')
  await channel.press('Escape')
  await select('客户', '另一客户')
  await expect(form.getByText(/客户代表|西岭科技/)).toHaveCount(0)
  await expect(form.getByText('去客户资料添加联系人')).toBeVisible()
  await expect(form.getByPlaceholder('客户暂无关联渠道')).toBeDisabled()
  await expect(contact).toBeEnabled()
  const unknown = form.getByRole('button', { name: '移除「未知」' })
  await expect(unknown).toHaveCount(0)
  await select('联系人', '未知')
  await contact.press('Escape')
  await expect(unknown).toBeVisible()
  await select('客户', project.customerName)
  await expect(unknown).toHaveCount(0)
  await contact.fill('技术')
  await expect(page.getByRole('option', { name: '客户代表' })).toHaveCount(0)
  await page.getByRole('option', { name: /陈工/ }).click()
  await page.getByRole('option', { name: '客户代表' }).click()
  await contact.press('Escape')
  await channel.fill('东海')
  await expect(page.getByRole('option', { name: '西岭科技' })).toHaveCount(0)
  await page.getByRole('option', { name: '东海信息' }).click()
  await page.getByRole('option', { name: '西岭科技' }).click()
  await channel.press('Escape')
  expect(channelReads).toEqual([customerId, 'second', customerId])
  await select('负责销售', '李明')
  const submit = form.getByRole('button', { name: '创建项目' })
  await submit.click()
  await expect(form.getByRole('combobox', { name: /项目状态/ })).toBeFocused()
  for (const message of ['请选择项目状态', '请选择项目类型', '请选择预签时间', '请输入商机金额', '请输入预估毛利']) {
    await expect(form.getByText(message)).toBeVisible()
  }
  expect(writes).toHaveLength(0)
  const important = form.getByRole('switch', { name: '重要项目' })
  const lowRisk = form.getByRole('switch', { name: '低风险' })
  await expect(important).not.toBeChecked()
  await expect(lowRisk).toHaveCount(0)
  await important.press('Space')
  await select('项目状态', '冲刺')
  await expect(lowRisk).not.toBeChecked()
  await lowRisk.press('Space')
  await expect(lowRisk).toBeChecked()
  await select('项目状态', '必签')
  await expect(lowRisk).toHaveCount(0)
  await expect(important).toBeChecked()
  await select('项目类型', '10W以下')
  await form.getByRole('button', { name: /预签时间/ }).click()
  await page.getByRole('button', { name: date, exact: true }).click()
  await expect(form.getByText(/请选择项目状态|请选择项目类型|请选择预签时间/)).toHaveCount(0)
  for (const invalid of ['0', '-1', '128.099', '128.090', '10000000000']) {
    await amount.fill(invalid)
    await submit.click()
    await expect(amount).toBeFocused()
    await expect(amount).toHaveValue(invalid)
    await expect(form.getByText(/最多两位小数/)).toBeVisible()
  }
  expect(writes).toHaveLength(0)
  await amount.fill('100')
  await profit.fill('101')
  await submit.click()
  await expect(profit).toBeFocused()
  await expect(form.getByText('预估毛利不能超过商机金额')).toBeVisible()
  await profit.fill('25')
  await expect(margin).toHaveValue('25')
  await amount.fill('200')
  await expect(margin).toHaveValue('12.5')
  await margin.clear()
  await amount.clear()
  await margin.pressSequentially('15%')
  await expect(form.getByText(/请先填写商机金额/)).toBeVisible()
  await amount.fill('120,000.00')
  await expect(profit).toHaveValue('18000')
  await margin.fill('２０％')
  await expect(profit).toHaveValue('24000')
  await amount.fill('128.09')
  await expect(profit).toHaveValue('25.62')
  await submit.click()
  await expect(page.getByRole('heading', { name: '需求识别' })).toBeVisible()
  expect(writes).toEqual([{ action: '', input: {
    name: project.name, customerId, contactIds: ['engineer', 'contact'], contactsUnknown: false, channelIds: ['east', 'west'], ownerId: 'other',
    opportunityAmount: 128.09, estimatedGrossProfit: 25.62,
    projectStatus: 'committed', isImportant: true, isLowRisk: false, projectType: 'under100k', expectedSigningDate: date,
  } }])
  await expect(page.getByRole('heading', { level: 1 }).getByRole('img', { name: '重要项目' })).toBeVisible()
  const timeline = page.getByRole('navigation', { name: '项目阶段' })
  await expect(timeline.getByRole('button')).toHaveCount(3)
  await expect(timeline.getByRole('button', { name: /^2\s*引导采购/ })).toBeDisabled()
  const facts = page.getByLabel('项目基本信息')
  for (const value of ['必签', '10W以下', date, '128.09', '25.62', '20%', '陈工、客户代表', '东海信息、西岭科技']) await expect(facts).toContainText(value)
  await expect(page.getByLabel('预算或资金情况')).toBeEditable()
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toBeDisabled()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('tablist', { name: '项目详情' }).getByRole('tab')).toHaveText(['项目进展', '项目分析(C631S)', '跟进记录', '报价单', '操作记录'])
  await expect(page.getByRole('group', { name: '报价单', exact: true })).toContainText('暂无明细')
  await expect(timeline.getByRole('checkbox', { name: '客户需求明确' })).toBeEnabled()
  await refreshWithSavedQuote(page, project)
  await expect(timeline.getByRole('checkbox', { name: '客户需求明确' })).toBeEnabled()
  await expect(page.getByLabel('预算或资金情况')).toHaveValue('')
})

test('create-unknown-contacts', { tag: '@无联系人时须主动选择未知，列表与编辑回显，候选读取失败不能保存，重试后可改选真人' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  await page.route(`**${api}/contacts?*`, route => route.fulfill({ json: [] }), { times: 1 })
  await page.goto('/projects/new')
  const form = page.getByRole('dialog', { name: '新建项目' })
  await form.getByLabel('项目名称').fill(project.name)
  for (const [label, name] of [['客户', project.customerName], ['项目状态', '冲刺'], ['项目类型', '接触类']]) {
    await form.getByRole('combobox', { name: new RegExp(`^${label}`) }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await form.getByRole('button', { name: /预签时间/ }).click()
  await page.getByRole('button', { name: date, exact: true }).click()
  await form.getByLabel('商机金额（元）').fill('100')
  await form.getByLabel('预估毛利（元）').fill('25')
  const create = form.getByRole('button', { name: '创建项目' })
  await create.click()
  const people = form.getByRole('combobox', { name: /联系人/ })
  await expect(people).toBeFocused()
  await expect(form.getByText('请至少选择一位联系人，或选择「未知」。')).toBeVisible()
  expect(writes).toHaveLength(0)
  await selectAllOptions(people, '未知')
  await expect(form.getByRole('link', { name: '去客户资料添加联系人' })).toHaveAttribute('href', `/customers?customer=${customerId}`)
  await create.click()
  const facts = page.getByLabel('项目基本信息')
  await expect(facts.getByText('未知', { exact: true })).toBeVisible()
  expect(writes).toMatchObject([{ action: '', input: { customerId, contactIds: [], contactsUnknown: true } }])
  await page.goto('/projects?view=list')
  const row = page.getByRole('link', { name: /回归验证项目/ })
  await expect(row).toContainText('未知')
  await row.click()
  await page.route(`**${api}/contacts?*`, route => route.fulfill({ status: 503 }), { times: 1 })
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const edit = page.getByRole('dialog', { name: '编辑项目资料' })
  const save = edit.getByRole('button', { name: '保存修改' })
  const field = edit.getByRole('combobox', { name: /联系人/ })
  await expect(edit.getByText(/联系人加载失败/)).toBeVisible()
  await expect(field).toBeDisabled()
  await expect(save).toBeDisabled()
  await edit.getByRole('button', { name: '重试', exact: true }).click()
  const unknown = edit.getByRole('button', { name: '移除「未知」' })
  await expect(unknown).toBeVisible()
  await field.click()
  await page.getByRole('option', { name: '客户代表' }).click()
  await field.press('Escape')
  await expect(unknown).toHaveCount(0)
  await save.click()
  await expect(facts).toContainText('客户代表')
  expect(writes[1]).toMatchObject({ action: `/${projectId}/basic`, input: { input: { contactIds: ['contact'], contactsUnknown: false } } })
})

test('project-flags', { tag: '@编辑冲刺项目回显低风险和重要星标，取消后保存并移除星标' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.isImportant = true
  project.isLowRisk = true
  await page.goto(`/projects/${projectId}`)
  const facts = page.getByLabel('项目基本信息')
  await expect(facts).toContainText('冲刺 · 低风险')
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const form = page.getByRole('dialog', { name: '编辑项目资料' })
  for (const name of ['重要项目', '低风险']) {
    const flag = form.getByRole('switch', { name })
    await expect(flag).toBeChecked()
    await flag.press('Space')
  }
  await form.getByRole('button', { name: '保存修改' }).click()
  await expect(form).toHaveCount(0)
  expect(writes).toMatchObject([{ action: `/${projectId}/basic`, input: { input: { isImportant: false, isLowRisk: false } } }])
  await expect(page.getByRole('img', { name: '重要项目' })).toHaveCount(0)
  await expect(facts).not.toContainText('低风险')
})

test('edit-links', { tag: '@编辑回显并可逐个移除、全部清空，联系人不可留空，渠道可提交空数组' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.contacts = contacts.map(({ id, name }) => ({ id, name }))
  project.channels = channels
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const form = page.getByRole('dialog', { name: '编辑项目资料' })
  const save = form.getByRole('button', { name: '保存修改' })
  await form.getByRole('button', { name: '移除「客户代表」' }).click()
  await expect(form.getByText('陈工 · 技术经理')).toBeVisible()
  await form.getByRole('button', { name: '移除「西岭科技」' }).click()
  await expect(form.getByText('东海信息')).toBeVisible()
  await form.getByRole('button', { name: '清除选择：联系人' }).click()
  await form.getByRole('button', { name: '清除选择：关联渠道' }).click()
  await save.click()
  expect(writes).toHaveLength(0)
  await expect(form.getByText('请至少选择一位联系人，或选择「未知」。')).toBeVisible()
  const people = form.getByRole('combobox', { name: /联系人/ })
  await expect(people).toBeFocused()
  await people.click()
  await page.getByRole('option', { name: /陈工/ }).click()
  await people.press('Escape')
  await save.click()
  await expect(form).toHaveCount(0)
  expect(writes).toMatchObject([{ action: `/${projectId}/basic`, input: { version: 4, input: { contactIds: ['engineer'], contactsUnknown: false, channelIds: [] } } }])
  await expect(page.getByLabel('项目基本信息')).toContainText('陈工')
  await expect(page.getByLabel('项目基本信息')).not.toContainText('关联渠道')
})

test('unavailable-links', { tag: '@候选加载、请求失败和失效选择均禁止保存，重试保留快照供移除' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.contacts.push({ id: 'old', name: '旧联系人' })
  project.channels = [{ id: 'unlinked', fullName: '已取消关联' }]
  const held = Promise.withResolvers<void>()
  await page.route(`**${api}/channels?*`, async route => {
    await held.promise
    return route.fulfill({ status: 503 })
  }, { times: 1 })
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const form = page.getByRole('dialog', { name: '编辑项目资料' })
  const save = form.getByRole('button', { name: '保存修改' })
  const channel = form.getByRole('combobox', { name: '关联渠道' })
  try {
    await expect(channel).toBeDisabled()
    await expect(form.getByText('已取消关联', { exact: true })).toBeVisible()
    await expect(form.getByText(/请移除已失效的联系人/)).toBeVisible()
    await form.getByRole('button', { name: /移除「旧联系人/ }).click()
    await expect(save).toBeDisabled()
  } finally {
    held.resolve()
  }
  const retry = form.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeVisible()
  await expect(save).toBeDisabled()
  await retry.click()
  await expect(form.getByText(/部分渠道已不再关联此客户/)).toBeVisible()
  await expect(save).toBeDisabled()
  await channel.click()
  await expect(page.getByRole('option', { name: '东海信息' })).toBeVisible()
  await expect(page.getByRole('option', { name: /已取消关联/ })).toHaveCount(0)
  await channel.press('Escape')
  await form.getByRole('button', { name: /移除「已取消关联/ }).click()
  await save.click()
  await expect(form).toHaveCount(0)
  expect(writes).toMatchObject([{ input: { input: { contactIds: ['contact'], channelIds: [] } } }])
})

for (const revoked of [false, true]) {
  test(`channels-${revoked ? 'revoked' : 'hidden'}`, { tag: '@无渠道权限或候选返回失权时隐藏渠道，不提交渠道编号' }, async ({ page }) => {
    const { project, metadata, channelReads, writes } = await setup(page)
    metadata.canReadChannels = revoked
    project.channels = revoked ? channels : null
    if (revoked) await page.route(`**${api}/channels?*`, route => route.fulfill({ status: 403 }))
    await page.goto(`/projects/${projectId}`)
    await page.getByRole('button', { name: '编辑项目资料' }).click()
    const form = page.getByRole('dialog', { name: '编辑项目资料' })
    if (revoked) await expect(form.getByText(/权限已变化/)).toBeVisible()
    await expect(form.getByRole('combobox', { name: /渠道/ })).toHaveCount(0)
    await expect(page.getByText(/东海信息|西岭科技/)).toHaveCount(0)
    await form.getByLabel('项目名称').fill('改名保留关联')
    await form.getByRole('button', { name: '保存修改' }).click()
    await expect(form).toHaveCount(0)
    expect(channelReads).toHaveLength(0)
    expect(writes[0].input.input).not.toHaveProperty('channelIds')
    await expect(page.getByLabel('项目基本信息')).not.toContainText('关联渠道')
  })
}

test('fixed-type', { tag: '@已推进的标准项目回显资料，不能跨流程改类型' }, async ({ page }) => {
  const { project, writes } = await setup(page, 4)
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const form = page.getByRole('dialog', { name: '编辑项目资料' })
  await expect(form.getByRole('button', { name: `移除「${project.contacts[0].name}」` })).toBeVisible()
  await expect(form.getByRole('combobox', { name: '项目状态' })).toHaveValue('冲刺')
  const type = form.getByRole('combobox', { name: '项目类型' })
  await expect(type).toHaveValue('接触类')
  await type.click()
  await expect(page.getByRole('option')).toHaveText(['接触类', '其他'])
  await page.getByRole('option', { name: '其他', exact: true }).click()
  await expect(form.getByRole('button', { name: /预签时间/ })).toHaveText('2026 年 12 月 10 日')
  const amount = form.getByLabel('商机金额（元）')
  await expect(amount).toHaveValue(String(project.opportunityAmount))
  await expect(form.getByLabel('预估毛利（元）')).toHaveValue('25')
  await expect(form.getByLabel('预估毛利率')).toHaveValue('25')
  await amount.fill('0.01')
  await form.getByLabel('预估毛利率').fill('100')
  await form.getByRole('button', { name: '保存修改' }).click()
  await expect(page.getByLabel('项目基本信息')).toContainText('其他')
  await expect(page.getByLabel('项目基本信息')).toContainText('0.01')
  await expect(page.getByRole('navigation', { name: '项目阶段' }).getByRole('button')).toHaveCount(6)
  expect(writes[0].input.input).toMatchObject({ projectType: 'other', opportunityAmount: 0.01, estimatedGrossProfit: 0.01 })
})

test('discard-draft', { tag: '@空白可直接关闭；取消、Escape 和后退只有明确放弃后才清除填写' }, async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('link', { name: '返回项目看板' }).click()
  const open = page.getByRole('button', { name: '新建项目' })
  await open.click()
  await expect(page.getByRole('button', { name: '创建项目' })).toBeInViewport()
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await open.click()
  const field = page.getByLabel('项目名称')
  await field.fill('草稿')
  await field.press('Escape')
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(2)
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(field).toHaveValue('草稿')
  await page.goBack()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(page).toHaveURL(`/projects/${projectId}`)
  await page.goForward()
  await open.click()
  await expect(field).toHaveValue('')
})

test('stage-progression', { tag: '@第一阶段可暂存，推进是独立命令；查看历史不丢失下一阶段的修改' }, async ({ page }) => {
  const { writes, metadata, project } = await setup(page)
  metadata.stageLayout = 'vertical'
  project.content.quotes = [{ ...savedQuote(), lines: [], note: '待核价', total: 0, costTotal: 0 }]
  await page.goto(`/projects/${projectId}`)
  const save = page.getByRole('button', { name: '保存阶段' })
  const next = page.getByRole('button', { name: '进入下一阶段' })
  await page.getByRole('textbox', { name: '客户需求' }).fill('升级')
  await page.getByRole('checkbox').check()
  await save.click()
  await expect(save).toBeDisabled()
  await expect(next).toBeDisabled()
  expect(writes[0].input).toMatchObject({ requirement: '升级', budget: '' })
  await expect(page.getByText('还需填写 6 项信息', { exact: true })).toBeVisible()
  await page.getByLabel('预算或资金情况').fill('已落实')
  await expect(page.getByText('还需填写 5 项信息', { exact: true })).toBeVisible()
  for (const [name, value] of Object.entries(discovery)) {
    const input = page.getByRole('textbox', { name })
    await expect(input).toHaveAttribute('required', '')
    await input.fill(value)
  }
  await expect(next).toBeDisabled()
  await save.click()
  await expect(next).toBeEnabled()
  expect(writes[1].input).toEqual({ version: 5, stage: 1, fields: discovery, completedTasks: ['客户需求明确'], requirement: '升级', budget: '已落实' })
  await next.click()
  const field = page.getByRole('textbox', { name: '客户反馈' })
  await field.fill('认可')
  expect(writes[2]).toEqual({ action: `/${projectId}/advance`, input: { version: 6 } })
  await expect(page.getByText('还需确认 1 个事项', { exact: true })).toBeVisible()
  await page.getByRole('checkbox').check()
  await expect(page.getByText('请先保存阶段信息', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /需求识别/ }).click()
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['客户需求', '预算或资金情况', ...Object.keys(discovery)])
  for (const value of ['升级', '已落实', ...Object.values(discovery)]) await expect(page.getByText(value, { exact: true })).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeDisabled()
  const progress = page.getByRole('tab', { name: '项目进展' })
  const currentUrl = page.url()
  await progress.press('ArrowLeft')
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(progress).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(currentUrl)
  const resume = page.getByRole('button', { name: '查看当前阶段' })
  const rollback = page.getByRole('button', { name: '将项目退回此阶段' })
  await expect(page.getByRole('button', { name: '提前完结' })).toHaveCount(0)
  await expect(rollback).toBeDisabled()
  const checklist = (await page.getByText('确认事项', { exact: true }).boundingBox())!
  for (const action of [rollback, resume]) {
    const box = (await action.boundingBox())!
    expect(box.y + box.height).toBeLessThan(checklist.y)
    expect(box.x + box.width / 2).toBeGreaterThan(checklist.x)
  }
  await resume.click()
  expect(writes).toHaveLength(3)
  await expect(field).toHaveValue('认可')
  await expect(page.getByRole('checkbox')).toBeChecked()
  await page.getByRole('tab', { name: '操作记录' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await page.getByRole('tab', { name: '项目进展' }).click()
  await expect(field).toHaveValue('')
})

test('journey-preference', { tag: '@主页个人配置按账号保存项目进展布局，旧链接不覆盖选择，切换不丢阶段草稿' }, async ({ page }) => {
  const { writes } = await setup(page, 2)
  await page.route('**/api/account/profile', route => route.fulfill({ json: { userId: ownerId, role: 'Admin' } }))
  const dialog = page.getByRole('dialog', { name: '个人配置' })
  async function preferences() {
    await page.getByRole('button', { name: '账号菜单' }).click()
    await page.getByRole('menuitem', { name: '个人配置' }).click()
    await expect(dialog.getByText('项目进展布局')).toBeVisible()
  }
  await page.goto('/reports')
  await preferences()
  await expect(dialog.getByRole('radio', { name: '横向（默认）' })).toBeChecked()
  await dialog.getByText('纵向', { exact: true }).click()
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(writes).toHaveLength(0)
  await preferences()
  await dialog.getByText('纵向', { exact: true }).click()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto(`/projects/${projectId}?layout=horizontal`)
  await expect(page.getByText('确认事项', { exact: true })).toBeVisible()
  const field = page.getByRole('textbox', { name: '客户反馈' })
  await field.fill('未保存的方案反馈')
  await preferences()
  await expect(dialog.getByRole('radio', { name: '纵向' })).toBeChecked()
  await dialog.getByText('横向（默认）', { exact: true }).click()
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '项目阶段' }).getByRole('checkbox', { name: '获得关键人支持' })).toBeEnabled()
  await expect(field).toHaveValue('未保存的方案反馈')
  expect(writes).toEqual(['vertical', 'horizontal'].map(stageLayout => ({ action: '/stage-layout', input: { stageLayout } })))
})

test('horizontal-journey', { tag: '@默认横向进展的阶段、勾选和表单逐层排列，查看历史保留草稿' }, async ({ page }) => {
  const { project, writes } = await setup(page, 2)
  project.content.stages[1] = { fields: discovery, completedTasks: stages[0].tasks }
  await page.setViewportSize({ width: desktopMinWidth, height: 768 })
  await page.goto('/projects?view=list')
  await page.getByRole('link', { name: /回归验证项目/ }).click()
  const strip = page.getByRole('navigation', { name: '项目阶段' })
  const buttons = strip.getByRole('button')
  await expect(buttons).toHaveCount(6)
  const first = (await buttons.first().boundingBox())!
  const last = (await buttons.last().boundingBox())!
  expect(last.x).toBeGreaterThan(first.x + first.width)
  expect(last.y).toBeCloseTo(first.y, 0)
  const task = strip.getByRole('checkbox', { name: '获得关键人支持' })
  const field = page.getByRole('textbox', { name: '客户反馈' })
  const node = (await buttons.nth(1).boundingBox())!
  const check = (await task.boundingBox())!
  expect(check.y).toBeGreaterThan(node.y + node.height)
  expect(check.x).toBeGreaterThan(node.x)
  expect(check.x + check.width).toBeLessThanOrEqual(node.x + node.width)
  expect((await field.boundingBox())!.y).toBeGreaterThan(check.y + check.height)
  await expect(strip.getByRole('checkbox', { name: '客户需求明确' })).toBeChecked()
  await expect(buttons.nth(2)).toBeDisabled()
  await expect(strip.getByRole('checkbox', { name: '协助客户立项' })).toBeDisabled()
  await task.check()
  await field.fill('认可方案')
  await buttons.first().click()
  await expect(task).toBeDisabled()
  await expect(task).toBeChecked()
  await buttons.nth(1).click()
  await expect(field).toHaveValue('认可方案')
  expect(writes).toHaveLength(0)
  await page.getByRole('button', { name: '保存阶段' }).click()
  await expect(page.getByRole('button', { name: '保存阶段' })).toBeDisabled()
  expect(writes[0].input).toMatchObject({ stage: 2, completedTasks: ['获得关键人支持'] })
  await page.getByRole('tab', { name: '报价单' }).click()
  await page.getByRole('tab', { name: '项目进展' }).click()
  await expect(task).toBeChecked()
  await page.getByRole('link', { name: '返回项目列表' }).click()
  await expect(page).toHaveURL('/projects?view=list')
})

test('short-journey', { tag: '@简化项目无报价可编辑、保存并推进需求识别，引导采购仍须审批且只能退回第一步' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.stagePath = [1, 4, 6]
  project.projectType = 'under100k'
  project.content.requirement = '客户需求'
  project.content.stages[1] = { fields: discovery, completedTasks: [] }
  await page.goto(`/projects/${projectId}`)
  const timeline = page.getByRole('navigation', { name: '项目阶段' })
  await expect(timeline.getByRole('button')).toHaveCount(3)
  await expect(timeline.getByRole('button', { name: /^1\s*需求识别/ })).toHaveAttribute('aria-current', 'step')
  const save = page.getByRole('button', { name: '保存阶段' })
  const next = page.getByRole('button', { name: '进入下一阶段' })
  await page.getByLabel('预算或资金情况').fill('预算已确认')
  await timeline.getByRole('checkbox', { name: '客户需求明确' }).check()
  await expect(next).toBeDisabled()
  await save.click()
  await next.click()
  expect(writes[0].input).toMatchObject({ stage: 1, budget: '预算已确认', completedTasks: ['客户需求明确'] })
  await expect(timeline.locator('[aria-current=step]')).toHaveAccessibleName(/^2\s*引导采购\s*当前$/)
  for (const name of stages[3].fields) await page.getByRole('textbox', { name }).fill('已确认')
  await timeline.getByRole('checkbox', { name: '厂商/渠道竞合分析' }).check()
  await save.click()
  await expect(page.getByText('可编辑', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '进入项目完结' })).toBeDisabled()
  await expect(page.getByText(/尚无生效报价/)).toBeVisible()
  await expect(page.getByRole('button', { name: '编制报价' })).toBeVisible()
  await page.getByRole('button', { name: '回退项目阶段' }).click()
  const target = page.getByRole('combobox', { name: '退回到' })
  await expect(target).toHaveValue('需求识别')
  await target.click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: '需求识别' }).click()
  await page.getByRole('button', { name: '确认回退' }).click()
  await expect(timeline.locator('[aria-current=step]')).toHaveAccessibleName(/^1\s*需求识别\s*当前$/)
  for (const [name, value] of Object.entries(discovery)) await expect(page.getByRole('textbox', { name })).toHaveValue(value)
  expect(writes.at(-1)?.input.targetStage).toBe(1)
})

test('stage-rollback', { tag: '@选择历史阶段只切换查看，确认回退后才改变项目阶段并复用已保存内容' }, async ({ page }) => {
  const { project, writes } = await setup(page, 4)
  project.content.stages[2] = { fields: { 客户反馈: '已认可' }, completedTasks: ['获得关键人支持'] }
  await page.goto(`/projects/${projectId}`)
  const inputs = page.getByRole('main').getByRole('textbox')
  await expect(inputs).toHaveCount(4)
  const boxes = await inputs.evaluateAll((fields) => fields.map((field) => field.getBoundingClientRect().toJSON()))
  for (const [index, box] of boxes.entries()) {
    expect(box.x).toBeCloseTo(boxes[0].x)
    expect(box.width).toBeCloseTo(boxes[0].width)
    if (index > 0) expect(box.top).toBeGreaterThan(boxes[index - 1].bottom)
  }
  const timeline = page.getByRole('navigation', { name: '项目阶段' })
  const previous = timeline.getByRole('button', { name: /^2\s*价值认可\s*已完成$/ })
  await expect(previous.locator('svg')).toHaveCount(1)
  const dialog = page.getByRole('dialog', { name: '回退项目阶段' })
  await page.getByRole('button', { name: '回退项目阶段' }).click()
  await expect(dialog.getByRole('combobox', { name: '退回到' })).toHaveValue('推动立项')
  await dialog.getByRole('button', { name: '取消' }).click()
  await previous.click()
  await expect(timeline.locator('[aria-current=step]')).toContainText('引导采购')
  await page.getByRole('button', { name: '将项目退回此阶段' }).click()
  await expect(dialog).toContainText('从「引导采购」退回到「价值认可」')
  expect(writes).toHaveLength(0)
  await dialog.getByRole('button', { name: '确认回退' }).click()
  await expect(dialog).toHaveCount(0)
  const current = timeline.locator('[aria-current=step]')
  await expect(current).toHaveAccessibleName(/^2\s*价值认可\s*当前$/)
  await expect(current.locator('svg')).toHaveCount(0)
  await expect(timeline.getByRole('button', { name: /引导采购/ })).toBeDisabled()
  await expect(page.getByRole('textbox', { name: '客户反馈' })).toHaveValue('已认可')
  await expect(page.getByRole('checkbox', { name: '获得关键人支持' })).toBeChecked()
  expect(writes).toEqual([{ action: `/${projectId}/rollback`, input: { version: 4, targetStage: 2 } }])
})

test('analysis', { tag: '@三环和三表联动，独立存档、预览保留草稿，完结后只读' }, async ({ page }) => {
  const { project, writes } = await setup(page, 4)
  const latest = savedQuote(2, '机房改造')
  latest.lines.push({ ...latest.lines[0], name: '配套安装', amount: 0, unitPrice: 0, costPrice: 0 })
  project.content.quotes.push(latest, { ...savedQuote(3), lines: [], total: 0, costTotal: 0 })
  const saved = { projectId, version: 0, canEdit: true, closed: false, items: {} }
  const archive = { version: 2, time: Date.now(), goals: ['business', 'process', 'nextPlan'] }
  await page.route(`**${api}/${projectId}/analysis/history`, route => route.fulfill({ json: { archives: saved.version >= 2 ? [archive] : [] } }))
  await page.route(`**${api}/${projectId}/analysis/archives/2`, route => route.fulfill({ json: {
    ...archive, projectId, stage: 4, userName: '王晓', name: project.name, items: saved.items,
  } }))
  await page.route(`**${api}/${projectId}/analysis`, route => {
    const request = route.request()
    if (request.method() === 'PUT') {
      const { version, items, archive } = request.postDataJSON()
      expect(archive).toBe(saved.version === 1)
      expect(request.headers()['x-csrf-token']).toBe('project-csrf')
      expect(version).toBe(saved.version)
      expect(items.process).toEqual({ text: '客户采用公开招标', achieved: true })
      expect(items.business.achieved).toBe(true)
      expect(items.nextPlan).toEqual({ text: '周五核实采购进度', achieved: true })
      expect(Object.keys(items)).toHaveLength(14)
      saved.items = items
      saved.version++
    }
    return route.fulfill({ json: saved })
  })
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('tab', { name: '项目分析(C631S)' }).click()
  const facts = page.getByRole('group', { name: '项目基本信息' })
  await expect(facts).toContainText('最近报价产品：')
  await expect(facts.getByText('机房改造', { exact: true })).toHaveCount(1)
  await expect(facts).not.toContainText(/网络设备|交换机|配套安装/)
  const matrix = page.getByRole('table', { name: /要素分析|趋赢力判断|策略制定及下一步计划/ })
  await expect(matrix).toHaveCount(3)
  await expect(page.getByRole('heading', { name: /历史项目.*档案|策略计划记录|附件/ })).toHaveCount(0)
  await expect(matrix.first().getByRole('columnheader')).toHaveText(['分析维度', '分析要素', '信息录入', '目标是否达成'])
  await expect(matrix.locator('th[scope=rowgroup] strong')).toHaveText(['C', '6', '3(F)', '1(W)', 'S'])
  await expect(matrix.locator('th[scope=row] strong')).toHaveText(['高质量教练', '项目流程', '项目需求', '决策链', '技术认可', '竞争对手', '合作伙伴', '关系', '技术', '商务', '项目决定力', '风险', '赢单策略', '下一步计划'])
  await expect(matrix.getByRole('textbox')).toHaveCount(14)
  await expect(matrix.getByRole('switch')).toHaveCount(14)
  const rings = page.getByRole('group', { name: '目标达成情况' }).getByRole('img')
  await expect(rings).toHaveCount(3)
  await expect(page.getByText('低赢率', { exact: true })).toBeVisible()
  const process = matrix.getByRole('textbox', { name: '项目流程' })
  const check = matrix.getByRole('switch', { name: /项目流程/ })
  const save = page.getByRole('button', { name: '保存分析' })
  await expect(save).toBeDisabled()
  await expect(check).toBeDisabled()
  await process.fill('客户采用公开招标')
  await check.press('Space')
  await expect(rings.first()).toHaveAccessibleName(/流程: 已达成/)
  await matrix.getByRole('textbox', { name: '商务' }).fill('已确认商务条件')
  await matrix.getByRole('switch', { name: /商务/ }).press('Space')
  await expect(rings.nth(1)).toHaveAccessibleName(/商务: 已达成/)
  const plan = page.getByRole('textbox', { name: '下一步计划' })
  await plan.fill('周五核实采购进度')
  await page.getByRole('switch', { name: /下一步计划/ }).press('Space')
  await expect(page.getByText('0W1F', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '项目进展' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(check).toBeChecked()
  await expect(plan).toHaveValue('周五核实采购进度')
  await save.click()
  await expect(page.getByText('项目分析已保存')).toBeVisible()
  await expect(save).toBeDisabled()
  await expect(process).toHaveValue('客户采用公开招标')
  await expect(page.getByText('暂无存档记录')).toBeVisible()
  const archiveButton = page.getByRole('button', { name: '存档当前数据' })
  await archiveButton.click()
  const preview = page.getByRole('button', { name: /查看存档 2/ })
  await expect(preview).toBeVisible()
  await expect(archiveButton).toBeDisabled()
  await plan.fill('新的待办')
  await preview.click()
  const dialog = page.getByRole('dialog', { name: '历史存档' })
  await expect(dialog).toContainText('周五核实采购进度')
  await expect(dialog).not.toContainText('新的待办')
  await page.keyboard.press('Escape')
  await expect(plan).toHaveValue('新的待办')
  await page.getByRole('button', { name: '取消修改' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(plan).toHaveValue('周五核实采购进度')
  expect(writes).toHaveLength(0)
  Object.assign(project, { stage: 7, result: 'won', completedDate: date })
  project.content.quotes[0] = approvedQuote()
  Object.assign(saved, { canEdit: false, closed: true })
  await page.reload()
  await expect(facts).toContainText('生效报价产品：')
  await expect(facts.getByText('网络设备', { exact: true })).toBeVisible()
  await expect(facts).not.toContainText(/机房改造|交换机/)
  await expect(page.getByText('客户采用公开招标', { exact: true })).toBeVisible()
  await expect(matrix.getByText('周五核实采购进度', { exact: true })).toBeVisible()
  await expect(matrix.getByRole('textbox')).toHaveCount(0)
  await expect(matrix.getByRole('switch')).toHaveCount(0)
  await expect(preview).toBeVisible()
  await expect(archiveButton).toHaveCount(0)
  await expect(page.getByRole('button', { name: '保存分析' })).toHaveCount(0)
})

async function selectAllOptions(field: Locator, ...names: string[]) {
  const page = field.page()
  await field.click()
  await expect(page.getByRole('option')).toHaveCount(names.length)
  for (const name of names) await page.getByRole('option', { name }).click()
  await field.press('Escape')
}

test('followup', { tag: '@无渠道权限只选客户联系人，下一步计划可留空，保存后仍在原项目且不推进阶段' }, async ({ page }) => {
  const { project, metadata, writes } = await setup(page)
  metadata.isAdmin = false
  metadata.canReadChannels = false
  project.channels = null
  await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('tab', { name: '跟进记录' }).click()
  await expect(page.getByText('暂无跟进记录')).toBeVisible()
  const add = page.getByRole('button', { name: '新增跟进' })
  await add.click()
  const dialog = page.getByRole('dialog', { name: '新增跟进' })
  const day = dialog.getByRole('button', { name: /跟进日期/ })
  const people = dialog.getByRole('combobox', { name: '客户联系人' })
  await expect(people).toBeEnabled()
  await expect(dialog.getByRole('combobox', { name: /渠道/ })).toHaveCount(0)
  const details = dialog.getByLabel('跟进内容')
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  await expect(day).toHaveText('2026 年 12 月 11 日')
  await dialog.getByRole('button', { name: '清除选择' }).click()
  await details.fill('   ')
  await save.click()
  await expect(dialog.getByText('请选择跟进日期')).toBeVisible()
  await expect(dialog.getByText('请填写跟进内容')).toBeVisible()
  expect(writes).toHaveLength(0)
  await day.click()
  await page.getByRole('button', { name: date, exact: true }).click()
  await details.fill('  已确认需求  ')
  await selectAllOptions(people, '客户代表')
  await save.click()
  const list = page.getByRole('list', { name: '跟进记录' })
  await expect(list).toContainText('已确认需求')
  await expect(list.locator('time')).toHaveAttribute('datetime', date)
  await expect(list).toContainText('星期四')
  await expect(list).not.toContainText('下一步计划')
  await expect(list).toContainText('客户代表')
  expect(writes).toEqual([{ action: `/${projectId}/follow-ups`, input: {
    version: 4, date, contactIds: ['contact'], channels: [], content: '已确认需求', nextPlan: '',
  } }])
  await add.click()
  await selectAllOptions(people, '客户代表')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(dialog.getByRole('button', { name: '移除「客户代表」' })).toBeVisible()
  await details.fill('完成沟通')
  await dialog.getByLabel('下一步计划').fill('安排演示')
  await save.click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await page.reload()
  await expect(page.getByText('共 2 条', { exact: true })).toBeVisible()
  await expect(list.getByText('最新', { exact: true })).toHaveCount(1)
  const latest = list.getByRole('listitem').first()
  await expect(latest).toContainText('最新')
  await expect(latest.locator('dt').filter({ hasText: /跟进内容|下一步计划/ })).toHaveText(['跟进内容', '下一步计划'])
  const values = latest.locator('dd').filter({ hasText: /完成沟通|安排演示/ })
  await expect(values).toHaveText(['完成沟通', '安排演示'])
  const layout = await values.evaluateAll((nodes) => nodes.map((node) => ({
    left: node.getBoundingClientRect().left,
    belowTitle: node.getBoundingClientRect().top >= node.previousElementSibling!.getBoundingClientRect().bottom,
  })))
  expect(layout.every((field) => field.belowTitle)).toBe(true)
  expect(layout[1].left).toBeCloseTo(layout[0].left, 0)
  await expect(list.getByRole('listitem').last()).toContainText('已确认需求')
  await page.getByRole('tab', { name: '项目进展' }).click()
  await expect(page.getByRole('heading', { name: '需求识别' })).toBeVisible()
})

test('unknown-contact-followup', { tag: '@编辑选择未知替换全部联系人，清空不能保存，跟进仍须选择真实渠道及其联系人' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.contacts = contacts.map(({ id, name }) => ({ id, name }))
  project.channels = [channels[1]]
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  const edit = page.getByRole('dialog', { name: '编辑项目资料' })
  const people = edit.getByRole('combobox', { name: /联系人/ })
  const save = edit.getByRole('button', { name: '保存修改' })
  await people.click()
  await page.getByRole('option', { name: '未知', exact: true }).click()
  await people.press('Escape')
  await expect(edit.getByRole('button', { name: /移除「(客户代表|陈工)/ })).toHaveCount(0)
  await edit.getByRole('button', { name: '清除选择：联系人' }).click()
  await save.click()
  await expect(people).toBeFocused()
  expect(writes).toHaveLength(0)
  await people.click()
  await page.getByRole('option', { name: '未知', exact: true }).click()
  await people.press('Escape')
  await save.click()
  await expect(page.getByLabel('项目基本信息')).toContainText('未知')
  expect(writes).toMatchObject([{ action: `/${projectId}/basic`, input: { input: { contactIds: [], contactsUnknown: true, channelIds: ['west'] } } }])

  await page.getByRole('tab', { name: '跟进记录' }).click()
  await page.getByRole('button', { name: '新增跟进' }).click()
  const dialog = page.getByRole('dialog', { name: '新增跟进' })
  await expect(dialog.getByRole('combobox', { name: '客户联系人' })).toBeDisabled()
  await dialog.getByLabel('跟进内容').fill('渠道沟通')
  const submit = dialog.getByRole('button', { name: '保存', exact: true })
  await submit.click()
  await expect(dialog.getByText('客户联系人和渠道至少选择一项。')).toBeVisible()
  expect(writes).toHaveLength(1)
  await selectAllOptions(dialog.getByRole('combobox', { name: /^渠道(?!联系人)/ }), '西岭科技')
  await selectAllOptions(dialog.getByRole('combobox', { name: /渠道联系人.*西岭科技/ }), '周总')
  await submit.click()
  await expect(dialog).toHaveCount(0)
  expect(writes[1]).toEqual({ action: `/${projectId}/follow-ups`, input: {
    version: 5, date, content: '渠道沟通', nextPlan: '', contactIds: [], channels: [{ channelId: 'west', contactIds: ['zhou'] }],
  } })
})

test('followup-links', { tag: '@跟进仅选项目有效关联，客户和渠道可同时多选，取消渠道清空该行且重选时须重新选人' }, async ({ page }) => {
  const { project, writes } = await setup(page)
  project.contacts.push({ id: 'engineer', name: '陈工' }, { id: 'old', name: '失效联系人' })
  project.channels = [...channels, { id: 'removed', fullName: '已删除渠道' }]
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  await page.goto(`/projects/${projectId}`)
  await page.getByRole('tab', { name: '跟进记录' }).click()
  await page.getByRole('button', { name: '新增跟进' }).click()
  const dialog = page.getByRole('dialog', { name: '新增跟进' })
  const people = dialog.getByRole('combobox', { name: '客户联系人' })
  const linked = dialog.getByRole('combobox', { name: '渠道', exact: true })
  const east = dialog.getByRole('combobox', { name: /渠道联系人.*东海信息/ })
  const west = dialog.getByRole('combobox', { name: /渠道联系人.*西岭科技/ })
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  await dialog.getByLabel('跟进内容').fill('联合拜访')
  await save.click()
  await expect(people).toBeFocused()
  await expect(dialog.getByRole('combobox', { name: /渠道联系人/ })).toHaveCount(0)
  await selectAllOptions(people, '客户代表', '陈工')
  await selectAllOptions(linked, '东海信息', '西岭科技')
  await selectAllOptions(east, '刘经理', '林工')
  await selectAllOptions(west, '周总')
  const selectedWest = dialog.getByRole('button', { name: '移除「周总」' })
  await expect(selectedWest).toBeVisible()
  await dialog.getByRole('button', { name: '移除「西岭科技」' }).click()
  await expect(west).toHaveCount(0)
  await linked.click()
  await page.getByRole('option', { name: '西岭科技' }).click()
  await linked.press('Escape')
  await expect(west).toBeVisible()
  await expect(selectedWest).toHaveCount(0)
  await save.click()
  await expect(west).toBeFocused()
  expect(writes).toHaveLength(0)
  await selectAllOptions(west, '周总')
  await save.click()
  await expect(dialog).toHaveCount(0)
  expect(writes).toEqual([{ action: `/${projectId}/follow-ups`, input: {
    version: 4, date, content: '联合拜访', nextPlan: '', contactIds: ['contact', 'engineer'],
    channels: [
      { channelId: 'east', contactIds: ['liu', 'lin'] }, { channelId: 'west', contactIds: ['zhou'] },
    ],
  } }])
  const history = page.getByRole('list', { name: '跟进记录' })
  for (const name of ['客户代表', '陈工', '东海信息', '刘经理', '林工', '西岭科技', '周总']) await expect(history).toContainText(name)
})

for (const [id, mode] of [['stage', '阶段'], ['details', '资料'], ['completion', '完结']]) {
  test(`conflict-${id}`, { tag: `@${mode}版本冲突后同版本和读取失败保留本地输入，只有最新版本解除写锁` }, async ({ page }) => {
    const { project, writes, conflictNextWrite } = await setup(page, mode === '完结' ? 6 : 1)
    const stale = structuredClone(project)
    await page.goto(`/projects/${projectId}`)
    if (mode === '资料') await page.getByRole('button', { name: '编辑项目资料' }).click()
    const input = mode === '完结' ? page.getByRole('radio', { name: '无效' })
      : page.getByRole('textbox', { name: mode === '资料' ? '项目名称' : '客户需求' })
    const submit = page.getByRole('button', { name: mode === '资料' ? '保存修改' : '保存阶段' })
    if (mode === '完结') await input.check()
    else await input.fill('仅在本地的输入')
    conflictNextWrite()
    await submit.click()
    const reload = page.getByRole('button', { name: '刷新最新数据' })
    await expect(reload).toBeVisible()
    for (const status of [200, 503]) {
      await page.route(`**${api}/${projectId}`, (route) => route.fulfill({ status, json: stale }), { times: 1 })
      const response = page.waitForResponse((res) => res.url().endsWith(`/${projectId}`) && res.status() === status)
      await reload.click()
      await response
      await expect(reload).toBeEnabled()
      if (mode === '完结') await expect(input).toBeChecked()
      else await expect(input).toHaveValue('仅在本地的输入')
      await expect(submit).toBeDisabled()
    }
    await reload.click()
    await expect(reload).toHaveCount(0)
    if (mode === '完结') await expect(input).not.toBeChecked()
    else if (mode === '阶段') await expect(input).toHaveValue('')
    else await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(writes).toHaveLength(1)
  })
}

test('early-closing', { tag: '@需求识别未填完且无报价可提前进入完结，忽略旧赢单草稿，保存无效并确认后才只读' }, async ({ page }) => {
  const { project, metadata, writes } = await setup(page)
  metadata.isAdmin = false
  project.content.stages[6] = { fields: { 项目结果: 'won' }, completedTasks: [], salesOrderIds: ['o1'] }
  project.salesOrders = [orders[0]]
  await page.clock.setFixedTime(new Date('2026-12-11T06:00:00Z'))
  await page.goto(`/projects/${projectId}`)
  const early = page.getByRole('button', { name: '提前完结' })
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toBeDisabled()
  await page.getByRole('textbox', { name: '客户需求' }).fill('仅部分填写')
  await expect(early).toBeDisabled()
  await page.getByRole('button', { name: '保存阶段' }).click()
  await early.click()
  const dialog = page.getByRole('dialog', { name: '提前完结' })
  await expect(dialog).toContainText('直接进入「项目完结」')
  await expect(dialog).toContainText('只能选择「输单」或「无效」')
  await expect(dialog).toContainText('仍可编辑或回退')
  await dialog.getByRole('button', { name: '进入项目完结' }).click()
  const timeline = page.getByRole('navigation', { name: '项目阶段' })
  await expect(timeline.getByRole('button')).toHaveCount(2)
  await expect(timeline.getByRole('button').first()).toHaveAccessibleName(/^1\s*需求识别$/)
  await expect(timeline.locator('[aria-current=step]')).toHaveAccessibleName(/^6\s*项目完结\s*当前$/)
  await expect(early).toHaveCount(0)
  await expect(timeline.getByRole('group', { name: '项目完结确认事项' })).toHaveCount(0)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await expect(page.getByRole('combobox', { name: /关联销售订单/ })).toHaveCount(0)
  await expect(page.getByText(/SO-001/)).toHaveCount(0)
  await expect(page.getByRole('radio', { name: '输单' })).not.toBeChecked()
  await expect(page.getByRole('radio', { name: '无效' })).not.toBeChecked()
  await expect(page.getByLabel('实际签约金额')).toHaveCount(0)
  await expect(page.getByLabel('项目总结')).toHaveCount(0)
  const complete = page.getByRole('button', { name: '确认完结' })
  await expect(complete).toBeDisabled()
  await page.getByRole('button', { name: '回退项目阶段' }).click()
  const target = page.getByRole('combobox', { name: '退回到' })
  await expect(target).toHaveValue('需求识别')
  await target.click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: '需求识别' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
  await page.getByRole('radio', { name: '无效' }).check()
  await page.getByRole('tab', { name: '操作记录' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page.getByRole('radio', { name: '无效' })).toBeChecked()
  await page.getByRole('button', { name: '保存阶段' }).click()
  await expect(complete).toBeEnabled()
  expect(project.result).toBe('open')
  await complete.click()
  await page.getByRole('dialog', { name: '确认完结' }).getByRole('button', { name: '确认完结' }).click()
  await expect(page.getByRole('heading', { name: '项目已完结' })).toBeVisible()
  await expect(page.getByText('无效', { exact: true })).toBeVisible()
  await expect(timeline.getByRole('button')).toHaveCount(2)
  await expect(timeline.getByRole('button').first()).toHaveAccessibleName(/^1\s*需求识别$/)
  await expect(page.getByRole('button', { name: /保存阶段|提前完结|回退项目阶段/ })).toHaveCount(0)
  expect(writes.slice(1)).toEqual([
    { action: `/${projectId}/early-closing`, input: { version: 5 } },
    { action: `/${projectId}/stage`, input: { version: 6, stage: 6, completedTasks: [], fields: { 项目结果: 'invalid' } } },
    { action: `/${projectId}/complete`, input: { version: 7 } },
  ])
})

test('early-closing-pending', { tag: '@简化流程审批中仅明确确认才同时撤回指定报价，提交时锁定，纵向保留原编号并可退回来源' }, async ({ page }) => {
  const { project, metadata, writes } = await setup(page, 4)
  metadata.stageLayout = 'vertical'
  project.ownerId = 'other'
  project.projectType = 'renewal'
  project.stagePath = [1, 4, 6]
  const pending = approvedQuote()
  pending.status = 'pending'
  pending.steps[1].status = 'pending'
  pending.steps[1].decidedAt = null
  project.content.quotes = [pending, savedQuote(2)]
  await page.goto(`/projects/${projectId}`)
  const early = page.getByRole('button', { name: '提前完结' })
  await expect(page.getByRole('button', { name: '进入项目完结' })).toBeDisabled()
  await expect(page.getByRole('button', { name: '回退项目阶段' })).toBeDisabled()
  await early.click()
  const dialog = page.getByRole('dialog', { name: '提前完结' })
  await expect(dialog).toContainText('BJ0001 正在审批中')
  await expect(dialog).toContainText('撤回该报价单并终止审批')
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(writes).toHaveLength(0)
  await early.click()
  const held = Promise.withResolvers<void>()
  await page.route(`**${api}/${projectId}/early-closing`, async route => {
    await held.promise
    await route.fallback()
  }, { times: 1 })
  try {
    await dialog.getByRole('button', { name: '撤回报价并进入完结' }).click()
    await expect(dialog).toHaveAttribute('aria-busy', 'true')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  } finally {
    held.resolve()
  }
  await expect(page.getByRole('radio', { name: '输单' })).toBeVisible()
  expect(writes).toEqual([{ action: `/${projectId}/early-closing`, input: { version: 4, withdrawQuoteId: pending.id } }])
  const timeline = page.getByRole('navigation', { name: '项目阶段' })
  await expect(timeline.getByRole('button')).toHaveCount(3)
  const source = timeline.getByRole('button', { name: /^2\s*引导采购$/ })
  await expect(source).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByRole('radio', { name: '赢单' })).toHaveCount(0)
  await source.click()
  await page.getByRole('button', { name: '将项目退回此阶段' }).click()
  await page.getByRole('button', { name: '确认回退' }).click()
  await expect(timeline.locator('[aria-current=step]')).toHaveAccessibleName(/^2\s*引导采购\s*当前$/)
  await expect(early).toBeEnabled()
  expect(writes.at(-1)?.input).toEqual({ version: 5, targetStage: 4 })
})

test('early-closing-conflict', { tag: '@提前完结冲突后关闭弹窗仍锁定旧版本，刷新后重核权限和已通过报价' }, async ({ page }) => {
  const { project, metadata, writes, conflictNextWrite } = await setup(page, 5)
  metadata.isAdmin = false
  await page.goto(`/projects/${projectId}`)
  const early = page.getByRole('button', { name: '提前完结' })
  const dialog = page.getByRole('dialog', { name: '提前完结' })
  await early.click()
  await expect(dialog).toContainText('已通过的报价单 BJ0001 将保持不变')
  const confirm = dialog.getByRole('button', { name: '进入项目完结' })
  conflictNextWrite()
  await confirm.click()
  await expect(dialog.getByRole('button', { name: '刷新最新数据' })).toBeVisible()
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(early).toBeDisabled()
  project.ownerId = 'other'
  await page.getByRole('button', { name: '刷新最新数据' }).click()
  await expect(page.getByText(/仅项目负责人或管理员可推进或完结项目/)).toBeVisible()
  await expect(early).toHaveCount(0)
  project.ownerId = ownerId
  project.version++
  await page.getByRole('button', { name: '刷新项目' }).click()
  await early.click()
  await confirm.click()
  await expect(page.getByRole('radio', { name: '输单' })).toBeVisible()
  await expect(page.getByText('生效报价', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('实际签约金额')).toHaveCount(0)
  expect(writes).toEqual([4, 6].map(version => ({ action: `/${projectId}/early-closing`, input: { version } })))
})

test('stage-scope', { tag: '@缺少历史和报价仍可正常推进，赢单须搜索关联同客户订单，确认后由服务端登记日期' }, async ({ page }) => {
  const { project, writes, orderReads, metadata } = await setup(page, 5)
  metadata.isAdmin = false
  await page.route('**/api/account/profile', route => route.fulfill({ json: {
    userId: ownerId, role: 'User', permissions: ['projects.access', 'salesOrders.access'],
  } }))
  project.content.quotes = []
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  await page.goto(`/projects/${projectId}`)
  const save = page.getByRole('button', { name: '保存阶段' })
  const next = page.getByRole('button', { name: '进入项目完结' })
  await page.getByRole('textbox', { name: '投标策略' }).fill('按期递交')
  await page.getByRole('checkbox', { name: '标书检查及投标预演' }).check()
  await expect(next).toBeDisabled()
  await save.click()
  await next.click()
  const win = page.getByRole('radio', { name: '赢单' })
  await expect(win).toBeEnabled()
  expect(orderReads).toHaveLength(0)
  await win.check()
  await expect(page.getByLabel(/实际签约金额|实际签约日期|完结日期|项目总结/)).toHaveCount(0)
  await expect(page.getByRole('group', { name: '项目完结确认事项' })).toHaveCount(0)
  const complete = page.getByRole('button', { name: '确认完结' })
  await expect(complete).toBeDisabled()
  await expect(page.getByText(/赢单需至少关联一张销售订单/)).toBeVisible()
  await expect(save).toBeDisabled()
  const field = page.getByRole('combobox', { name: /关联销售订单/ })
  await field.fill('机房')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: /SO-001/ }).click()
  await field.fill('SO-002')
  await page.getByRole('option', { name: /维保服务/ }).click()
  await field.press('Escape')
  const rows = page.getByRole('table', { name: '销售订单明细' })
  await expect(rows).toContainText('2026-12-08')
  await expect(rows).toContainText('1.1030 CNY')
  await expect(page.getByText('合计：100.0030 CNY')).toBeVisible()
  await expect(complete).toBeDisabled()
  await save.click()
  await expect(complete).toBeEnabled()
  await expect(rows.getByRole('link')).toHaveText(['SO-001', 'SO-002'])
  await complete.click()
  const dialog = page.getByRole('dialog', { name: '确认完结' })
  await expect(dialog).toContainText('赢单')
  await expect(dialog).toContainText('SO-001')
  await expect(dialog).toContainText('SO-002')
  await expect(dialog).toContainText('合计：100.0030 CNY')
  await expect(dialog).not.toContainText(/\d{4}-\d{2}-\d{2}|NaN/)
  await dialog.getByRole('button', { name: '确认完结' }).click()
  await expect(page.getByRole('heading', { name: '项目已完结' })).toBeVisible()
  expect(writes.map(({ action }) => action)).toEqual(['stage', 'advance', 'stage', 'complete'].map(action => `/${projectId}/${action}`))
  expect(writes[2].input).toEqual({ version: 6, stage: 6, fields: { 项目结果: 'won' }, completedTasks: [], salesOrderIds: ['o1', 'o2'] })
  expect(writes[3].input).toEqual({ version: 7 })
  await expect(field).toHaveCount(0)
  await expect(rows.getByRole('link')).toHaveText(['SO-001', 'SO-002'])
  await expect(rows.getByRole('link', { name: 'SO-001' })).toHaveAttribute('href', '/sales-orders?orderId=o1')
  expect(project).toMatchObject({ result: 'won', completedDate: serverClosingDate })
  await expect(page.getByRole('heading', { name: '完结日期' }).locator('..').locator('p')).toHaveText(serverClosingDate)
})

test('win-order-permission', { tag: '@无订单权限不能沿用赢单草稿，不请求订单且仍可改为无效并完结' }, async ({ page }) => {
  const { project, metadata, orderReads, writes } = await setup(page, 6)
  metadata.isAdmin = false
  project.salesOrders = null
  project.content.stages[6] = { fields: { 项目结果: 'won' }, completedTasks: [] }
  await page.route('**/api/account/profile', route => route.fulfill({ json: {
    userId: ownerId, role: 'User', permissions: ['projects.access'],
  } }))
  await page.goto(`/projects/${projectId}`)
  await expect(page.getByRole('radio', { name: '赢单' })).toBeDisabled()
  await expect(page.getByText(/赢单需要销售订单查看权限/)).toBeVisible()
  await expect(page.getByRole('combobox', { name: /关联销售订单/ })).toHaveCount(0)
  const complete = page.getByRole('button', { name: '确认完结' })
  await expect(complete).toBeDisabled()
  await page.getByRole('radio', { name: '无效' }).check()
  await page.getByRole('button', { name: '保存阶段' }).click()
  await complete.click()
  await page.getByRole('dialog').getByRole('button', { name: '确认完结' }).click()
  await expect(page.getByRole('heading', { name: '项目已完结' })).toBeVisible()
  expect(orderReads).toHaveLength(0)
  expect(writes.map(write => write.input)).toEqual([
    { version: 4, stage: 6, fields: { 项目结果: 'invalid' }, completedTasks: [] }, { version: 5 },
  ])
})

test('win-order-draft', { tag: '@候选读取失败保留草稿，移除失效项后可保存，冲突重载新订单而不重写' }, async ({ page }) => {
  const { project, writes, conflictNextWrite } = await setup(page, 6)
  const saved = { fields: { 项目结果: 'won' }, completedTasks: [], salesOrderIds: ['o1', 'expired'] }
  project.content.stages[6] = saved
  project.salesOrders = [orders[0]]
  await page.route(`**${api}/${projectId}/sales-order-options`, route => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto(`/projects/${projectId}`)
  const save = page.getByRole('button', { name: '保存阶段' })
  const complete = page.getByRole('button', { name: '确认完结' })
  const field = page.getByRole('combobox', { name: /关联销售订单/ })
  const rows = page.getByRole('table', { name: '销售订单明细' })
  await expect(rows.getByRole('link')).toHaveText('SO-001')
  await expect(field).toBeDisabled()
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText(/请移除已失效的销售订单/)).toBeVisible()
  await field.click()
  await expect(page.getByRole('option', { name: /已失效/ })).toHaveCount(0)
  await page.getByRole('option', { name: /SO-002/ }).click()
  await field.press('Escape')
  await expect(save).toBeDisabled()
  await expect(complete).toBeDisabled()
  await page.getByRole('button', { name: /移除「订单 2 .*已失效/ }).click()
  await expect(save).toBeEnabled()
  await page.getByRole('button', { name: '清除选择', exact: true }).click()
  await expect(save).toBeDisabled()
  await selectAllOptions(field, 'SO-001', 'SO-002')
  conflictNextWrite()
  await save.click()
  await expect(page.getByRole('button', { name: '刷新最新数据' })).toBeVisible()
  await expect(save).toBeDisabled()
  await expect(rows.getByRole('link')).toHaveText(['SO-001', 'SO-002'])
  project.salesOrders = [{ ...orders[1], amount: '1.00' }]
  project.content.stages[6] = { ...saved, salesOrderIds: ['o2'] }
  project.stageReady = project.canComplete = true
  await page.getByRole('button', { name: '刷新最新数据' }).click()
  await expect(complete).toBeEnabled()
  await expect(rows.getByRole('link')).toHaveText('SO-002')
  await expect(rows).toContainText('1.1030 CNY')
  await complete.click()
  await expect(page.getByRole('dialog', { name: '确认完结' })).toContainText('1.1030 CNY')
  expect(writes).toEqual([{ action: `/${project.id}/stage`, input: { version: 4, stage: 6, fields: saved.fields,
    completedTasks: [], salesOrderIds: ['o1', 'o2'] } }])
})

test('completion-dark', { tag: '@最小桌面宽度夜间切换结果、保存和确认，完结后历史只读' }, async ({ page }) => {
  const { project, writes, metadata } = await setup(page, 5)
  metadata.stageLayout = 'vertical'
  project.stageReady = true
  project.content.stages[5] = { fields: { 投标策略: '按期递交' }, completedTasks: stages[4].tasks }
  project.content.quotes.push(savedQuote(2, '机房改造', 110))
  project.opportunityAmount = 900.5
  await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'dark'))
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  await page.goto(`/projects/${projectId}`)
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark')
  const profit = page.getByRole('group', { name: '项目毛利' })
  await expect(profit).toContainText(/含税成本\s*[¥￥]80\.00/)
  await expect(profit).toContainText(/毛利金额\s*[¥￥]40\.00/)
  await expect(profit).toContainText(/毛利率\s*33\.33%/)
  await page.getByRole('button', { name: '进入项目完结' }).click()
  await expect(page.getByRole('heading', { name: '项目完结' })).toBeVisible()
  await expect(profit).toHaveCount(0)
  await page.getByRole('radio', { name: '赢单' }).check()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  const ordersField = page.getByRole('combobox', { name: /关联销售订单/ })
  await selectAllOptions(ordersField, 'SO-001', 'SO-002')
  await page.getByRole('radio', { name: '输单' }).check()
  await expect(ordersField).toHaveCount(0)
  await page.getByRole('radio', { name: '赢单' }).check()
  await expect(ordersField).toBeEnabled()
  await expect(page.getByRole('table', { name: '销售订单明细' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '保存阶段' })).toBeDisabled()
  await page.getByRole('radio', { name: '输单' }).check()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  const submit = page.getByRole('button', { name: '确认完结' })
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(submit).toBeDisabled()
  await page.getByRole('button', { name: '保存阶段' }).click()
  await expect(submit).toBeEnabled()
  expect(project.result).toBe('open')
  await submit.click()
  await page.getByRole('dialog').getByRole('button', { name: '确认完结' }).click()
  await expect(page.getByRole('heading', { name: '项目结果' }).locator('..').locator('p')).toHaveText('输单')
  expect(writes).toEqual([
    { action: `/${projectId}/advance`, input: { version: 4 } },
    { action: `/${projectId}/stage`, input: { version: 5, stage: 6, completedTasks: [], fields: { 项目结果: 'lost' } } },
    { action: `/${projectId}/complete`, input: { version: 6 } },
  ])
  await page.getByRole('button', { name: /制定投标策略/ }).click()
  await expect(page.getByRole('button', { name: /编辑项目资料|保存阶段|退回此阶段|回退项目阶段/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查看完结结果' })).toBeVisible()
  await expect(page.locator('dd').filter({ hasText: /900\.50/ })).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeDisabled()
  await page.getByRole('tab', { name: '跟进记录' }).click()
  await expect(page.getByRole('button', { name: '新增跟进' })).toHaveCount(0)
})

test('renewal-project', { tag: '@为真实客户和多位联系人新建续费项目，编辑商机金额后返回原搜索结果' }, async ({ page }) => {
  await loginAdmin(page)
  const suffix = crypto.randomUUID().slice(0, 8)
  const customers = await page.request.get('/api/customers')
  const headers = { 'X-CSRF-TOKEN': (await customers.json()).requestToken }
  const fullName = `建档回归客户 ${suffix}`
  const customer = await page.request.post('/api/customers', { headers, data: { fullName, registrationStatus: 'normal' } })
  expect(customer.status()).toBe(201)
  const { id } = await customer.json()
  for (const [name, phone] of [['陈工', '00000000'], ['周工', '00000001']]) {
    const contact = await page.request.post(`/api/customers/${id}/contacts`, { headers, data: { name, phones: [phone] } })
    expect(contact.status()).toBe(201)
  }
  const name = `续费项目 ${suffix}`
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  await page.goto('/projects?view=list')
  const search = page.getByPlaceholder('搜索项目、客户或项目编号')
  await search.fill(name)
  await search.press('Enter')
  await expect(page.getByText('没有符合条件的记录')).toBeVisible()
  await page.getByRole('button', { name: '新建项目' }).click()
  const form = page.getByRole('dialog', { name: '新建项目' })
  await form.getByLabel('项目名称').fill(name)
  await form.getByPlaceholder('搜索客户名称').fill(fullName)
  await page.getByRole('option', { name: fullName, exact: true }).click()
  await form.getByRole('combobox', { name: '项目状态' }).click()
  await page.getByRole('option', { name: '冲刺' }).click()
  await form.getByRole('combobox', { name: '项目类型' }).click()
  await page.getByRole('option', { name: '续费' }).click()
  const people = form.getByRole('combobox', { name: /联系人/ })
  await people.click()
  await page.getByRole('option', { name: '陈工' }).click()
  await page.getByRole('option', { name: '周工' }).click()
  await people.press('Escape')
  await expect(form.getByPlaceholder('客户暂无关联渠道')).toBeDisabled()
  await form.getByRole('button', { name: /预签时间/ }).click()
  await page.getByRole('button', { name: '2026-12-18', exact: true }).click()
  const amount = page.getByLabel('商机金额（元）')
  await amount.fill('1234')
  await form.getByLabel('预估毛利率').fill('20')
  await expect(form.getByLabel('预估毛利（元）')).toHaveValue('246.8')
  await form.getByRole('button', { name: '创建项目' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const timeline = page.getByRole('navigation', { name: '项目阶段' })
  await expect(timeline.getByRole('button')).toHaveCount(3)
  await expect(timeline.getByRole('button', { name: /^2\s*引导采购/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '编制报价' })).toBeVisible()
  await expect(page.locator('dd').filter({ hasText: /1,234\.00/ })).toBeVisible()
  await expect(page.getByLabel('项目基本信息')).toContainText('陈工、周工')
  await page.getByRole('button', { name: '编辑项目资料' }).click()
  await expect(amount).toHaveValue('1234')
  await expect(page.getByRole('button', { name: /预签时间/ })).toHaveText('2026 年 12 月 18 日')
  await expect(page.getByRole('combobox', { name: '项目状态' })).toHaveValue('冲刺')
  await expect(page.getByRole('combobox', { name: '项目类型' })).toHaveValue('续费')
  await amount.clear()
  await amount.press('Escape')
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(amount).toHaveValue('')
  const save = page.getByRole('button', { name: '保存修改' })
  await save.click()
  await expect(page.getByText(/请先填写商机金额/)).toBeVisible()
  await amount.fill('1')
  await page.getByLabel('预估毛利（元）').fill('0.2')
  await save.click()
  await expect(page.locator('dd').filter({ hasText: /1\.00$/ })).toBeVisible()
  const href = new URL(page.url()).pathname
  await page.getByRole('link', { name: '返回项目列表' }).click()
  await expect(search).toHaveValue(name)
  const row = page.getByRole('list', { name: '项目列表' }).getByRole('link').filter({ hasText: name })
  await expect(row).toHaveAttribute('href', href)
  await expect(row).toContainText('陈工、周工')
})
