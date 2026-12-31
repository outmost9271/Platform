import { expect, test, type Page } from '@playwright/test'
import type { ProjectDetail, ProjectMetadata } from '../../src/features/projects/public/contracts'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectCenteredRow, loginAdmin } from './helpers'

const api = '/api/sales-projects'
const id = '01900000-0000-7000-8000-000000000050'
const quoteId = '01900000-0000-7000-8001-000000000001'
const projectName = '安装项目'.repeat(45)
const date = '2026-12-10'
const timestamp = Date.parse(date)
const base = { customerName: '客户资料'.repeat(30), ownerName: '销售代表', customerId: 'customer', ownerId: 'owner' }

async function setup(page: Page, reviewer = false) {
  await loginAdmin(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 560 })
  const metadata: ProjectMetadata = {
    stageLayout: 'horizontal',
    userId: reviewer ? 'reviewer' : 'owner', isAdmin: true, canApprove: true, canReadChannels: true, requestToken: 'fixture',
    users: [{ id: 'owner', name: '销售代表' }, { id: 'sales', name: '销售主管' }, { id: 'reviewer', name: '复核人员' }],
    stages: ['需求识别', '价值认可', '推动立项', '引导采购', '制定投标策略', '项目完结'].map((name, i) => ({
      number: i + 1, name, fields: i === 5 ? ['项目结果'] : i === 4 ? ['投标策略'] : [], tasks: i === 5 ? [] : ['已确认'],
    })),
  }
  const steps = [{ label: '初审', userId: 'reviewer' }, { label: '复核', userId: 'sales' }]
  const project: ProjectDetail = {
    ...base, id, code: 'XM001', name: projectName, stage: 4, result: 'open', createdAt: timestamp, updatedAt: timestamp,
    opportunityAmount: 9999999999.99, estimatedGrossProfit: 1888888888.99, projectStatus: 'highRisk', isImportant: false, isLowRisk: false,
    projectType: 'initialContact', expectedSigningDate: date,
    stagePath: [1, 2, 3, 4, 5, 6], allowedProjectTypes: ['initialContact', 'other'],
    contacts: [{ id: 'contact', name: '联系人' }], contactsUnknown: false, channels: [],
    completedDate: null, version: 1, stageReady: false, canComplete: false, salesOrders: [],
    content: {
      requirement: '安装需求', budget: '预算', stages: {}, completedBy: null,
      quotes: [{
        id: quoteId, code: 'BJ0001', status: reviewer ? 'pending' : 'draft',
        customerName: reviewer ? base.customerName : '', projectName: reviewer ? projectName : '',
        approvalRouteId: reviewer ? 'standard' : null, approvalRouteName: reviewer ? '通用路线' : null,
        submittedBy: reviewer ? base.ownerId : null, submittedByName: reviewer ? base.ownerName : '', submittedAt: reviewer ? timestamp : null,
        withdrawnBy: null, withdrawnByName: '', withdrawnAt: null, note: '', total: 240,
        steps: reviewer ? steps.map((item, i) => ({
          ...item, userName: i ? '销售主管' : '复核人员', status: i ? 'waiting' : 'pending', decidedAt: null, opinion: '',
        })) : [],
        costTotal: 120, pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 1, cloud: 1, service: 0.5 } }, partners: [], companyRoles: [], winningTier: 0,
        lines: [{ groupKey: 1, category: 'service', amount: 240, product: '网络安装', name: '安装服务', specification: 'A'.repeat(90), quantity: 2, unit: '次',
          costPrice: 60, unitPrice: 120, taxRate: '6%', remark: '' }],
      }],
      followUps: [{
        id: 'follow-up', date, content: 'A'.repeat(300), nextPlan: '下次确认'.repeat(50), userId: 'owner', userName: '销售代表', createdAt: timestamp,
        contacts: [{ id: 'contact', name: '原客户联系人' }],
        channels: [{ id: 'east', fullName: '信息技术服务'.repeat(24), contacts: [{ id: 'lin', name: '林工' }] }],
      }],
      events: [{ type: 'create', description: '创建项目'.repeat(40), userName: '销售代表', userId: 'owner', time: timestamp }],
    },
  }
  const data: Record<string, unknown> = {
    '': { items: [project], total: 1, page: 1, stageCounts: [0, 0, 0, 1, 0, 0, 0] },
    '/metadata': metadata,
    '/approvals': reviewer ? { items: [{ id, name: project.name, code: project.code, version: 1, quote: project.content.quotes[0] }], total: 1 }
      : { items: [], total: 0 },
    '/approval-settings': { version: 1, routes: [{ id: 'standard', name: '通用路线', steps }], defaultRouteId: 'standard', assignments: [] }, [`/${id}`]: project,
  }
  await page.route(`**${api}**`, (route) => {
    const path = new URL(route.request().url()).pathname.slice(api.length)
    expect(route.request().method()).toBe('GET')
    expect(data[path]).toBeDefined()
    return route.fulfill({ json: data[path] })
  })
  return project
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('facts-direct', { tag: '@项目摘要按完整字段换排，不拆开标签或常规字段值' }, async ({ page }) => {
  const project = await setup(page)
  project.name = '设备升级'
  project.code = 'XM0123456789AB'
  project.customerName = '华东精密传动设备有限公司'
  await page.goto(`/projects/${id}`)
  const facts = page.getByLabel('项目基本信息')
  await expect(facts.locator('dd')).toHaveCount(10)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const width of [desktopMinWidth, 1560]) {
    await page.setViewportSize({ width, height: 900 })
    const layout = await facts.evaluate((list) => ({
      rows: new Set([...list.querySelectorAll('dt')].map(label => label.getBoundingClientRect().top)).size,
      wrapped: [...list.querySelectorAll('dt, dd')].filter(node =>
        node.scrollHeight > Math.ceil(parseFloat(getComputedStyle(node).lineHeight)) || node.scrollWidth > node.clientWidth + 1
      ).map(node => node.textContent),
      overflow: list.scrollWidth > list.clientWidth + 1,
    }))
    expect(layout).toEqual({ rows: 2, wrapped: [], overflow: false })
  }
})

