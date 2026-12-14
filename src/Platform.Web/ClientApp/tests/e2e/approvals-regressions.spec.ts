import { expect, test, type Page } from '@playwright/test'
import type {
  ApprovalConfiguration,
  ProjectDetail,
  ProjectMetadata,
  ProjectQuote,
} from '../../src/components/projects/projectApi'
import { desktopMinWidth } from '../../src/utils/breakpoints'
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

function projectFixture(): ProjectDetail {
  const quote: ProjectQuote = {
    revision: 1, status: 'draft', lines: [line], note: '', total: line.unitPrice,
    customerName: '', submittedBy: null, submittedAt: null, steps: [],
  }
  return {
    id: '01900000-0000-7000-8000-000000000021', code: 'XM21', name: '末页报价项目', stage: 5, result: 'open',
    expectedDate: date, createdAt: date, updatedAt: date, ownerId: 'owner', ownerName: users[0].name,
    customerId: 'customer', customerName: '报价测试客户', source: 'sales', leadId: null, leadCode: null,
    completedDate: null, version: 1, stageReady: false, canComplete: false,
    content: { requirement: '', budget: '', stages: {}, quotes: [quote], events: [], completionNote: '' },
  }
}

function submitQuote(project: ProjectDetail) {
  const quote = project.content.quotes[0]
  quote.status = 'pending'
  quote.customerName = project.customerName
  quote.submittedBy = project.ownerId
  quote.submittedAt = date
  quote.steps = steps.map((step, index) => ({
    ...step, userName: users[index + 1].name, status: index ? 'waiting' : 'pending', opinion: '', decidedAt: null,
  }))
}

async function setup(page: Page, userId: string, isAdmin = false) {
  await loginAdmin(page)
  const metadata: ProjectMetadata = {
    userId, isAdmin, canApprove: userId === 'reviewer' || isAdmin, requestToken: 'approval-test', users,
    stages: [
      { number: 1, name: '需求识别', fields: [], tasks: ['确认需求'] },
      { number: 5, name: '制定投标策略', fields: [], tasks: [] },
    ],
  }
  const project = projectFixture()
  await page.route(`**${api}/**`, (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.slice(api.length)
    if (request.method() === 'GET') {
      if (path === '/metadata') return route.fulfill({ json: metadata })
      if (path === '/customers') return route.fulfill({ json: [] })
      if (path === '/approval-settings') return route.fulfill({ json: { version: 1, steps } })
      if (path === `/${project.id}`) return route.fulfill({ json: project })
    }
    throw new Error(`意外请求：${request.method()} ${path}`)
  })
  return project
}

function badge(page: Page, text: string) {
  return page.locator('.mantine-Badge-root').filter({ hasText: text })
}

test('新建来源、详情操作和阶段按钮对齐标题首行，历史提示与返回按钮同行', async ({ page }) => {
  const project = await setup(page, 'owner')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/projects/new')
  await expectCenteredRow(page.getByRole('heading', { name: '新建项目' }), badge(page, '项目来源：销售新建'))

  project.stage = 1
  project.source = 'lead'
  project.leadCode = 'XS21'
  project.content.quotes = []
  await page.goto(`/projects/${project.id}`)
  await expectCenteredRow(
    page.getByRole('heading', { name: project.name }), badge(page, '未完结'),
    page.getByRole('button', { name: '刷新', exact: true }), page.getByRole('button', { name: '编辑基本信息' }),
    page.getByRole('link', { name: '返回项目列表' }),
  )
  await expectCenteredRow(page.getByText('项目来源：线索转换'), badge(page, 'XS21'))
  await expect(badge(page, 'XS21')).toHaveCSS('height', '20px')
  await expectCenteredRow(
    page.getByRole('heading', { name: '需求识别' }), page.getByRole('button', { name: /修改需求/ }),
    page.getByRole('heading', { name: '阶段事项' }),
  )

  project.stage = 5
  await page.reload()
  await expectCenteredRow(
    page.getByRole('heading', { name: '投标策略与材料' }), page.getByRole('button', { name: '保存阶段信息' }),
    page.getByRole('heading', { name: '报价审批', exact: true }),
  )
  await expect(badge(page, '已完成')).toHaveCSS('height', '20px')
  await page.getByRole('button', { name: '需求识别' }).click()
  const history = page.getByRole('alert').filter({ hasText: '正在查看历史阶段' })
  await expectCenteredRow(
    history.locator('svg'), history.getByText(/正在查看历史阶段/), history.getByRole('button', { name: '返回当前阶段' }),
  )
  await page.getByRole('tab', { name: '基本信息' }).click()
  await expect(badge(page, 'XS21')).toHaveCount(2)
  await expectCenteredRow(page.getByText('来源线索', { exact: true }), badge(page, 'XS21').last())
})

