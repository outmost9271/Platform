import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ProjectDetail, ProjectMetadata, ProjectQuote, SalesLead } from '../../src/components/projects/projectApi'
import { loginAdmin } from './helpers'

const api = '/api/sales-projects'
const id = '01900000-0000-7000-8000-000000000050'
const date = '2026-12-10'
const leads: SalesLead[] = Array.from({ length: 20 }, (_, index) => ({
  id: `lead-${index}`, code: `XS${index}`, name: `线索 ${index}`, customerName: `客户 ${index}`,
  customerId: 'customer', ownerId: 'owner', ownerName: '销售代表', expectedDate: date,
  requirement: `需求 ${index}：${'详细说明'.repeat(70)}`, budget: '预算已落实。'.repeat(40),
  projectId: index === 19 ? id : null,
}))

async function setup(page: Page) {
  await loginAdmin(page)
  const metadata: ProjectMetadata = {
    userId: 'owner', isAdmin: true, canApprove: true, requestToken: 'fixture',
    users: [{ id: 'owner', name: '销售代表' }],
    stages: [{ number: 5, name: '制定投标策略', fields: ['投标策略'], tasks: ['已确认'] }],
  }
  const quote: ProjectQuote = {
    revision: 1, status: 'draft', customerName: '报价客户', submittedAt: null, submittedBy: null,
    note: '', steps: [], total: 240,
    lines: [{ name: '安装服务', specification: 'A'.repeat(90), quantity: 2, unit: '次', unitPrice: 120 }],
  }
  const project: ProjectDetail = {
    id, code: 'XM001', name: '安装项目', stage: 5, result: 'open', expectedDate: date, createdAt: date,
    updatedAt: date, ownerId: 'owner', ownerName: '销售代表', customerId: 'customer', customerName: '报价客户',
    source: 'sales', leadId: null, leadCode: null, completedDate: null, version: 1, stageReady: false, canComplete: false,
    content: {
      requirement: '安装需求', budget: '预算', stages: {}, quotes: [quote], completionNote: '',
      events: [{ type: 'create', description: '创建项目', userName: '销售代表', userId: 'owner', time: date }],
    },
  }
  const pending: ProjectQuote = {
    ...quote, status: 'pending', submittedAt: date, submittedBy: 'sales',
    steps: [{ label: '初审', userId: 'owner', userName: '销售代表', status: 'pending', decidedAt: null, opinion: '' }],
  }
  const routes: Record<string, unknown> = {
    '': { items: [{ ...project, name: 'P'.repeat(100) }], total: 1, page: 1 },
    '/metadata': metadata,
    '/leads': { items: leads, total: leads.length },
    '/customers': [{ id: 'customer', name: leads[0].customerName }],
    '/approvals': { items: [{ id, name: '待审批项目', code: project.code, version: 1, quote: pending }], total: 1 },
    '/approval-settings': { version: 1, steps: [] },
    [`/${id}`]: project,
  }
  await page.route(`**${api}**`, (route) => {
    const path = new URL(route.request().url()).pathname.slice(api.length)
    expect(route.request().method()).toBe('GET')
    expect(routes[path]).toBeDefined()
    return route.fulfill({ json: routes[path] })
  })
  return project
}

async function expectFits(table: Locator) {
  await expect(table.locator('tbody tr').first()).toBeVisible()
  await expect.poll(() => table.evaluate((element) => {
    const bounds = element.parentElement!.getBoundingClientRect()
    const cells = element.querySelectorAll('td, td button, td a, td input')
    return bounds.left >= -1 && bounds.right <= window.innerWidth + 1 &&
      element.scrollWidth <= element.clientWidth + 1 && Array.from(cells).every((cell) => {
        const box = cell.getBoundingClientRect()
        return box.width > 0 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1
      })
  })).toBe(true)
}

