import { expect, test } from '@playwright/test'
import type { ProjectMetadata, ProjectSummary, SalesLead } from '../../src/features/projects/public/contracts'
import { loginAdmin } from './helpers'

const api = '/api/sales-projects'
const date = '2026-12-10'
const owner = { id: 'owner', name: '负责销售' }
const customer = { id: 'customer', name: '目标客户' }
const metadata: ProjectMetadata = {
  userId: owner.id, users: [owner], isAdmin: false, canApprove: false, canReadChannels: false, requestToken: 'fixture',
  stages: [{ number: 1, name: '需求识别', fields: [], tasks: [] }],
}

function lead(id: string): SalesLead {
  return {
    id, code: `XS-${id}`, name: `线索-${id}`, customerId: customer.id, customerName: `客户-${id}`,
    ownerId: owner.id, ownerName: owner.name, requirement: `需求-${id}`, expectedDate: date, budget: '已落实', projectId: null,
  }
}

function project(id: string): ProjectSummary {
  return {
    id, code: `XM-${id}`, name: `项目-${id}`, customerName: customer.name, stage: 1, stagePath: [1, 2, 3, 4, 5], result: 'open', opportunityAmount: 100,
    contacts: [{ id: 'contact', name: '客户代表' }], channels: null,
    ownerId: owner.id, ownerName: owner.name, source: '销售新建', updatedAt: Date.parse(date),
    projectStatus: 'sprint', projectType: 'initialContact', expectedSigningDate: date,
  }
}

test.beforeEach(async ({ page }) => {
  await loginAdmin(page)
  await page.route(`**${api}/metadata`, (route) => route.fulfill({ json: metadata }))
  await page.route(`**${api}/customers**`, (route) => route.fulfill({ json: [customer] }))
  await page.route(`**${api}/contacts?*`, (route) => route.fulfill({ json: [{ id: 'contact', name: '客户代表', position: null }] }))
})

test('approval-settings', { tag: '@审批设置只在读取成功后显示未配置，失败重试不开放只读账号的编辑入口' }, async ({ page }) => {
  const held = Promise.withResolvers<void>()
  let reads = 0
  await page.route(`**${api}/approval-settings`, async (route) => {
    expect(route.request().method()).toBe('GET')
    if (++reads === 1) {
      await held.promise
      return route.fulfill({ status: 503 })
    }
    return route.fulfill({ json: { version: 1, routes: [], defaultRouteId: null, assignments: [] } })
  })
  await page.goto('/projects/settings')
  const empty = page.getByText('尚未配置审批路线')
  try {
    await expect(page.getByRole('status', { name: '正在读取审批设置' })).toBeVisible()
    await expect(empty).toHaveCount(0)
  } finally {
    held.resolve()
  }
  await expect(page.getByText('审批设置读取失败，请重试。')).toBeVisible()
  await expect(empty).toHaveCount(0)
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(empty).toBeVisible()
  await expect(page.getByRole('button', { name: '创建审批路线' })).toHaveCount(0)
  expect(reads).toBe(2)
})

test('approval-tabs', { tag: '@从待我审批切到我已处理时不沿用待办的空态和总数' }, async ({ page }) => {
  await page.route(`**${api}/metadata`, (route) => route.fulfill({ json: { ...metadata, canApprove: true } }))
  const held = Promise.withResolvers<void>()
  const reads: string[] = []
  await page.route(`**${api}/approvals?*`, async (route) => {
    const params = new URL(route.request().url()).searchParams
    reads.push(`${params.get('handled')}:${params.get('page')}`)
    if (params.get('handled') === 'true') await held.promise
    return route.fulfill({ json: { total: 0, items: [] } })
  })
  await page.goto('/projects/approvals')
  const pending = page.getByText('暂无待我审批的报价')
  const handled = page.getByText('暂无已处理的报价')
  await expect(pending).toBeVisible()
  await expect(page.getByText('共 0 条待审批记录')).toBeVisible()
  try {
    await page.getByText('我已处理', { exact: true }).click()
    await expect(page.getByRole('status', { name: '正在读取审批记录' })).toBeVisible()
    await expect(pending).toHaveCount(0)
    await expect(handled).toHaveCount(0)
    await expect(page.getByText(/共 0 条/)).toHaveCount(0)
  } finally {
    held.resolve()
  }
  await expect(handled).toBeVisible()
  await expect(page.getByText('共 0 条已处理记录')).toBeVisible()
  expect(reads).toEqual(['false:1', 'true:1'])
})

