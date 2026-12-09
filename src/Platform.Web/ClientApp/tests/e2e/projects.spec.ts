import { expect, test, type Page } from '@playwright/test'
import type { ProjectDetail, ProjectMetadata } from '../../src/components/projects/projectApi'
import { loginAdmin } from './helpers'

const api = '/api/sales-projects'
const projectId = '01900000-0000-7000-8000-000000000001'
const ownerId = '01900000-0000-7000-8000-000000000002'
const reviewerId = '01900000-0000-7000-8000-000000000003'
const customerId = '01900000-0000-7000-8000-000000000004'
const stages = [
  { number: 1, name: '需求识别', fields: [], tasks: ['客户需求已梳理'] },
  { number: 2, name: '价值认可', fields: ['客户反馈'], tasks: ['已记录客户反馈'] },
  { number: 3, name: '推动立项', fields: ['立项安排'], tasks: ['已确认客户立项安排'] },
  { number: 4, name: '引导采购', fields: ['采购方式'], tasks: ['采购方式已明确'] },
  { number: 5, name: '制定投标策略', fields: ['投标策略'], tasks: ['投标策略已制定'] },
]
const date = '2026-12-10'

function projectAt(stage = 1): ProjectDetail {
  return {
    id: projectId,
    code: 'XM123456789ABC',
    name: '回归验证项目',
    stage,
    result: 'open',
    expectedDate: date,
    createdAt: `${date}T02:00:00Z`,
    updatedAt: `${date}T02:00:00Z`,
    ownerId,
    ownerName: '负责销售',
    customerId,
    customerName: '回归验证客户',
    source: 'sales',
    leadId: null,
    leadCode: null,
    completedDate: null,
    version: 4,
    stageReady: false,
    canComplete: false,
    content: { requirement: '建设需求', budget: '预算说明', stages: {}, quotes: [], events: [], completionNote: '' },
  }
}