test('评审页长客户名不挤走首行操作，多行审批说明的图标对齐首行', async ({ page }) => {
  const project = await setup(page, 'reviewer')
  project.customerName = 'Customer'.repeat(20)
  submitQuote(project)
  project.content.quotes[0].steps[1].label = '跨部门联合报价终审'.repeat(8)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/projects/${project.id}?mode=review&rev=1`)
  await expectCenteredRow(
    page.getByRole('heading', { name: project.name }), badge(page, '待我审批').first(),
    page.getByRole('link', { name: '项目详情' }), page.getByRole('button', { name: '返回项目' }).first(),
  )
  await expect(badge(page, 'XM21-R1')).toHaveCSS('height', '20px')
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  const customer = page.getByText(`报价客户快照：${project.customerName}`)
  await expect(customer).toBeVisible()
  expect(await customer.evaluate((node) =>
    node.getBoundingClientRect().right <= innerWidth && node.scrollWidth <= node.clientWidth)).toBe(true)
  const hint = page.getByText(/本级通过后将交由/)
  await expect(hint.locator('svg')).toBeVisible()
  const { lines, offset } = await hint.evaluate((node) => {
    const icon = node.querySelector('svg')!.getBoundingClientRect()
    const rect = node.getBoundingClientRect()
    const lineHeight = parseFloat(getComputedStyle(node).lineHeight)
    return { lines: rect.height / lineHeight, offset: Math.abs(icon.top + icon.height / 2 - rect.top - lineHeight / 2) }
  })
  expect(lines).toBeGreaterThan(1.5)
  expect(offset).toBeLessThan(1)
})

test('完结选项圆点、双栏标题和关键流程时间以首行为准，不受下方说明影响', async ({ page }) => {
  const project = await setup(page, 'owner')
  project.canComplete = project.stageReady = true
  project.content.quotes[0].status = 'approved'
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/projects/${project.id}?mode=complete`)
  for (const label of ['赢单', '输单', '无效']) {
    const card = page.getByRole('radio', { name: new RegExp(`^${label}`) })
    await expectCenteredRow(card.locator('.mantine-RadioIndicator-indicator'), card.getByText(label, { exact: true }))
  }

  project.stage = 6
  project.result = 'won'
  project.completedDate = date
  project.content.events = [
    { time: date, type: 'create', userId: 'owner', userName: '张三', description: '创建记录。'.repeat(24) },
  ]
  await page.goto(`/projects/${project.id}`)
  await expectCenteredRow(
    page.getByRole('heading', { name: '项目基本信息' }), page.getByRole('heading', { name: '关键流程记录' }),
    page.getByRole('button', { name: '查看全部操作记录' }),
  )
  await expectCenteredRow(page.getByText(/^2026-12-10 \d{2}:\d{2}$/), badge(page, '创建项目'), page.getByText('张三'))
})