for (const [title, path, placeholder, row] of [
  ['项目', '', '搜索项目、客户或编号', project],
  ['线索', '/leads', '搜索线索名称、编号', lead],
] as const) {
  test(`search-${path ? 'leads' : 'projects'}`, { tag: `@${title}非首页搜索仅提交新词第一页，等待期间不能操作旧行` }, async ({ page }) => {
    const reads: [string, number][] = []
    const held = Promise.withResolvers<void>()
    await page.route((url) => url.pathname === api + path, async (route) => {
      const params = new URL(route.request().url()).searchParams
      const number = Number(params.get('page'))
      const search = params.get('search') ?? ''
      reads.push([search, number])
      if (search) await held.promise
      const items = search ? [row('目标')] : number === 2 ? [row('旧')] : Array.from({ length: 20 }, (_, i) => row(`${i}`))
      await route.fulfill({ json: { items, page: number, total: search ? 1 : 21 } })
    })
    await page.goto(`/projects${path}`)
    if (path) await expect(page.getByText('客户-0', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '2', exact: true }).click()
    const old = page.getByRole('listitem').filter({ hasText: row('旧').name })
    await expect(old).toBeVisible()
    const details = page.getByRole('dialog', { name: '线索详情' })
    if (path) {
      await old.getByRole('button').click()
      await expect(details).toContainText(lead('旧').requirement)
      await expect(details.getByRole('button', { name: '转为项目' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(details).toHaveCount(0)
    }
    try {
      await page.getByPlaceholder(placeholder).fill(' 目标 ')
      await expect.poll(() => reads.at(-1)).toEqual(['目标', 1])
      await expect(old).toHaveCount(0)
      if (path) await expect(page.getByRole('button', { name: /^线索详情 / })).toHaveCount(0)
    } finally {
      held.resolve()
    }
    const target = page.getByRole('listitem').filter({ hasText: row('目标').name })
    await expect(target).toBeVisible()
    if (path) {
      await target.getByRole('button').click()
      await expect(details).toContainText(lead('目标').requirement)
      await expect(page.getByText(lead('旧').requirement)).toHaveCount(0)
    }
    expect(reads).toEqual([['', 1], ['', 2], ['目标', 1]])
  })
}

test('lead-lookup', { tag: '@直达非首页线索转换只查目标编号，失败可重试，不误报不存在或扫描列表' }, async ({ page }) => {
  const target = '65d348de-5a78-4bde-9d50-9d397f249faa'
  const reads: string[] = []
  await page.route(`**${api}/leads?*`, (route) => {
    reads.push(new URL(route.request().url()).search)
    if (reads.length === 1) return route.fulfill({ status: 503 })
    return route.fulfill({ json: { items: [lead(target)], total: 1 } })
  })
  await page.goto(`/projects/leads?convert=${target}`)
  const retry = page.getByRole('button', { name: '重试' })
  await expect(retry).toBeVisible()
  await expect(page.getByText(/未找到对应记录/)).toHaveCount(0)
  await expect(page.getByLabel('客户需求')).toHaveCount(0)
  await retry.click()
  await expect(page.getByLabel('项目名称')).toHaveValue(lead(target).name)
  await expect(page.getByLabel('客户需求')).toHaveCount(0)
  expect(reads).toEqual([`?leadId=${target}`, `?leadId=${target}`])
})

test('customer-options', { tag: '@客户候选仅展开后读取，换词拒绝迟到结果，重开清词并保留已选名称' }, async ({ page }) => {
  const reads: string[] = []
  const old = Promise.withResolvers<void>()
  const selected = Promise.withResolvers<void>()
  await page.route(`**${api}/customers**`, async (route) => {
    const params = new URL(route.request().url()).searchParams
    if (params.has('selectedId')) {
      expect(params.get('selectedId')).toBe(customer.id)
      expect(params.has('search')).toBe(false)
      await selected.promise
      return route.fulfill({ json: [customer] })
    }
    const term = params.get('search') ?? ''
    reads.push(term)
    if (term === '旧') await old.promise
    return route.fulfill({ json: term === '新' ? [customer] : [{ id: 'other', name: term ? '旧客户' : '默认客户' }] })
  })
  await page.goto('/projects/new')
  const field = page.getByPlaceholder('搜索客户名称')
  await expect(field).toBeVisible()
  expect(reads).toEqual([])
  await field.click()
  await expect(page.getByRole('option', { name: '默认客户' })).toBeVisible()
  const previous = page.waitForResponse((response) => new URL(response.url()).searchParams.get('search') === '旧')
  try {
    await field.fill('旧')
    await expect.poll(() => reads).toEqual(['', '旧'])
    await field.fill('新')
    await expect(page.getByRole('option', { name: customer.name })).toBeVisible()
  } finally {
    old.resolve()
  }
  await (await previous).finished()
  await expect(page.getByRole('option', { name: '旧客户' })).toHaveCount(0)
  try {
    const echo = page.waitForRequest((request) => new URL(request.url()).searchParams.has('selectedId'))
    await page.getByRole('option', { name: customer.name }).click()
    await echo
    await expect(field).toHaveValue(customer.name)
    await field.click()
    await expect.poll(() => reads).toEqual(['', '旧', '新', ''])
    await expect(page.getByRole('option', { name: '默认客户' })).toBeVisible()
    await expect(page.getByRole('option', { name: customer.name })).toHaveCount(0)
  } finally {
    selected.resolve()
  }
})

test('registration-exit', { tag: '@登记成功退场时不清空表单，下次打开从空白开始' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  const saved = lead('新增')
  await page.route(`**${api}/metadata`, (route) => route.fulfill({ json: { ...metadata, canReadChannels: true } }))
  let created = false
  await page.route(`**${api}/leads**`, (route) => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ name: saved.name, ownerId: owner.id, customerId: customer.id,
        expectedDate: date, requirement: saved.requirement, budget: saved.budget })
      created = true
      return route.fulfill({ status: 201, json: { id: saved.id } })
    }
    return route.fulfill({ json: created ? { items: [saved], total: 1 } : { items: [], total: 0 } })
  })
  await page.goto('/projects/leads')
  const open = page.getByRole('button', { name: '登记线索' })
  const dialog = page.getByRole('dialog', { name: '登记线索' })
  await open.click()
  await expect(dialog.getByLabel(/联系人|渠道|商机金额（元）|项目状态|项目类型|预签时间/)).toHaveCount(0)
  const name = dialog.getByRole('textbox', { name: /^线索名称/ })
  await name.fill(saved.name)
  await dialog.getByPlaceholder('搜索客户名称').click()
  await page.getByRole('option', { name: customer.name }).click()
  await dialog.getByLabel('客户需求').fill(saved.requirement)
  await dialog.getByLabel('预计推进时间').click()
  await page.getByRole('button', { name: date, exact: true }).click()
  await dialog.getByLabel('预算或资金情况').fill(saved.budget)
  const submitted = (await name.elementHandle())!
  await dialog.getByRole('button', { name: '登记线索' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('listitem').filter({ hasText: saved.name })).toBeVisible()
  expect(await submitted.evaluate((field) => (field as HTMLInputElement).value)).toBe(saved.name)
  await open.click()
  await expect(name).toHaveValue('')
})