test('linked-facts', { tag: '@项目列表与摘要显示多位联系人，长渠道名整行换排，切换到报价单列表保留完整摘要和高度' }, async ({ page }) => {
  const project = await setup(page)
  project.name = '设备升级'
  project.customerName = '华东精密传动设备有限公司'
  project.contacts = [{ id: 'a', name: '陈工' }, { id: 'b', name: '王工' }]
  const longName = '信息技术服务'.repeat(24)
  project.channels = [{ id: 'east', fullName: '东海信息' }, { id: 'west', fullName: longName }]
  await page.setViewportSize({ width: 1560, height: 900 })
  await page.goto('/projects?view=list')
  const row = page.getByRole('link', { name: /设备升级/ })
  await expect(row).toContainText('陈工、王工')
  await row.click()
  const facts = page.getByLabel('项目基本信息')
  await expect(facts).toContainText('陈工、王工')
  const channels = facts.locator('dd').filter({ hasText: '东海信息' })
  await expect(channels).toHaveText(`东海信息、${longName}`)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const tops = await facts.locator('dt').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top))
  expect(new Set(tops.slice(0, 5)).size).toBe(1)
  expect(new Set(tops.slice(5, 10)).size).toBe(1)
  expect(tops[5]).toBeGreaterThan(tops[0])
  expect(tops[10]).toBeGreaterThan(tops[5])
  expect(await channels.evaluate(node => node.clientHeight > parseFloat(getComputedStyle(node).lineHeight) &&
    node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await fits(page)
  const values = await facts.locator('dd').allTextContents()
  const height = await facts.evaluate(node => node.clientHeight)
  await page.getByRole('tab', { name: '报价单' }).click()
  await expect(page.getByRole('table', { name: '报价单列表' })).toBeVisible()
  await expect(facts.locator('dd')).toHaveText(values)
  expect(await facts.evaluate(node => node.clientHeight)).toBe(height)
  await fits(page)
})