test('报价漏填时保存和提交均定位到单价，明确的零元行可随正额报价保存并提交', async ({ page }) => {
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
      submitQuote(project)
    }
    project.version++
    return route.fulfill({ json: project })
  })
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto(`/projects/${project.id}?tab=quote&edit=1`)
  const draftTotal = page.getByText(/^本次草稿合计（含税）：/)
  await expect(draftTotal).toHaveText(/100\.00$/)
  await expect(page.getByText(/当前报价总额|已保存 · 第|含税报价总额/)).toHaveCount(0)
  await page.getByRole('button', { name: '添加明细' }).click()
  await page.getByLabel('产品 / 服务', { exact: true }).nth(1).fill('赠送服务')
  const prices = page.getByLabel('含税单价 (元)', { exact: true })
  const price = prices.nth(1)
  await expect(price).toHaveValue('')
  await expect(draftTotal).toHaveText(/：—$/)
  await price.fill('15')
  await expect(draftTotal).toHaveText(/115\.00$/)
  await price.clear()
  await expect(draftTotal).toHaveText(/：—$/)
  const save = page.getByRole('button', { name: '保存报价', exact: true })
  const submit = page.getByRole('button', { name: '提交审批', exact: true })
  for (const button of [save, submit]) {
    await button.click()
    await expect(price).toBeFocused()
    await expect(price).toBeInViewport({ ratio: 0.95 })
    await expect(price).toHaveAccessibleDescription(/2.*含税单价.*必填/)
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
  await expect(page.getByText(/报价总额须大于 0/)).toBeVisible()
  expect(writes).toEqual([])
  await prices.first().fill(String(line.unitPrice))
  await expect(draftTotal).toHaveText(/120\.50$/)
  await expect(page.getByText(/100\.00/)).toHaveCount(0)
  await save.click()
  await expect(page.getByText('报价草稿已保存', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '返回项目', exact: true }).first().click()
  await expect(draftTotal).toHaveCount(0)
  await page.getByRole('button', { name: '编辑草稿' }).click()
  await expect(draftTotal).toHaveText(/120\.50$/)
  await expect(price).toHaveValue('0')
  await submit.click()
  await expect(page.getByText(/报价审批中，内容已锁定/)).toBeVisible()
  await expect(prices).toHaveCount(0)
  expect(writes).toEqual(['PUT', 'PUT', 'POST'])
})

test('不存在的报价轮次不回退到当前可编辑或可审批版本，超过三轮使用选择器', async ({ page }) => {
  const project = await setup(page, 'owner')
  const draft = project.content.quotes[0]
  project.content.quotes = Array.from({ length: 6 }, (_, i) => ({ ...draft, revision: i + 1, status: i === 5 ? 'draft' : 'rejected' }))
  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  await page.goto(`/projects/${project.id}?tab=quote`)
  await expect(page.getByRole('combobox', { name: '报价轮次快照' })).toHaveValue(/R6/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const query of ['tab=quote&edit=1&rev=7', 'mode=review&rev=bad']) {
    await page.goto(`/projects/${project.id}?${query}`)
    await expect(page.getByRole('alert').filter({ hasText: '未找到对应记录' })).toBeVisible()
    await expect(page.getByRole('button', { name: '保存报价' })).toHaveCount(0)
    await expect(page.getByText(/XM21-R6/)).toHaveCount(0)
  }
})

