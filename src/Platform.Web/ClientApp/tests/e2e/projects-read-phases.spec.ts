import { expect, test } from '@playwright/test'
import type { ProjectMetadata, ProjectSummary, SalesLead } from '../../src/components/projects/projectApi'
import { loginAdmin } from './helpers'

const api = '/api/sales-projects'
const date = '2026-12-10'
const owner = { id: 'owner', name: '负责销售' }
const customer = { id: 'customer', name: '目标客户' }
const metadata: ProjectMetadata = {
  userId: owner.id, users: [owner], isAdmin: false, canApprove: false, requestToken: 'fixture',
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
    id, code: `XM-${id}`, name: `项目-${id}`, customerName: customer.name, stage: 1, result: 'open',
    ownerId: owner.id, ownerName: owner.name, source: '销售新建', updatedAt: date, expectedDate: date,
  }
}

test.beforeEach(async ({ page }) => {
  await loginAdmin(page)
  await page.route(`**${api}/metadata`, (route) => route.fulfill({ json: metadata }))
  await page.route(`**${api}/customers**`, (route) => route.fulfill({ json: [customer] }))
})

for (const [title, path, placeholder, row] of [
  ['项目', '', '搜索项目名称、编号或客户名称', project],
  ['线索', '/leads', '搜索线索名称或编号', lead],
] as const) {
  test(`${title}非首页搜索仅提交新词第一页，等待期间不能操作旧行`, async ({ page }) => {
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
    if (path) await expect(page.getByRole('heading', { name: '客户-0' })).toBeVisible()
    await page.getByRole('button', { name: '2', exact: true }).click()
    const old = page.getByRole('row').filter({ hasText: row('旧').name })
    await expect(old).toBeVisible()
    if (path) await old.getByRole('button', { name: '查看', exact: true }).click()
    try {
      await page.getByPlaceholder(placeholder).fill(' 目标 ')
      await expect.poll(() => reads.at(-1)).toEqual(['目标', 1])
      await expect(old).toHaveCount(0)
      if (path) await expect(page.getByRole('button', { name: '转换为项目' })).toHaveCount(0)
    } finally {
      held.resolve()
    }
    await expect(page.getByRole('row').filter({ hasText: row('目标').name })).toBeVisible()
    if (path) await expect(page.getByText('请选择线索查看详情')).toBeVisible()
    expect(reads).toEqual([['', 1], ['', 2], ['目标', 1]])
  })
}

test('直达非首页线索转换，后续页读取失败可重试，不误报不存在或带入首行', async ({ page }) => {
  const reads: number[] = []
  await page.route(`**${api}/leads?*`, (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page'))
    reads.push(number)
    if (number === 2 && reads.length === 2) return route.fulfill({ status: 503 })
    const items = number === 1 ? Array.from({ length: 20 }, (_, i) => lead(`${i}`)) : [lead('21')]
    return route.fulfill({ json: { items, total: 21 } })
  })
  await page.goto('/projects/leads?convert=21')
  const retry = page.getByRole('button', { name: '重试' })
  await expect(retry).toBeVisible()
  await expect(page.getByText(/未找到对应记录/)).toHaveCount(0)
  await expect(page.getByLabel('客户需求')).toHaveCount(0)
  await retry.click()
  await expect(page.getByLabel('客户需求')).toHaveValue(lead('21').requirement)
  expect(reads).toEqual([1, 2, 2])
})

test('客户候选仅展开后读取，换词拒绝迟到结果，重开清词并保留已选名称', async ({ page }) => {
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
  const field = page.getByPlaceholder('搜索并选择客户')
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

test('登记成功退场时不清空表单，下次打开从空白开始', async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${date}T06:00:00Z`))
  const saved = lead('新增')
  let created = false
  await page.route(`**${api}/leads**`, (route) => {
    if (route.request().method() === 'POST') {
      created = true
      return route.fulfill({ status: 201, json: { id: saved.id } })
    }
    return route.fulfill({ json: created ? { items: [saved], total: 1 } : { items: [], total: 0 } })
  })
  await page.goto('/projects/leads')
  const open = page.getByRole('button', { name: '登记线索' })
  const dialog = page.getByRole('dialog', { name: '登记新线索' })
  await open.click()
  const name = dialog.getByRole('textbox', { name: /^项目名称/ })
  await name.fill(saved.name)
  await dialog.getByPlaceholder('搜索并选择客户').click()
  await page.getByRole('option', { name: customer.name }).click()
  await dialog.getByLabel('客户需求').fill(saved.requirement)
  await dialog.getByLabel('预计推进时间').click()
  await page.getByRole('button', { name: date, exact: true }).click()
  await dialog.getByLabel('预算或资金情况').fill(saved.budget)
  const submitted = await name.elementHandle()
  await dialog.getByRole('button', { name: '保存线索' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('row').filter({ hasText: saved.name })).toBeVisible()
  expect(await submitted.evaluate((field) => (field as HTMLInputElement).value)).toBe(saved.name)
  await open.click()
  await expect(name).toHaveValue('')
})