test('long-records', { tag: '@最小桌面宽度的长项目、客户及审批记录不挤走操作；历史记录完整显示' }, async ({ page }) => {
  const project = await setup(page, true)
  await page.goto('/projects?view=list')
  const title = page.getByRole('heading', { level: 1 })
  await expect(title).toHaveText('项目管理')
  await expectCenteredRow(page.getByPlaceholder('搜索项目、客户或项目编号'), page.getByRole('button', { name: '刷新', exact: true }),
    page.getByRole('button', { name: '新建项目' }))
  const row = page.getByRole('link', { name: /安装项目/ })
  await expect(row).toContainText(project.contacts[0].name)
  await expect(row).toContainText('高风险')
  await expect(row).toContainText('接触类')
  await expect(row).toContainText(date)
  await fits(page)
  await row.click()
  await expect(title).toHaveText(project.name)
  await expect(title).toBeVisible()
  const back = page.getByRole('link', { name: '返回项目列表' })
  await expect(back).toHaveAttribute('href', '/projects?view=list')
  await expect(back).toHaveCSS('width', '40px')
  await expect(back).toHaveCSS('height', '40px')
  const entry = (await back.boundingBox())!
  const name = (await title.boundingBox())!
  const line = await title.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight))
  expect(name.x - entry.x - entry.width).toBeCloseTo(12, 0)
  expect(Math.abs(entry.y + entry.height / 2 - name.y - line / 2)).toBeLessThan(1)
  await expect(page.getByRole('tablist')).toHaveAccessibleName('项目详情')
  await expect(page.getByRole('button', { name: '进入下一阶段' })).toBeDisabled()
  const amount = page.getByLabel('项目基本信息').locator('dd').filter({ hasText: /9,999,999,999\.99/ })
  await expect(amount).toBeVisible()
  expect(await amount.evaluate((el) => el.scrollHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true)
  await fits(page)
  await page.getByRole('tab', { name: '跟进记录' }).click()
  const followUps = page.getByRole('list', { name: '跟进记录' })
  const record = project.content.followUps[0]
  for (const value of [record.content, record.nextPlan, '原客户联系人', record.channels![0].fullName, '林工']) {
    await expect(followUps).toContainText(value)
  }
  await fits(page)
  await page.getByRole('tab', { name: '操作记录' }).click()
  const events = page.getByRole('list', { name: '操作记录' })
  await expect(events).toContainText(project.content.events[0].description)
  await expect(events.getByRole('button')).toHaveCount(0)
  await fits(page)
  await page.goto('/projects/approvals')
  await expect(title).toHaveText('项目管理')
  await expectCenteredRow(page.getByRole('radiogroup', { name: '审批范围' }), page.getByRole('button', { name: '刷新报价审批' }))
  const trigger = page.getByRole('link', { name: `去审批 ${project.name} BJ0001`, exact: true })
  await expect(trigger).toBeVisible()
  await expect(trigger).toBeInViewport()
  await expect(trigger).toHaveAttribute('href', `/projects/${id}?view=quote&quoteId=${quoteId}&from=approvals`)
  await fits(page)
  await trigger.press('Enter')
  const paper = page.getByRole('region', { name: '报价单', exact: true })
  await expect(paper.getByRole('heading', { level: 1 })).toHaveText('报价单 BJ0001')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(paper).toContainText(project.name)
  await expect(paper).toContainText(project.customerName)
  await expect(page.getByLabel('审批意见')).toBeVisible()
  await fits(page)
  const returnToInbox = paper.getByRole('link', { name: '返回报价审批' })
  await expect(returnToInbox).toBeInViewport()
  await returnToInbox.click()
  await expect(trigger).toBeFocused()
})