test('项目、线索、审批、操作记录和只读明细保留全部列，主操作无需横滚', async ({ page }) => {
  await setup(page)
  for (const [path, columns] of [
    ['/projects', 7], ['/projects/leads', 5], ['/projects/approvals', 7],
    [`/projects/${id}?tab=history`, 5], [`/projects/${id}?tab=quote`, 6],
  ] as const) {
    await page.goto(path)
    const table = page.getByRole('table')
    const row = table.locator('tbody tr').first()
    await expect(row.locator('td')).toHaveCount(columns)
    for (const width of [320, 390, 768, 1920]) {
      await page.setViewportSize({ width, height: 840 })
      await expectFits(table)
      if (width === 320) await expect(row).toHaveCSS('display', 'grid')
      if (width === 1920) await expect(row).toHaveCSS('display', 'table-row')
    }
  }
})

test('宽视口内的窄报价栏也按明细分组，跨断点不重建输入或丢失草稿', async ({ page }) => {
  await setup(page)
  await page.goto(`/projects/${id}?tab=quote&edit=1`)
  const table = page.getByRole('table')
  const price = table.getByLabel('含税单价 (元)', { exact: true })
  await price.fill('125')
  const row = table.locator('tbody tr')
  const amount = row.getByText(/250\.00/)
  for (const width of [320, 390, 768, 1200, 1920]) {
    await page.setViewportSize({ width, height: 840 })
    await expectFits(table)
    await expect(row).toHaveCSS('display', width === 1920 ? 'table-row' : 'grid')
    await expect(price).toBeFocused()
    await expect(price).toHaveValue('125')
    await expect(amount).toBeVisible()
    const [unitCell, amountCell] = await row.locator('td').evaluateAll((cells) =>
      cells.slice(4, 6).map((cell) => cell.getBoundingClientRect().top))
    expect(Math.abs(unitCell - amountCell)).toBeLessThan(1)
  }
})

test('单栏重复查看首行、点中间行和查看末行都到达详情，键盘返回原记录', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/projects/leads')
  const title = page.getByRole('heading', { name: '线索详情' })
  const back = page.getByRole('button', { name: '返回原行' })
  for (const index of [0, 0, 9, 19]) {
    const row = page.locator('tbody tr').nth(index)
    const view = row.getByRole('button', { name: '查看', exact: true })
    if (index === 9) await row.getByText(leads[index].name, { exact: true }).click()
    else await view.press('Enter')
    await expect(title).toBeFocused()
    await expect(title).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('heading', { name: leads[index].customerName, exact: true })).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(back).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(view).toBeFocused()
    await expect(view).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(back).toBeHidden()
})

test('来源只展示摘要，展开仍能核对原文且保留转换输入', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/leads?convert=lead-0')
  const source = page.locator('details').filter({ hasText: '线索原文' })
  const field = page.getByLabel('客户需求')
  await expect(field).toHaveValue(leads[0].requirement)
  await expect(page.getByText(leads[0].code, { exact: true })).toBeVisible()
  await expect(source.locator('dl')).toBeHidden()
  await field.fill('调整后需求')
  await source.locator('summary').press('Enter')
  await expect(source.locator('dl')).toBeVisible()
  await expect(source).toContainText(leads[0].requirement)
  await expect(source).toContainText(leads[0].budget)
  await expect(field).toHaveValue('调整后需求')
})

test('第五阶段未达标、已达标和未保存的完结提示各出现一次', async ({ page }) => {
  const project = await setup(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/projects/${id}`)
  const complete = page.getByRole('button', { name: '登记完结结果' })
  await expect(complete).toBeDisabled()
  await expect(page.getByText(/两项条件均满足并保存后/)).toHaveCount(1)
  project.canComplete = project.stageReady = true
  project.content.quotes[0].status = 'approved'
  project.content.stages[5] = { fields: { 投标策略: '确认' }, completedTasks: ['已确认'] }
  await page.reload()
  await expect(complete).toBeEnabled()
  await expect(page.getByText('已满足完结登记条件')).toHaveCount(1)
  await page.getByRole('checkbox', { name: '已确认' }).uncheck()
  await expect(complete).toBeDisabled()
  await expect(page.getByText(/当前有未保存修改，请先保存后再推进阶段/)).toHaveCount(1)
})
