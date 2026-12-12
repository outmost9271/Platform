import { expect, test, type Page } from '@playwright/test'
import type {
  ApprovalConfiguration,
  ProjectDetail,
  ProjectMetadata,
  ProjectQuote,
} from '../../src/components/projects/projectApi'
import { loginAdmin } from './helpers'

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
    stages: [{ number: 5, name: '制定投标策略', fields: [], tasks: [] }],
  }
  const project = projectFixture()
  await page.route(`**${api}/**`, (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.slice(api.length)
    if (request.method() === 'GET') {
      if (path === '/metadata') return route.fulfill({ json: metadata })
      if (path === '/approval-settings') return route.fulfill({ json: { version: 1, steps } })
      if (path === `/${project.id}`) return route.fulfill({ json: project })
    }
    throw new Error(`意外请求：${request.method()} ${path}`)
  })
  return project
}

test('报价漏填时保存和提交均定位到单价，明确的零元行可随正额报价保存并提交', async ({ page }) => {
  const project = await setup(page, 'owner')
  const writes: string[] = []
  await page.route(`**${api}/${project.id}/quote**`, (route) => {
    const request = route.request()
    const body = request.postDataJSON()
    expect(request.headers()['x-csrf-token']).toBe('approval-test')
    expect(body.version).toBe(project.version)
    writes.push(request.method())
    if (request.method() === 'PUT') {
      expect(body.lines).toEqual([line, { ...line, name: '赠送服务', unitPrice: 0 }])
      project.content.quotes[0].lines = body.lines
    } else {
      expect(request.url()).toMatch(/\/quote\/submit$/)
      submitQuote(project)
    }
    project.version++
    return route.fulfill({ json: project })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/projects/${project.id}?tab=quote&edit=1`)
  await page.getByRole('button', { name: '添加明细' }).click()
  await page.getByLabel('产品 / 服务', { exact: true }).nth(1).fill('赠送服务')
  const prices = page.getByLabel('含税单价 (元)', { exact: true })
  const price = prices.nth(1)
  await expect(price).toHaveValue('')
  await price.fill('15')
  await price.clear()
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
  await save.click()
  await expect(page.getByText('报价草稿已保存', { exact: true })).toBeVisible()
  await submit.click()
  await expect(page.getByText(/报价审批中，内容已锁定/)).toBeVisible()
  await expect(prices).toHaveCount(0)
  expect(writes).toEqual(['PUT', 'PUT', 'POST'])
})

test('带历史轮次的地址只读，编辑入口只对应最新草稿', async ({ page }) => {
  const project = await setup(page, 'owner')
  const draft = project.content.quotes[0]
  project.content.quotes = [{ ...draft, status: 'rejected' }, { ...draft, revision: 2 }]
  await page.goto(`/projects/${project.id}?tab=quote&rev=1&edit=1`)
  await expect(page.getByText('XM21-R1', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '编辑草稿' })).toHaveCount(0)
  await expect(page.getByLabel('含税单价 (元)', { exact: true })).toHaveCount(0)
  await page.getByText(/^R2 \(/).click()
  await expect(page.getByRole('button', { name: '编辑草稿' })).toBeVisible()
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
  await page.getByRole('button', { name: project.name }).click()
  await page.getByRole('button', { name: '通过并交下一级' }).click()
  await expect(page.getByText(/当前报价不处于待您审批状态/)).toBeVisible()
  await page.getByRole('button', { name: '返回审批列表' }).click()
  await expect(page.getByText('共 20 条待办')).toBeVisible()
  await expect(page.getByRole('button', { name: '审批', exact: true })).toHaveCount(20)
  await expect(page.getByText('当前没有待您审批的报价')).toHaveCount(0)
  expect(requests.slice(-2)).toEqual([2, 1])
})

test('审批详情停留期间末页被其他会话处理，返回时重新计算页码', async ({ page }) => {
  const project = await setup(page, 'reviewer')
  let total = 21
  const requests = await mockPending(page, project, () => total)
  await page.getByRole('button', { name: '2', exact: true }).click()
  await page.getByRole('button', { name: project.name }).click()
  const back = page.getByRole('button', { name: '返回审批列表' })
  await expect(back).toBeVisible()
  total = 20
  await back.click()
  await expect(page.getByText('共 20 条待办')).toBeVisible()
  await expect(page.getByRole('button', { name: project.name })).toHaveCount(0)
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
  await expect(page.getByRole('button', { name: '待审批项目 41' })).toBeVisible()
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  total = 40
  await refresh.click()
  await expect(page.getByText('共 1 条待办')).toBeVisible()
  await expect(page.getByRole('button', { name: '待审批项目 1', exact: true })).toBeVisible()
  expect(requests.slice(-3)).toEqual([3, 2, 1])

  // A missing slice on a valid page is not proof that the queue is empty.
  await page.route(`**${api}/approvals?*`, (route) => route.fulfill({ json: { items: [], total } }), { times: 1 })
  await refresh.click()
  const retry = page.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeVisible()
  const empty = page.getByText('当前没有待您审批的报价')
  await expect(empty).toHaveCount(0)
  total = 0
  await retry.click()
  await expect(empty).toBeVisible()
})

test('窄屏同屏核对层级和审批人，调整后保存并在桌面表格中回显', async ({ page }) => {
  await setup(page, 'owner', true)
  const writes: ApprovalConfiguration[] = []
  await page.route(`**${api}/approval-settings`, (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    expect(route.request().method()).toBe('PUT')
    const input = route.request().postDataJSON()
    writes.push(input)
    return route.fulfill({ json: { ...input, version: 2 } })
  })
  await page.setViewportSize({ width: 360, height: 560 })
  await page.goto('/projects/settings')
  const name = page.getByLabel('层级名称 1', { exact: true })
  const approver = page.getByLabel('审批人 1', { exact: true })
  await expect(name).toHaveValue('初审')
  await name.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await expect(name).toBeInViewport({ ratio: 0.99 })
  await expect(approver).toBeInViewport({ ratio: 0.99 })
  const down = page.getByRole('button', { name: '下移' }).first()
  await expect(down).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('button', { name: '删除层级' }).first()).toBeDisabled()
  await name.fill('复核')
  await approver.fill('复核人员')
  await page.getByRole('option', { name: '复核人员' }).click()
  await down.click()
  await expect(name).toHaveValue('终审')
  await expect(approver).toHaveValue('终审人员')
  await page.getByRole('button', { name: '保存配置' }).click()
  await expect(page.getByText('报价审批设置已保存')).toBeVisible()
  expect(writes).toEqual([{ version: 1, steps: [steps[1], { label: '复核', userId: 'alternate' }] }])
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.getByRole('columnheader', { name: '审批人' })).toBeVisible()
  await expect(page.getByRole('row').last().getByLabel('审批人 2')).toHaveValue('复核人员')
})

test('普通审批人在窄屏可查看层级和审批人但无修改入口', async ({ page }) => {
  await setup(page, 'reviewer')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/settings')
  await expect(page.getByLabel('层级名称 1')).toBeDisabled()
  const approver = page.getByLabel('审批人 1')
  await expect(approver).toBeDisabled()
  await expect(approver).toHaveValue('初审人员')
  await expect(approver).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByRole('button', { name: /上移|下移|删除层级|添加审批层级|保存配置/ })).toHaveCount(0)
})
