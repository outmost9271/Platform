import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ApprovalConfiguration, ProjectDetail, ProjectMetadata } from '../../src/components/projects/projectApi'
import { desktopMinWidth } from '../../src/utils/breakpoints'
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
  let failNextRead = false
  const writes: { action: string; input: Record<string, unknown> }[] = []
  await page.route(`**${api}**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const action = url.pathname.slice(api.length)
    if (request.method() === 'GET') {
      if (action === '') return route.fulfill({ json: { items: [project], total: 1, page: 1 } })
      if (action === '/leads') return route.fulfill({ json: { items: [], total: 0 } })
      if (action === '/metadata') return route.fulfill({ json: metadata })
      if (action === '/approval-settings') return route.fulfill({ json: { version: 1, steps: [] } })
      if (action === '/customers') return route.fulfill({ json: [{ id: customerId, name: project.customerName }] })
      if (action === `/${project.id}`) {
        if (failNextRead) {
          failNextRead = false
          return route.fulfill({ status: 503, json: { message: '暂时不可用' } })
        }
        return route.fulfill({ json: project })
      }
    } else {
      const input = request.postDataJSON()
      expect(request.headers()['x-csrf-token']).toBe('project-csrf')
      writes.push({ action, input })
      if (action === '' && request.method() === 'POST') return route.fulfill({ status: 201, json: { id: project.id } })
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
      } else if (action.endsWith('/basic')) {
        project.name = input.input.name
      } else if (action.endsWith('/quote')) {
        Object.assign(project.content.quotes.at(-1)!, { note: input.note, lines: input.lines })
      } else if (action.endsWith('/quote/submit')) {
        project.content.quotes.at(-1)!.status = 'pending'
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
    failNextDetailRead: () => {
      failNextRead = true
    },
    conflictNextWrite: () => {
      addConflict = true
    },
  }
}

test('项目详情切换标签再返回与浏览器后退均恢复查询和页码', async ({ page }) => {
  await loginAdmin(page)
  const project = projectAt()
  await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.route((url) => url.pathname === api, (route) => {
    const query = new URL(route.request().url()).searchParams
    const current = Number(query.get('page'))
    const filtered = query.get('search') === '回归' && query.get('mine') === 'true'
    const name = current === 2 && filtered ? project.name : '第一行项目'
    return route.fulfill({ json: { items: [{ ...project, name }], page: current, total: filtered ? 21 : 1 } })
  })
  await page.goto('/projects')
  const search = page.getByPlaceholder('搜索项目名称、编号或客户名称')
  await page.getByText('我负责的', { exact: true }).click()
  await search.fill('回归')
  await page.getByRole('button', { name: '2', exact: true }).click()
  const row = page.getByRole('link', { name: project.name, exact: true })
  await row.click()
  await page.getByRole('tab', { name: '基本信息', exact: true }).click()
  await page.getByRole('link', { name: '返回项目列表', exact: true }).click()
  await expect(search).toHaveValue('回归')
  await expect(row).toBeVisible()
  await page.getByRole('link', { name: '进入项目', exact: true }).click()
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await page.goBack()
  await expect(row).toBeVisible()
  await expect(search).toHaveValue('回归')
})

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
  fixture.failNextDetailRead()
  const reload = page.getByRole('button', { name: '刷新最新数据' })
  await reload.click()
  await expect(page.getByText(/未能获取最新版本/)).toBeVisible()
  await expect(task).toBeChecked()
  await expect(save).toBeDisabled()
  await expect(advance).toBeDisabled()
  await expect(page.getByText('数据已被更新')).toBeVisible()
  await reload.click()
  await expect(task).not.toBeChecked()
  await expect(reload).toHaveCount(0)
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
  const project = withPendingQuote()
  const quote = project.content.quotes[1]
  quote.lines = Array.from({ length: 20 }, (_, index) => ({ ...quote.lines[0], name: `实施服务 ${index + 1}` }))
  quote.total = 10000
  const fixture = await mockProject(page, project, { userId: reviewerId, isAdmin: false, canApprove: true })
  await page.goto(`/projects/${projectId}?mode=review&rev=1`)
  await expect(page.getByText('首轮意见', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: /驳回|通过/ })).toHaveCount(0)
  await page.setViewportSize({ width: desktopMinWidth, height: 600 })
  await page.goto(`/projects/${projectId}?mode=review&rev=2`)
  const reject = page.getByRole('button', { name: /驳回/ })
  const opinion = page.getByRole('textbox', { name: '审批意见' })
  const reason = '驳回时必须填写修改要求'
  await reject.click()
  await expect(opinion).toBeFocused()
  await expect(opinion).toHaveAccessibleDescription(reason)
  await expect(page.getByText(reason, { exact: true })).toBeVisible()
  await expect(opinion).toBeInViewport({ ratio: 0.99 })
  await expect(page.getByText(reason, { exact: true })).toBeInViewport({ ratio: 0.99 })
  await opinion.fill('   ')
  await reject.click()
  await expect(opinion).toBeFocused()
  expect(fixture.writes).toEqual([])
  await opinion.fill('需补充报价说明')
  await expect(page.getByText(reason, { exact: true })).toHaveCount(0)
  await expect(opinion).not.toHaveAttribute('aria-invalid', 'true')
  await reject.click()
  await expect.poll(() => fixture.writes.length).toBe(1)
  await expect(reject).toHaveCount(0)
})

function withApprovedQuote() {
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
  return project
}

async function expectConflictRecovery(
  page: Page,
  field: Locator,
  submit: Locator,
  readPath: string,
  stale: ProjectDetail | ApprovalConfiguration,
  latestValue = ''
) {
  const reload = page.getByRole('button', { name: '刷新最新数据' })
  await field.fill('仅保留在本地的输入')
  await submit.click()
  await expect(reload).toBeVisible()
  for (const [status, json] of [[200, stale], [503, {}]] as const) {
    await page.route(`**${readPath}`, (route) => route.fulfill({ status, json }), { times: 1 })
    const response = page.waitForResponse((res) => res.url().endsWith(readPath) && res.status() === status)
    await reload.click()
    await response
    await expect(reload).toBeEnabled()
    await expect(page.getByText(/未能获取最新版本/)).toBeVisible()
    await expect(field).toHaveValue('仅保留在本地的输入')
    await expect(submit).toBeDisabled()
  }
  await reload.click()
  await expect(reload).toHaveCount(0)
  await expect(field).toHaveValue(latestValue)
  await expect(submit).toBeEnabled()
}

for (const mode of ['review', 'complete'] as const) {
  const review = mode === 'review'
  const field = review ? '审批意见' : '结果说明'
  test(`${field}冲突后同版本和读取失败保留输入与提交锁，新版本才解锁`, async ({ page }) => {
    await loginAdmin(page)
    await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
    const project = review ? withPendingQuote() : withApprovedQuote()
    const fixture = await mockProject(page, project, {
      userId: review ? reviewerId : ownerId,
      isAdmin: false,
      canApprove: review,
    })
    await page.goto(`/projects/${projectId}?mode=${mode}`)
    const input = page.getByRole('textbox', { name: field })
    const submit = page.getByRole('button', { name: review ? '驳回' : '保存并完结' })
    fixture.conflictNextWrite()
    await expectConflictRecovery(page, input, submit, `${api}/${projectId}`, structuredClone(project))
    expect(fixture.writes).toHaveLength(1)
  })
}

test('审批设置冲突后保留本地层级，读取新版本才替换并解锁', async ({ page }) => {
  await loginAdmin(page)
  await mockProject(page, projectAt(), { userId: ownerId, isAdmin: true, canApprove: true })
  const path = `${api}/approval-settings`
  const initial = { version: 1, steps: [{ label: '初审', userId: reviewerId }, { label: '终审', userId: ownerId }] }
  let settings = initial
  await page.route(`**${path}`, (route) => {
    if (route.request().method() === 'PUT') {
      settings = { version: 2, steps: [{ label: '新版初审', userId: reviewerId }, initial.steps[1]] }
      return route.fulfill({ status: 409, json: {} })
    }
    return route.fulfill({ json: settings })
  })
  await page.goto('/projects/settings')
  const label = page.getByRole('textbox', { name: '层级名称 1', exact: true })
  const submit = page.getByRole('button', { name: '保存配置' })
  await expectConflictRecovery(page, label, submit, path, initial, '新版初审')
})

test('最小桌面宽度下夜间可登记完结，并进入只读详情', async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'dark'))
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  const project = withApprovedQuote()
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

test('新建项目仅在有修改时拦截工作区、面包屑和后退，放弃才清空', async ({ page }) => {
  await loginAdmin(page)
  const fixture = await mockProject(page, projectAt(), { userId: ownerId, isAdmin: false, canApprove: false })
  await page.goto('/projects')
  await page.getByRole('link', { name: '新建项目' }).click()
  const name = page.getByRole('textbox', { name: /^项目名称/ })
  const requirement = page.getByRole('textbox', { name: '客户需求' })
  const leads = page.getByRole('tab', { name: '线索池' })
  const leadsHeading = page.getByRole('heading', { name: '线索池', exact: true })
  const dialog = page.getByRole('dialog', { name: '尚未保存' })
  await name.fill('临时输入')
  await name.clear()
  await leads.click()
  await expect(page).toHaveURL(/\/projects\/leads$/)
  await expect(leadsHeading).toBeVisible()
  await page.goBack()
  await name.fill('未保存项目')
  await requirement.fill('切换工作区时保留需求')
  await leads.click()
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(page).toHaveURL(/\/projects\/new$/)
  await page.getByRole('link', { name: '项目管理', exact: true }).filter({ hasText: '项目管理' }).click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.evaluate(() => window.history.back())
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/projects\/new$/)
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(name).toHaveValue('未保存项目')
  await expect(requirement).toHaveValue('切换工作区时保留需求')
  await leads.click()
  await dialog.getByRole('button', { name: '放弃修改' }).click()
  await expect(page).toHaveURL(/\/projects\/leads$/)
  await expect(leadsHeading).toBeVisible()
  await page.goBack()
  await expect(name).toHaveValue('')
  await expect(requirement).toHaveValue('')
  expect(fixture.writes).toEqual([])
})

test('创建成功直接进入项目详情，不再询问是否放弃修改', async ({ page }) => {
  await loginAdmin(page)
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  const project = projectAt()
  const fixture = await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.goto('/projects/new')
  await page.getByRole('textbox', { name: /^项目名称/ }).fill(project.name)
  await page.getByPlaceholder('搜索并选择客户').click()
  await page.getByRole('option', { name: project.customerName }).click()
  await page.getByRole('textbox', { name: '客户需求' }).fill(project.content.requirement)
  await page.getByLabel('预计推进时间').click()
  await page.getByRole('button', { name: date, exact: true }).click()
  await page.getByLabel('预算或资金情况').fill(project.content.budget)
  await page.getByRole('button', { name: '创建项目' }).click()
  await expect(page.getByRole('heading', { name: project.name })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(fixture.writes).toEqual([{
    action: '',
    input: { name: project.name, customerId, ownerId, requirement: '建设需求', budget: '预算说明', expectedDate: date },
  }])
})

test('历史阶段只读且保留当前文字与事项，切换详情标签可以继续编辑或明确放弃', async ({ page }) => {
  await loginAdmin(page)
  const project = projectAt(3)
  project.content.stages[2] = { fields: { 客户反馈: '已保存的历史反馈' }, completedTasks: stages[1].tasks }
  const fixture = await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.goto(`/projects/${projectId}`)
  const text = page.getByRole('textbox', { name: '立项安排' })
  const task = page.getByRole('checkbox', { name: '已确认客户立项安排' })
  const basic = page.getByRole('tab', { name: '基本信息' })
  const stage = page.getByRole('tab', { name: '阶段推进' })
  const dialog = page.getByRole('dialog', { name: '尚未保存' })
  await text.fill('计划周三立项')
  await page.getByRole('button', { name: '价值认可' }).click()
  await expect(page.getByText('已保存的历史反馈')).toBeVisible()
  await page.getByRole('button', { name: '返回当前阶段' }).click()
  await basic.click()
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await expect(text).toHaveValue('计划周三立项')
  await expect(task).not.toBeChecked()
  await task.check()
  await page.getByRole('button', { name: '查看记录' }).click()
  await expect(page.getByText('已保存的历史反馈')).toBeVisible()
  await expect(text).toHaveCount(0)
  await basic.click()
  await dialog.getByRole('button', { name: '继续编辑' }).click()
  await page.getByRole('button', { name: '返回当前阶段' }).click()
  await expect(text).toHaveValue('计划周三立项')
  await expect(task).toBeChecked()
  await page.getByRole('button', { name: '需求识别' }).click()
  await expect(page.getByText(/正在查看历史阶段/)).toBeVisible()
  await page.getByRole('button', { name: '推动立项' }).click()
  await expect(text).toHaveValue('计划周三立项')
  await expect(task).toBeChecked()
  await basic.click()
  await dialog.getByRole('button', { name: '放弃修改' }).click()
  await expect(page.getByRole('textbox', { name: /^项目名称/ })).toHaveValue(project.name)
  await stage.click()
  await expect(text).toHaveValue('')
  await expect(task).not.toBeChecked()
  expect(fixture.writes).toEqual([])
  await text.fill('已明确立项')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('阶段信息与事项已保存')).toBeVisible()
  await basic.click()
  await expect(page.getByRole('textbox', { name: /^项目名称/ })).toHaveValue(project.name)
  await stage.click()
  await expect(text).toHaveValue('已明确立项')
})

test('基本信息冲突重载失败不清空输入，重试成功才使用服务器版本', async ({ page }) => {
  await loginAdmin(page)
  const project = projectAt()
  const fixture = await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.goto(`/projects/${projectId}?tab=basic`)
  const name = page.getByRole('textbox', { name: /^项目名称/ })
  const save = page.getByRole('button', { name: '保存基本信息' })
  const reload = page.getByRole('button', { name: '刷新最新数据' })
  await name.fill('我的修改')
  await page.getByRole('tab', { name: '操作记录' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  fixture.conflictNextWrite()
  await save.click()
  await expect(reload).toBeVisible()
  project.name = '其他人刚保存的名称'
  fixture.failNextDetailRead()
  await reload.click()
  await expect(page.getByText(/未能获取最新版本/)).toBeVisible()
  await expect(name).toHaveValue('我的修改')
  await expect(save).toBeDisabled()
  await expect(page.getByText('数据已被更新')).toBeVisible()
  await expect(page.getByRole('button', { name: '刷新', exact: true })).toBeDisabled()
  // A successful HTTP response containing the stale version is not a successful recovery either.
  await page.route(`**${api}/${projectId}`, (route) => route.fulfill({ json: projectAt() }), { times: 1 })
  const staleRead = page.waitForResponse((res) => res.url().endsWith(`${api}/${projectId}`) && res.ok())
  await reload.click()
  await staleRead
  await expect(reload).toBeEnabled()
  await expect(name).toHaveValue('我的修改')
  await expect(save).toBeDisabled()
  await reload.click()
  await expect(name).toHaveValue(project.name)
  await expect(reload).toHaveCount(0)
  await expect(save).toBeDisabled()
  await name.fill('核对后的项目名称')
  await save.click()
  await expect(page.getByRole('heading', { name: '核对后的项目名称' })).toBeVisible()
  expect(fixture.writes.map(({ input }) => input.version)).toEqual([4, 5])
})

test('报价明细和说明受离开保护，重载失败保留冲突锁，成功后可核对并提交', async ({ page }) => {
  await loginAdmin(page)
  const project = withPendingQuote()
  const quote = project.content.quotes[1]
  const steps = quote.steps.map(({ label, userId }) => ({ label, userId }))
  Object.assign(quote, { status: 'draft', submittedAt: null, submittedBy: null, steps: [] })
  const fixture = await mockProject(page, project, { userId: ownerId, isAdmin: false, canApprove: false })
  await page.route(`**${api}/approval-settings`, (route) => route.fulfill({ json: { version: 1, steps } }))
  await page.goto(`/projects/${projectId}?tab=quote&edit=1`)
  const line = page.getByLabel('产品 / 服务')
  const note = page.getByLabel('报价说明')
  const save = page.getByRole('button', { name: '保存修改' })
  const submit = page.getByRole('button', { name: '重新提交审批' })
  const reload = page.getByRole('button', { name: '刷新最新数据' })
  await line.fill('报价中的新服务')
  await page.getByRole('button', { name: '返回项目', exact: true }).first().click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await note.fill('本地报价说明')
  await expect(submit).toBeEnabled()
  fixture.conflictNextWrite()
  await save.click()
  await expect(reload).toBeVisible()
  quote.lines[0].name = '新版本的服务'
  quote.note = '新版本的报价说明'
  fixture.failNextDetailRead()
  await reload.click()
  await expect(page.getByText(/未能获取最新版本/)).toBeVisible()
  await expect(line).toHaveValue('报价中的新服务')
  await expect(note).toHaveValue('本地报价说明')
  await expect(save).toBeDisabled()
  await expect(submit).toBeDisabled()
  await expect(page.getByText('数据已被更新')).toBeVisible()
  await reload.click()
  await expect(line).toHaveValue(quote.lines[0].name)
  await expect(note).toHaveValue(quote.note)
  await expect(reload).toHaveCount(0)
  await note.fill('已核对')
  await submit.click()
  await expect(page).not.toHaveURL(/edit=1/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(fixture.writes.map(({ action, input }) => [action, input.version])).toEqual([
    [`/${projectId}/quote`, 4], [`/${projectId}/quote`, 5], [`/${projectId}/quote/submit`, 6],
  ])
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
  await page.getByRole('textbox', { name: /^项目名称/ }).fill(projectName)
  await page.getByRole('button', { name: '确认转换并创建' }).click()
  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible()
  await expect(page.getByText(/项目来源：线索转换/)).toBeVisible()
  const projectPath = new URL(page.url()).pathname

  await page.goto('/projects/leads')
  await expect(leadRow.getByText('已转换')).toBeVisible()
  await expect(leadRow.getByRole('link', { name: '查看项目' })).toHaveAttribute('href', projectPath)
})