test('带历史轮次的地址只读，编辑入口只对应最新草稿', async ({ page }) => {
  const project = await setup(page, 'owner')
  const draft = project.content.quotes[0]
  project.content.quotes = [
    { ...draft, status: 'rejected', submittedAt: date, lines: [{ ...line, unitPrice: 80 }], total: 80 },
    { ...draft, revision: 2 },
  ]
  await page.goto(`/projects/${project.id}?tab=quote&rev=1&edit=1`)
  await expect(page.getByText('XM21-R1', { exact: true })).toBeVisible()
  await expect(page.getByText('第 1 轮含税合计')).toBeVisible()
  await expect(page.getByText(/120\.50|本次草稿合计/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑草稿' })).toHaveCount(0)
  await expect(page.getByLabel('含税单价 (元)', { exact: true })).toHaveCount(0)
  await page.getByText(/^R2 \(/).click()
  await expect(page.getByText('第 2 轮含税合计')).toBeVisible()
  await expect(page.getByText(/80\.00/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑草稿' })).toBeVisible()
  await page.getByRole('tab', { name: '操作记录' }).click()
  await expect(page.getByText(/已保存 · 第|120\.50/)).toHaveCount(0)
  await page.getByRole('tab', { name: '阶段推进' }).click()
  await expect(page.getByText(/^已保存 · 第 2 轮报价：.*120\.50$/)).toBeVisible()
})

test('我已处理分别说明我的决定和整单状态，包括后续驳回、流转和终审通过', async ({ page }) => {
  const project = await setup(page, 'reviewer')
  submitQuote(project)
  const cases = [
    ['approved', 'rejected', '通过', '已驳回'],
    ['approved', 'pending', '通过', '审批中'],
    ['approved', 'approved', '通过', '已通过'],
    ['rejected', 'rejected', '驳回', '已驳回'],
  ] as const
  const items = cases.map(([decision, status], index) => {
    const quote = structuredClone(project.content.quotes[0])
    quote.status = status
    quote.steps[0].status = decision
    quote.steps[0].decidedAt = date
    if (decision === 'approved') {
      quote.steps[1].status = status
      quote.steps[1].decidedAt = status === 'pending' ? null : date
    }
    return { id: `project-${index}`, name: `已处理项目 ${index}`, code: `XM${index}`, version: 2, quote }
  })
  await page.route(`**${api}/approvals?*`, (route) => {
    expect(new URL(route.request().url()).searchParams.get('handled')).toBe('true')
    return route.fulfill({ json: { items, total: items.length } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/projects/approvals?handled=true')
  const inbox = page.getByRole('table', { name: '我已处理' })
  await expect(inbox.getByRole('columnheader', { name: '我的决定' })).toBeVisible()
  await expect(inbox.getByRole('columnheader', { name: '整单状态' })).toBeVisible()
  for (const [index, [, , mine, overall]] of cases.entries()) {
    const { id, name, quote } = items[index]
    const row = inbox.getByRole('row').filter({ hasText: name })
    await expect(row.getByText(`我已${mine}`, { exact: true })).toBeVisible()
    await expect(row.getByText(overall, { exact: true })).toBeVisible()
    await expect(row.getByRole('link', { name: `查看 ${name} R${quote.revision}` })).toHaveAttribute(
      'href', `/projects/${id}?view=quote&revision=${quote.revision}&from=approvals`)
  }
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

test('直达审批等待权限时不假选项目，未获审批权限仍能只读查看设置', async ({ page }) => {
  await setup(page, 'owner')
  const metadata = Promise.withResolvers<void>()
  await page.route(`**${api}/metadata`, async (route) => {
    await metadata.promise
    await route.fallback()
  })
  await page.goto('/projects/approvals')
  const selected = page.getByRole('tab', { selected: true })
  try {
    await expect(page.locator('[aria-busy="true"] .mantine-Skeleton-root').first()).toBeVisible()
    await expect(page.getByRole('tab', { name: '项目列表' })).toBeVisible()
    await expect(page.getByRole('tab', { name: '线索池' })).toBeVisible()
    await expect(selected).toHaveCount(0)
    await expect(page.getByRole('link', { name: '查看审批设置' })).toHaveCount(0)
  } finally {
    metadata.resolve()
  }
  await expect(page.getByRole('alert').filter({ hasText: '缺少报价审批权限' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '报价审批' })).toHaveCount(0)
  await expect(selected).toHaveCount(0)
  await page.getByRole('link', { name: '查看审批设置' }).click()
  await expect(page.getByText('仅管理员可修改审批路线。')).toBeVisible()
  await expect(selected).toHaveCount(0)
  await expect(page.getByRole('button', { name: '保存设置' })).toHaveCount(0)
})

test('同键复核已确认的空待办时全程保留空态，不插入列表骨架', async ({ page }) => {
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

test('审批第 21 项后重读第一页，仍显示其余 20 条待办', async ({ page }) => {
  const project = await setup(page, 'reviewer')
  let total = 21
  const requests = await mockPending(page, project, () => total)
  await page.route(`**${api}/${project.id}/quote/decision`, (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ version: 1, revision: 1, step: 0, approve: true })
    const quote = project.content.quotes[0]
    quote.steps[0].status = 'approved'
    quote.steps[0].decidedAt = date
    quote.steps[1].status = 'pending'
    project.version++
    total--
    return route.fulfill({ json: project })
  })
  await page.getByRole('button', { name: '2', exact: true }).click()
  const review = page.getByRole('link', { name: `去审批 ${project.name} R1` })
  await expect(review).toHaveAttribute('href', `/projects/${project.id}?view=quote&revision=1&from=approvals`)
  await review.click()
  await page.getByRole('button', { name: '驳回', exact: true }).click()
  await expect(page.getByLabel('审批意见')).toBeFocused()
  await page.getByRole('button', { name: '通过并交下一级' }).click()
  await expect(page.getByText(/当前报价不处于待您审批状态/)).toBeVisible()
  await page.getByRole('button', { name: '返回审批列表' }).click()
  await expect(page.getByText('共 20 条待审批记录')).toBeVisible()
  await expect(page.getByRole('link', { name: /^去审批 / })).toHaveCount(20)
  await expect(page.getByText('暂无待我审批的报价')).toHaveCount(0)
  expect(requests.slice(-2)).toEqual([2, 1])
})

test('审批详情停留期间末页被其他会话处理，返回时重新计算页码', async ({ page }) => {
  const project = await setup(page, 'reviewer')
  let total = 21
  const requests = await mockPending(page, project, () => total)
  await page.getByRole('button', { name: '2', exact: true }).click()
  await page.getByRole('link', { name: `去审批 ${project.name} R1` }).click()
  const back = page.getByRole('button', { name: '返回审批列表' }).first()
  await expect(back).toBeVisible()
  total = 20
  await back.click()
  await expect(page.getByText('共 20 条待审批记录')).toBeVisible()
  await expect(page.getByRole('link', { name: `去审批 ${project.name} R1` })).toHaveCount(0)
  expect(requests.slice(-2)).toEqual([2, 1])
})

test('并发处理使 41 条待办连续缩页，最后一条消失后才显示空态', async ({ page }) => {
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

test('最小桌面宽度下同屏核对层级和审批人，调整后保存并按新顺序回显', async ({ page }) => {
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
  expect(writes).toEqual([{ version: 1, steps: [steps[1], { label: '复核', userId: 'alternate' }] }])
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.getByLabel('第 2 级名称', { exact: true })).toHaveValue('复核')
  await expect(page.getByRole('combobox', { name: '第 2 级审批人', exact: true })).toHaveValue('复核人员')
})

test('审批设置定位首错，末级重复显示冲突层级，调序和改选后重新核对', async ({ page }) => {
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
  expect(writes).toEqual([{ version: 1, steps: [steps[1], steps[0], { label: '复核', userId: 'alternate' }] }])
})

test('未配置时从两级开始编排，插入和删除不丢失后续输入，达到十级停止添加', async ({ page }) => {
  await setup(page, 'owner', true)
  await page.route(`**${api}/approval-settings`, (route) => {
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: { version: 1, steps: [] } })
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

test('审批设置冲突后保留本地值和提交锁，只接受更新版本，不自动重放保存', async ({ page }) => {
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
    if (reads < 4) return route.fulfill({ json: { version: 1, steps } })
    return route.fulfill({ json: { version: 2, steps: [steps[1], steps[0]] } })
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
  expect(writes).toEqual([{ version: 1, steps: [{ label: '本地初审', userId: 'reviewer' }, steps[1]] }])
})

test('普通审批人可查看层级和审批人但无修改入口', async ({ page }) => {
  await setup(page, 'reviewer')
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto('/projects/settings')
  await expect(page.getByText('只读', { exact: true })).toBeVisible()
  await expect(page.getByText('初审', { exact: true })).toBeVisible()
  await expect(page.getByText('初审人员', { exact: true })).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /上移|下移|删除第|插入|添加一级|保存设置/ })).toHaveCount(0)
})