test('quote-reflow', { tag: '@打开编制中报价即可编辑，窄容器重排保留输入，返回列表前确认未保存的修改' }, async ({ page }) => {
  await setup(page)
  const listUrl = `/projects/${id}?view=quote`
  await page.goto(listUrl)
  const list = page.getByRole('table', { name: '报价单列表' })
  await list.getByRole('link', { name: '查看报价单 BJ0001', exact: true }).click()
  const paper = page.getByRole('region', { name: '报价单', exact: true })
  const items = paper.getByRole('table', { name: '第 1 组物料明细' })
  await expect(items.getByLabel('第 1 行物料名称')).toHaveValue('安装服务')
  await expect(page.getByRole('button', { name: /编辑报价|退出编辑/ })).toHaveCount(0)
  const price = page.getByLabel('第 1 行销售单价')
  await price.fill('76.05')
  for (const width of ['480px', '100%']) {
    await paper.evaluate((node, value) => { node.style.width = value }, width)
    await expect(price).toHaveValue('76.05')
    await expect(paper.locator('output')).toHaveText(/152\.10/)
    await expect(items.getByRole('columnheader', { name: '操作' })).toHaveCount(0)
    await paper.getByRole('button', { name: '删除物料' }).click()
    const remove = page.getByRole('dialog', { name: '删除物料' })
    await expect(remove.getByRole('button', { name: '删除物料' })).toBeDisabled()
    await remove.getByRole('combobox').click()
    await page.getByRole('option', { name: /安装服务/ }).click()
    await expect(remove.getByRole('button', { name: '删除物料' })).toBeEnabled()
    await remove.getByRole('button', { name: '取消' }).click()
    await expect(price).toHaveValue('76.05')
    expect(await paper.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await fits(page)
  }
  const back = paper.getByRole('link', { name: '返回报价单列表' })
  await back.click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page).toHaveURL(`${listUrl}&quoteId=${quoteId}`)
  await expect(price).toHaveValue('76.05')
  await back.click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(page).toHaveURL(listUrl)
  await expect(list).toBeVisible()
  await expect(price).toHaveCount(0)
})

for (const reviewer of [true, false]) {
  test(`conflict-${reviewer ? 'review' : 'quote'}`, { tag: `@${reviewer ? '审批意见' : '保存报价'}冲突时保留输入，不允许用旧缓存或刷新失败解除锁定` }, async ({ page }) => {
    const project = await setup(page, reviewer)
    project.content.quotes.push({
      id: '01900000-0000-7000-8001-000000000002', code: 'BJ0002', status: 'draft', lines: [], total: 0, costTotal: 0, pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 1, cloud: 1, service: 1 } }, partners: [], companyRoles: [], winningTier: 0, note: '另一张报价单',
      projectName: '', customerName: '', submittedBy: null, submittedByName: '', submittedAt: null,
      withdrawnBy: null, withdrawnByName: '', withdrawnAt: null, approvalRouteId: null, approvalRouteName: null, steps: [],
    })
    await page.goto(`/projects/${id}?view=quote&quoteId=${quoteId}`)
    const field = page.getByLabel(reviewer ? '审批意见' : '产品配置说明')
    const submit = page.getByRole('button', { name: reviewer ? '驳回' : '保存报价', exact: true })
    await field.fill('本地修改')
    const stale = structuredClone(project)
    await page.route(`**${api}/${id}/quotes/${quoteId}${reviewer ? '/decision' : ''}`, (route) => {
      expect(route.request().method()).toBe(reviewer ? 'POST' : 'PUT')
      expect(route.request().postDataJSON()).toEqual(reviewer
        ? { version: 1, step: 0, approve: false, opinion: '本地修改' }
        : { version: 1, lines: project.content.quotes[0].lines, note: '本地修改', partners: [], companyRoles: [], winningTier: 0, pricing: project.content.quotes[0].pricing })
      project.version++
      return route.fulfill({ status: 409, json: {} })
    })
    await submit.click()
    const reload = page.getByRole('button', { name: '刷新最新数据' })
    for (const status of [200, 503]) {
      await page.route(`**${api}/${id}`, (route) => route.fulfill({ status, json: stale }), { times: 1 })
      const response = page.waitForResponse((res) => res.url().endsWith(`/${id}`) && res.status() === status)
      await reload.click()
      await response
      await expect(reload).toBeEnabled()
      await expect(field).toHaveValue('本地修改')
      await expect(submit).toBeDisabled()
    }
    await reload.click()
    await expect(reload).toHaveCount(0)
    await expect(page.getByRole('region', { name: '报价单', exact: true }).getByRole('heading', { level: 1 })).toHaveText('报价单 BJ0001')
    await expect(field).toHaveValue('')
    await expect(submit).toBeEnabled()
  })
}