async function mockProject(
  page: Page,
  project: ProjectDetail,
  actor: { userId: string; isAdmin: boolean; canApprove: boolean }
) {
  const metadata: ProjectMetadata = {
    ...actor,
    requestToken: 'project-csrf',
    stages,
    users: [
      { id: ownerId, name: '负责销售' },
      { id: reviewerId, name: '一级审批人' },
    ],
  }
  let addConflict = false
  const writes: { action: string; input: Record<string, unknown> }[] = []
  await page.route(`**${api}**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const action = url.pathname.slice(api.length)
    if (request.method() === 'GET') {
      if (action === '/metadata') return route.fulfill({ json: metadata })
      if (action === '/approval-settings') return route.fulfill({ json: { version: 1, steps: [] } })
      if (action === '/customers') return route.fulfill({ json: [{ id: customerId, name: project.customerName }] })
      if (action === `/${project.id}`) return route.fulfill({ json: project })
    } else {
      const input = request.postDataJSON()
      expect(request.headers()['x-csrf-token']).toBe('project-csrf')
      writes.push({ action, input })
      if (addConflict) {
        addConflict = false
        project.version++
        project.content.stages[1] = { fields: {}, completedTasks: [] }
        return route.fulfill({ status: 409, json: { message: '项目已被其他操作更新' } })
      }
      expect(input.version).toBe(project.version)
      if (action.endsWith('/stage')) {
        project.content.stages[project.stage] = { fields: input.fields, completedTasks: input.completedTasks }
        project.stageReady = stages[project.stage - 1].tasks.every((task) => input.completedTasks.includes(task))
      } else if (action.endsWith('/advance')) {
        expect(project.stageReady).toBe(true)
        project.stage++
        project.stageReady = false
      } else if (action.endsWith('/quote/decision')) {
        expect(input).toMatchObject({ revision: 2, step: 0, approve: false, opinion: '需补充报价说明' })
        const quote = project.content.quotes[1]
        quote.status = 'rejected'
        quote.steps[0].status = 'rejected'
        quote.steps[0].opinion = input.opinion
      } else if (action.endsWith('/complete')) {
        expect(project.canComplete).toBe(true)
        project.stage = 6
        project.stageReady = false
        project.canComplete = false
        project.result = input.result
        project.completedDate = input.date
        project.content.completedBy = ownerId
        project.content.completionNote = input.note
      } else throw new Error(`意外请求：${request.method()} ${url.pathname}`)
      project.version++
      return route.fulfill({ json: project })
    }
    throw new Error(`意外请求：${request.method()} ${url.pathname}`)
  })
  return {
    writes,
    conflictNextWrite: () => {
      addConflict = true
    },
  }
}

test('项目列表刷新失败保留结果，重试后可继续搜索', async ({ page }) => {
  await loginAdmin(page)
  const project = projectAt()
  await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  let failNextLoad = false
  const recover = { ...project, name: '重试后更新的项目' }
  let current = project
  await page.route((url) => url.pathname === api, async (route) => {
    if (failNextLoad) {
      failNextLoad = false
      current = recover
      return route.fulfill({ status: 503, json: { message: '暂时不可用' } })
    }
    const search = new URL(route.request().url()).searchParams.get('search')
    const items = !search || current.name.includes(search) ? [current] : []
    return route.fulfill({ json: { items, total: items.length, page: 1 } })
  })

  await page.goto('/projects')
  const previous = page.getByRole('link', { name: project.name, exact: true })
  await expect(previous).toBeVisible()
  failNextLoad = true
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  const retry = page.getByRole('button', { name: '重试', exact: true })
  await expect(retry).toBeVisible()
  await expect(previous).toBeVisible()
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByRole('link', { name: recover.name, exact: true })).toBeVisible()

  const searchRequest = page.waitForRequest((request) => {
    const url = new URL(request.url())
    return url.pathname === api && url.searchParams.get('search') === '不存在的项目'
  })
  await page.getByPlaceholder('搜索项目名称、编号或客户名称').fill(' 不存在的项目 ')
  await searchRequest
  await expect(page.getByRole('link', { name: recover.name, exact: true })).toHaveCount(0)
})

test('阶段保存与推进分离，版本冲突保留输入并须显式刷新', async ({ page }) => {
  await loginAdmin(page)
  const project = projectAt()
  const fixture = await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.goto(`/projects/${projectId}`)
  const task = page.getByRole('checkbox', { name: '客户需求已梳理' })
  const save = page.getByRole('button', { name: '保存', exact: true })
  const advance = page.getByRole('button', { name: '进入价值认可' })
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await expect(advance).toBeDisabled()
  await task.check()
  await expect(advance).toBeDisabled()
  fixture.conflictNextWrite()
  await save.click()
  await expect(page.getByText('数据已被更新')).toBeVisible()
  await expect(task).toBeChecked()
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: '刷新最新数据' }).click()
  await expect(task).not.toBeChecked()
  await task.check()
  await save.click()
  await expect(advance).toBeEnabled()
  await advance.click()
  await expect(page.getByRole('textbox', { name: '客户反馈', exact: true })).toBeVisible()
  expect(fixture.writes).toEqual([
    { action: `/${projectId}/stage`, input: { version: 4, stage: 1, fields: {}, completedTasks: ['客户需求已梳理'] } },
    { action: `/${projectId}/stage`, input: { version: 5, stage: 1, fields: {}, completedTasks: ['客户需求已梳理'] } },
    { action: `/${projectId}/advance`, input: { version: 6 } },
  ])
})

function withPendingQuote() {
  const project = projectAt(5)
  project.content.quotes = [1, 2].map((revision) => ({
    revision,
    status: revision === 1 ? 'rejected' : 'pending',
    note: '报价说明',
    lines: [{ name: '实施服务', specification: '', quantity: 1, unit: '项', unitPrice: 500 }],
    total: 500,
    submittedAt: project.createdAt,
    submittedBy: ownerId,
    customerName: `第 ${revision} 轮客户快照`,
    steps: [
      {
        label: '一级审批',
        userId: reviewerId,
        userName: '一级审批人',
        status: revision === 1 ? 'rejected' : 'pending',
        opinion: revision === 1 ? '首轮意见' : '',
        decidedAt: revision === 1 ? project.createdAt : null,
      },
      {
        label: '二级审批',
        userId: '01900000-0000-7000-8000-000000000005',
        userName: '二级审批人',
        status: 'waiting',
        opinion: '',
        decidedAt: null,
      },
    ],
  }))
  return project
}

test('管理员不是当前指定审批人时只读，未通过的报价拦住项目完结', async ({ page }) => {
  await loginAdmin(page)
  const fixture = await mockProject(page, withPendingQuote(), { userId: ownerId, isAdmin: true, canApprove: true })
  await page.goto(`/projects/${projectId}`)
  await expect(page.getByRole('button', { name: '登记完结结果' })).toBeDisabled()
  await page.goto(`/projects/${projectId}?mode=review&rev=2`)
  await expect(page.getByText('报价客户快照：第 2 轮客户快照', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /驳回|通过/ })).toHaveCount(0)
  expect(fixture.writes).toEqual([])
})

test('指定审批人可驳回当前轮，历史轮次保留意见且只读', async ({ page }) => {
  await loginAdmin(page)
  const fixture = await mockProject(page, withPendingQuote(), { userId: reviewerId, isAdmin: false, canApprove: true })
  await page.goto(`/projects/${projectId}?mode=review&rev=1`)
  await expect(page.getByText('首轮意见', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: /驳回|通过/ })).toHaveCount(0)
  await page.goto(`/projects/${projectId}?mode=review&rev=2`)
  const reject = page.getByRole('button', { name: /驳回/ })
  await reject.click()
  await expect(page.getByText('驳回时必须填写修改要求', { exact: true })).toBeVisible()
  expect(fixture.writes).toEqual([])
  await page.getByRole('textbox', { name: '审批意见' }).fill('需补充报价说明')
  await reject.click()
  await expect.poll(() => fixture.writes.length).toBe(1)
  await expect(reject).toHaveCount(0)
})

test('窄屏夜间可登记完结，并进入只读详情', async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  const project = withPendingQuote()
  for (const stage of stages) {
    project.content.stages[stage.number] = {
      fields: Object.fromEntries(stage.fields.map((field) => [field, `已确认${field}`])),
      completedTasks: stage.tasks,
    }
  }
  project.stageReady = true
  project.canComplete = true
  const quote = project.content.quotes[1]
  quote.status = 'approved'
  quote.steps.forEach((step) => {
    step.status = 'approved'
    step.decidedAt = project.createdAt
  })
  const fixture = await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.goto(`/projects/${projectId}`)
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark')
  await page.getByRole('button', { name: '登记完结结果' }).click()
  await expect(page.getByRole('heading', { name: '项目完结登记' })).toBeVisible()
  await page.getByRole('radio', { name: /输单/ }).click()
  const submit = page.getByRole('button', { name: '保存并完结' })
  await submit.click()
  expect(fixture.writes).toEqual([])
  await page.getByRole('textbox', { name: '结果说明' }).fill('客户未采购')
  await submit.click()
  await expect(page.getByText('客户未采购', { exact: true })).toBeVisible()
  expect(fixture.writes).toEqual([
    {
      action: `/${projectId}/complete`,
      input: { version: 4, result: 'lost', date: '2026-12-11', note: '客户未采购' },
    },
  ])
  await expect(page.getByRole('button', { name: '编辑基本信息' })).toHaveCount(0)
  await page.getByRole('tab', { name: '基本信息', exact: true }).click()
  await expect(page.getByRole('button', { name: '保存基本信息' })).toHaveCount(0)
})

test('用真实接口转换已有线索，线索池回显生成的项目', async ({ page }) => {
  await loginAdmin(page)
  const suffix = crypto.randomUUID().slice(0, 8)
  const customers = await page.request.get('/api/customers')
  const customer = await page.request.post('/api/customers', {
    headers: { 'X-CSRF-TOKEN': (await customers.json()).requestToken },
    data: { fullName: `转换回归客户 ${suffix}`, registrationStatus: 'normal' },
  })
  expect(customer.status()).toBe(201)
  const { id: customerId } = await customer.json()
  const metadataResponse = await page.request.get(`${api}/metadata`)
  expect(metadataResponse.ok()).toBe(true)
  const metadata: ProjectMetadata = await metadataResponse.json()
  const leadName = `转换回归线索 ${suffix}`
  const projectName = `转换回归项目 ${suffix}`
  const lead = await page.request.post(`${api}/leads`, {
    headers: { 'X-CSRF-TOKEN': metadata.requestToken },
    data: {
      name: leadName,
      customerId,
      ownerId: metadata.userId,
      expectedDate: date,
      requirement: '线索带入需求',
      budget: '线索带入预算',
    },
  })
  expect(lead.status()).toBe(201)

  await page.goto('/projects/leads')
  const leadRow = page.getByRole('row').filter({ hasText: leadName })
  await leadRow.getByRole('button', { name: '转换为项目' }).click()
  await expect(page.getByLabel('客户需求')).toHaveValue('线索带入需求')
  await expect(page.getByLabel('预算或资金情况')).toHaveValue('线索带入预算')
  await page.getByLabel('项目名称').fill(projectName)
  await page.getByRole('button', { name: '确认转换并创建' }).click()
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible()
  await expect(page.getByText(/项目来源：线索转换/)).toBeVisible()
  const projectPath = new URL(page.url()).pathname

  await page.goto('/projects/leads')
  await expect(leadRow.getByText('已转换')).toBeVisible()
  await expect(leadRow.getByRole('link', { name: '查看项目' })).toHaveAttribute('href', projectPath)
})
