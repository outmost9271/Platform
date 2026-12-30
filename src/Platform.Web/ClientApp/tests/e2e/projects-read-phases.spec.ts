import { expect, test } from '@playwright/test'
import type { ProjectMetadata, ProjectSummary } from '../../src/features/projects/public/contracts'
import { loginAdmin } from './helpers'

const api = '/api/sales-projects'
const date = '2026-12-10'
const owner = { id: 'owner', name: '负责销售' }
const customer = { id: 'customer', name: '目标客户' }
const metadata: ProjectMetadata = {
  stageLayout: 'horizontal',
  userId: owner.id, users: [owner], isAdmin: false, canApprove: false, canReadChannels: false, requestToken: 'fixture',
  stages: [{ number: 1, name: '需求识别', fields: [], tasks: [] }],
}

function project(id: string): ProjectSummary {
  return {
    id, code: `XM-${id}`, name: `项目-${id}`, customerName: customer.name, stage: 1, stagePath: [1, 2, 3, 4, 5, 6], result: 'open', opportunityAmount: 100, estimatedGrossProfit: 25,
    contacts: [{ id: 'contact', name: '客户代表' }], contactsUnknown: false, channels: null,
    ownerId: owner.id, ownerName: owner.name, updatedAt: Date.parse(date),
    projectStatus: 'sprint', isImportant: false, isLowRisk: false, projectType: 'initialContact', expectedSigningDate: date,
  }
}

test.beforeEach(async ({ page }) => {
  await loginAdmin(page)
  await page.route(`**${api}/metadata`, (route) => route.fulfill({ json: metadata }))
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
  const tabs = page.getByRole('tablist', { name: '项目管理' })
  await expect(tabs.getByRole('tab')).toHaveText(['项目管理', '报价审批', '审批设置'])
  await expect(tabs.getByRole('tab', { selected: true })).toHaveAccessibleName('报价审批')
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

test('search-projects', { tag: '@项目非首页搜索仅提交新词第一页，等待期间不能操作旧行' }, async ({ page }) => {
  const reads: [string, number][] = []
  const held = Promise.withResolvers<void>()
  await page.route((url) => url.pathname === api, async (route) => {
    const params = new URL(route.request().url()).searchParams
    const number = Number(params.get('page'))
    const search = params.get('search') ?? ''
    reads.push([search, number])
    if (search) await held.promise
    const items = search ? [project('目标')] : number === 2 ? [project('旧')] : Array.from({ length: 20 }, (_, i) => project(`${i}`))
    const total = search ? 1 : 21
    await route.fulfill({ json: { items, page: number, total, stageCounts: [total, 0, 0, 0, 0, 0, 0] } })
  })
  await page.goto('/projects?view=list')
  await page.getByRole('button', { name: '2', exact: true }).click()
  const old = page.getByRole('listitem').filter({ hasText: project('旧').name })
  await expect(old).toBeVisible()
  try {
    await page.getByPlaceholder('搜索项目、客户或项目编号').fill(' 目标 ')
    await expect.poll(() => reads.at(-1)).toEqual(['目标', 1])
    await expect(old).toHaveCount(0)
  } finally {
    held.resolve()
  }
  await expect(page.getByRole('listitem').filter({ hasText: project('目标').name })).toBeVisible()
  expect(reads).toEqual([['', 1], ['', 2], ['目标', 1]])
})

test('customer-options', { tag: '@客户候选仅展开后读取，换词拒绝迟到结果，重开清词并保留已选名称' }, async ({ page }) => {
  const reads: string[] = []
  const old = Promise.withResolvers<void>()
  const selected = Promise.withResolvers<void>()
  await page.route(`**${api}/contacts?*`, (route) => route.fulfill({ json: [{ id: 'contact', name: '客户代表', position: null }] }))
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
