import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ProjectDetail, ProjectMetadata, ProjectQuote, SalesLead } from '../../src/components/projects/projectApi'
import { desktopMinWidth } from '../../src/utils/breakpoints'
import { expectCenteredRow, loginAdmin } from './helpers'

const api = '/api/sales-projects'
const id = '01900000-0000-7000-8000-000000000050'
const date = '2026-12-10'
const leads: SalesLead[] = Array.from({ length: 20 }, (_, index) => ({
  id: `lead-${index}`, code: `XS${index}`, name: `线索 ${index}`, customerName: `客户 ${index}`,
  customerId: 'customer', ownerId: 'owner', ownerName: '销售代表', expectedDate: date,
  requirement: `需求 ${index}：${'详细说明'.repeat(70)}`, budget: '预算已落实。'.repeat(40),
  projectId: index === 19 ? id : null,
}))

async function setup(page: Page, listName?: string) {
  await loginAdmin(page)
  const metadata: ProjectMetadata = {
    userId: 'owner', isAdmin: true, canApprove: true, requestToken: 'fixture',
    users: [{ id: 'owner', name: '销售代表' }, { id: 'sales', name: '销售主管' }, { id: 'reviewer', name: '复核人员' }],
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
    '': { items: [{ ...project, name: listName ?? project.name }], total: 1, page: 1 },
    '/metadata': metadata,
    '/leads': { items: leads, total: leads.length },
    '/customers': [{ id: 'customer', name: leads[0].customerName }],
    '/approvals': { items: [{ id, name: '待审批项目', code: project.code, version: 1, quote: pending }], total: 1 },
    '/approval-settings': { version: 1, steps: [{ label: '初审', userId: 'sales' }, { label: '复核', userId: 'reviewer' }] },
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

async function expectFits(table: Locator, threshold: 40 | 52, layout: 'grid' | 'table-row') {
  const row = table.locator('tbody tr').first()
  await expect(row).toBeVisible()
  const containerRem = await table.evaluate((element) =>
    element.parentElement!.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize))
  expect(containerRem < threshold, `表格容器 ${containerRem}rem，断点 ${threshold}rem`).toBe(layout === 'grid')
  await expect(row).toHaveCSS('display', layout)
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

async function expectBadgePair(badges: Locator) {
  await expect(badges).toHaveCount(2)
  await expectCenteredRow(badges.first(), badges.last())
  for (const badge of [badges.first(), badges.last()]) {
    await expect(badge).toHaveCSS('height', '20px')
    await expect(badge).toHaveCSS('font-size', '11px')
    await expect(badge).toHaveCSS('padding-inline-start', '10px')
  }
}

test('项目与审批工具栏等高，桌面表格主操作对齐项目摘要，字段值与表头对应', async ({ page }) => {
  await setup(page)
  for (const path of ['/projects', '/projects/approvals']) {
    await page.setViewportSize({ width: 1920, height: 900 })
    await page.goto(path)
    const row = page.locator('tbody tr').first()
    await expect(row).toHaveCSS('display', 'table-row')
    const segments = page.getByRole('radiogroup')
    const refresh = page.getByRole('button', { name: '刷新', exact: true })
    await expect(segments).toHaveCSS('height', '40px')
    await expectCenteredRow(segments, segments.locator('.mantine-SegmentedControl-innerLabel').first(), refresh)
    if (path === '/projects') {
      const badges = row.locator('.mantine-Badge-root')
      await expectBadgePair(badges)
      await expectCenteredRow(badges.first(), badges.last(), row.getByText('5 · 制定投标策略'))
      await expectCenteredRow(
        segments, page.getByLabel('搜索项目名称、编号或客户名称'), page.getByRole('combobox', { name: '当前阶段' }),
      )
    }

    await page.setViewportSize({ width: desktopMinWidth, height: 844 })
    await expect(row).toHaveCSS('display', 'table-row')
    await expectCenteredRow(segments, refresh)
    const headers = page.getByRole('table').locator('thead th')
    const cells = row.getByRole('cell')
    if (path === '/projects') {
      const name = cells.first().getByRole('link', { name: '安装项目' })
      await expect(name).toBeVisible()
      await expectCenteredRow(name.locator('..'), row.getByRole('link', { name: '进入项目' }))
      await expect(headers.nth(1)).toHaveText('当前阶段')
      await expect(headers.nth(2)).toHaveText('项目结果')
      await expectCenteredRow(cells.nth(1).getByText('5 · 制定投标策略'), cells.nth(2).locator('.mantine-Badge-root'))
    } else {
      const name = cells.first().getByRole('button', { name: '待审批项目' })
      await expect(name).toBeVisible()
      await expectCenteredRow(name.locator('..'), row.getByRole('button', { name: '审批', exact: true }))
      await expect(headers.nth(3)).toHaveText('提交人')
      await expect(headers.nth(5)).toHaveText('提交时间')
      await expectCenteredRow(cells.nth(3).getByText('销售主管'), cells.nth(5).getByText(/2026-12-10/))
    }
  }
})

test('窄表线索状态对齐客户名，记录展开前后时间与操作、操作人与事件各自对齐', async ({ page }) => {
  await setup(page)
  // 在桌面视口内限制工作区，形成双栏但表格不足 40rem 的场景。
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto('/projects/leads')
  await page.getByRole('tabpanel').evaluate((panel) => { panel.style.maxWidth = '1000px' })
  const row = page.locator('tbody tr').first()
  await expect(row).toHaveCSS('display', 'grid')
  await expectCenteredRow(row.getByText(leads[0].customerName, { exact: true }), row.locator('.mantine-Badge-root'))
  await expectCenteredRow(row.getByText(leads[0].ownerName), row.getByText(date))

  await page.goto(`/projects/${id}?tab=history`)
  await expect(row).toHaveCSS('display', 'table-row')
  const toggle = row.getByRole('button', { name: /展开|收起/ })
  for (const expanded of [false, true]) {
    await expect(toggle).toHaveAttribute('aria-expanded', String(expanded))
    await expectCenteredRow(row.getByText(/2026-12-10/), toggle)
    await expectCenteredRow(row.getByText('销售代表'), row.locator('.mantine-Badge-root'))
    await toggle.press('Enter')
  }
})

test('项目、线索、审批、操作记录和只读明细保留全部列，主操作无需横滚', async ({ page }) => {
  await setup(page, 'P'.repeat(100))
  for (const [path, columns, threshold, gridWidths] of [
    ['/projects', 7, 52, []],
    ['/projects/leads', 5, 40, []],
    ['/projects/approvals', 7, 52, []],
    [`/projects/${id}?tab=history`, 5, 52, []],
    [`/projects/${id}?tab=quote`, 6, 40, [desktopMinWidth, 1440]],
  ] as const) {
    await page.goto(path)
    const table = page.getByRole('table')
    const row = table.locator('tbody tr').first()
    const headers = table.locator('thead th')
    await expect(headers).toHaveCount(columns)
    for (const width of [desktopMinWidth, 1440, 1920]) {
      await page.setViewportSize({ width, height: 840 })
      const narrowLeads = path === '/projects/leads' && width === desktopMinWidth
      if (path === '/projects/leads') {
        await page.getByRole('tabpanel').evaluate((panel, limit) => { panel.style.maxWidth = limit }, narrowLeads ? '1000px' : '')
      }
      const stacked = narrowLeads || gridWidths.some((size) => size === width)
      await expectFits(table, threshold, stacked ? 'grid' : 'table-row')
      await expect(row.locator('td')).toHaveCount(columns)
      if (stacked) {
        const labels = await headers.allTextContents()
        const fields = path === '/projects/leads' ? [1, 3] : [0, 1, 2, 3, 4, 5]
        for (const index of fields) {
          const cell = row.locator('td').nth(index)
          await expect(cell).toHaveAttribute('data-label', labels[index])
          expect(await cell.evaluate((node) => getComputedStyle(node, '::before').display)).toBe('block')
        }
      }
    }
  }
})

test('宽视口内的窄报价栏也按明细分组，跨断点不重建输入或丢失草稿', async ({ page }) => {
  await setup(page)
  await page.goto(`/projects/${id}?tab=quote&edit=1`)
  const table = page.getByRole('table')
  const name = table.getByLabel('产品 / 服务', { exact: true })
  const remove = table.getByRole('button', { name: '删除此行' })
  const price = table.getByLabel('含税单价 (元)', { exact: true })
  await price.fill('125')
  const row = table.locator('tbody tr')
  const amount = row.getByText(/250\.00/)
  for (const width of [desktopMinWidth, 1440, 1920, desktopMinWidth]) {
    await page.setViewportSize({ width, height: 840 })
    await expectFits(table, 52, width === 1920 ? 'table-row' : 'grid')
    await expect(row.locator('td')).toHaveCount(7)
    await expect(row.locator('label:visible')).toHaveCount(width === 1920 ? 0 : 5)
    await expect(price).toBeFocused()
    await expect(price).toHaveValue('125')
    await expect(amount).toBeVisible()
    await expectCenteredRow(name, remove)
    await expectCenteredRow(price, amount)
    const [priceCell, amountCell] = await row.locator('td').evaluateAll((cells) =>
      cells.slice(4, 6).map((cell) => cell.getBoundingClientRect().top))
    expect(Math.abs(priceCell - amountCell)).toBeLessThan(1)
  }
  const step = page.locator('.mantine-Group-root').filter({ hasText: '初审 · 销售主管' }).filter({ hasText: '待提交' })
  await expectBadgePair(step.locator('.mantine-Badge-root'))

  await name.clear()
  await price.clear()
  await page.getByRole('button', { name: '保存报价' }).click()
  await expect(name).toBeFocused()
  await expect(price).toHaveAttribute('aria-invalid', 'true')
  await expectCenteredRow(name, remove)
  await expectCenteredRow(price, row.getByText('—', { exact: true }))
})

test('审批设置单侧校验不移动同行控件，缩至最小桌面宽度仍对齐并保留焦点', async ({ page }) => {
  await setup(page)
  await page.goto('/projects/settings')
  const row = page.locator('tbody tr').first()
  const name = row.getByLabel('层级名称 1', { exact: true })
  const approver = row.getByRole('combobox', { name: '审批人 1', exact: true })
  const order = row.locator('.mantine-Badge-root')
  const actions = ['上移', '下移', '删除层级'].map((label) => row.getByRole('button', { name: label }))
  await expect(approver).toHaveValue('销售主管')
  await expectCenteredRow(name, approver, order, ...actions)
  const icons = await Promise.all(actions.map((action) =>
    action.locator('svg').evaluate((icon) => icon.getBoundingClientRect().height)))
  expect(Math.max(...icons) - Math.min(...icons)).toBeLessThan(1)
  await name.clear()
  await page.getByRole('button', { name: '保存配置' }).click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription(/第 1 级请填写/)
  await expectCenteredRow(name, approver, order, ...actions)

  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  await expect(row).toHaveCSS('display', 'table-row')
  await expect(page.getByRole('columnheader', { name: '审批顺序' })).toBeVisible()
  await expect(order).toHaveText('1')
  await expectCenteredRow(name, approver, order, ...actions)
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription(/第 1 级请填写/)
})

test('单栏重复查看首行、点中间行和查看末行都到达详情，键盘返回原记录', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 640 })
  await page.goto('/projects/leads')
  const panel = page.getByRole('tabpanel')
  await panel.evaluate((node) => { node.style.maxWidth = '900px' })
  const title = page.getByRole('heading', { name: '线索详情' })
  const back = page.getByRole('button', { name: '返回原行' })
  const table = page.getByRole('table')
  await expect(back).toBeVisible()
  const list = (await table.boundingBox())!
  expect((await title.boundingBox())!.y).toBeGreaterThanOrEqual(list.y + list.height)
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
  await panel.evaluate((node) => { node.style.removeProperty('max-width') })
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(back).toBeHidden()
  const left = (await table.boundingBox())!
  expect((await title.boundingBox())!.x).toBeGreaterThan(left.x + left.width)
})

test('来源只展示摘要，展开仍能核对原文且保留转换输入', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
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
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await page.goto(`/projects/${id}`)
  const complete = page.getByRole('button', { name: '登记完结结果' })
  await expect(complete).toBeDisabled()
  await expect(page.getByText(/两项条件均满足并保存后/)).toHaveCount(1)
  // A changed approval and saved stage must have a newer version than the cached draft.
  project.version += 1
  project.canComplete = project.stageReady = true
  project.content.quotes[0].status = 'approved'
  project.content.stages[5] = { fields: { 投标策略: '确认' }, completedTasks: ['已确认'] }
  await page.reload()
  await expect(complete).toBeEnabled()
  await expect(page.getByText('已满足完结登记条件')).toHaveCount(1)
  const task = page.getByRole('checkbox', { name: '已确认' })
  await expect(task).toBeChecked()
  await task.uncheck()
  await expect(complete).toBeDisabled()
  await expect(page.getByText(/当前有未保存修改，请先保存后再推进阶段/)).toHaveCount(1)
})
