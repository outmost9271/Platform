import { expect, test, type Page } from '@playwright/test'

const owner = { id: '00000000-0000-4000-8000-000000000001', name: '示例负责人' }
const current = {
  id: 'current', sourceId: 'FX-001', name: '在途示例', ownerId: owner.id, ownerName: owner.name,
  customerId: 'customer', customerName: '示例客户', channelId: 'channel', channelName: '示例渠道', contacts: ['甲', '乙'],
  sourceType: '扩容增购', projectType: '其他', projectStatus: '重点跟踪', stage: '商务谈判', expectedSigningDate: '2026-05-01',
  opportunityAmount: 12345.67, issue: '', updatedAt: '2026-04-10T04:00:00Z', sourceModifiedAt: '2026-04-09T18:00:00Z',
  active: true, fields: [{ label: '动因', value: '示例补充资料' }],
}
const history = {
  ...current, id: 'history', sourceId: 'FX-002', name: '历史示例', active: false, stage: '原单归档', projectStatus: '已成交',
  opportunityAmount: null, sourceType: null, projectType: '未填写', issue: '缺少商机金额和原类型',
}

async function mockProjects(page: Page, admin = true) {
  const queries: Record<string, string>[] = []
  const unexpected: string[] = []
  let denied = false
  await page.route('**/api/**', (route) => {
    const { pathname, searchParams } = new URL(route.request().url())
    if (route.request().method() === 'GET') {
      if (pathname === '/api/config') return route.fulfill({ json: { title: 'YIIXCRM' } })
      if (pathname === '/api/account/profile') return route.fulfill({ json: {
        userId: owner.id, role: admin ? 'Admin' : 'User', permissions: ['projects.access'],
      } })
      if (pathname === '/api/sales-projects/metadata') return route.fulfill({ json: {
        userId: owner.id, isAdmin: admin, canApprove: admin, canReadChannels: admin, users: [owner], stages: [],
      } })
      if (pathname === '/api/sales-projects') return route.fulfill({ json: { items: [], total: 0, stageCounts: [] } })
      if (pathname === '/api/admin/directory-sync/projects') {
        const query = Object.fromEntries(searchParams)
        queries.push(query)
        if (denied) return route.fulfill({ status: 403 })
        const items = [current, history].filter((item) => (!query.ownerId || item.ownerId === query.ownerId) &&
          (!query.stage || item.stage === query.stage) && (query.issuesOnly !== 'true' || item.issue) && item.name.includes(query.search ?? ''))
        const end = Number(query.page)
        return route.fulfill({ json: {
          items: items.slice(end - 1, end), total: items.length, pageSize: 1, owners: [owner], stages: [current.stage, history.stage], configured: true,
        } })
      }
    }
    unexpected.push(`${route.request().method()} ${pathname}`)
    return route.fulfill({ status: 404 })
  })
  return { queries, unexpected, deny: () => { denied = true } }
}

test('fxiaoke-read-only', { tag: '@管理员按原阶段浏览纷享项目，翻页和筛选不进入本地项目流程' }, async ({ page }) => {
  const api = await mockProjects(page)
  await page.goto('/projects?view=list')
  const tab = page.getByRole('tab', { name: '纷享项目' })
  await tab.click()
  await expect(page).toHaveURL('/projects/fxiaoke')
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('link', { name: '项目管理' })).toHaveAttribute('aria-current', 'location')
  await expect(page.getByText(/不能发起本地审批，也不会自动计入业绩/)).toBeVisible()
  const table = page.getByRole('table', { name: '纷享项目列表' })
  for (const value of [current.stage, current.projectStatus, current.sourceType, current.projectType, '12,345.67', '正常']) {
    await expect(table).toContainText(value)
  }
  await table.getByRole('button', { name: current.name }).press('Enter')
  const dialog = page.getByRole('dialog')
  for (const value of [current.sourceId, '甲、乙', current.channelName, '示例补充资料', '2026-04-10 02:00']) {
    await expect(dialog).toContainText(value)
  }
  await expect(dialog.getByRole('textbox')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /编辑|提交|审批|推进/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '2', exact: true }).click()
  const archived = table.getByRole('button', { name: history.name })
  await archived.click()
  await expect(dialog).toContainText(history.stage)
  await expect(dialog).toContainText(history.issue)
  await expect(dialog.locator('dt').filter({ hasText: '商机金额' }).locator('..')).toHaveText('商机金额—')
  await page.keyboard.press('Escape')
  await expect(archived).toBeFocused()
  expect(api.queries.at(-1)).toEqual({ page: '2', issuesOnly: 'false' })

  const filters = page.getByRole('search', { name: '筛选纷享项目' })
  await filters.getByText('待核对', { exact: true }).click()
  await expect(page.getByText('共 1 个纷享项目')).toBeVisible()
  await filters.getByLabel('负责人', { exact: true }).click()
  await page.getByRole('option', { name: owner.name }).click()
  await expect(archived).toBeVisible()
  await filters.getByLabel('原阶段', { exact: true }).click()
  await page.getByRole('option', { name: history.stage }).click()
  const search = filters.getByPlaceholder('搜索纷享项目')
  await search.fill(' 历史 ')
  await search.press('Enter')
  await expect(archived).toBeVisible()
  expect(api.queries.at(-1)).toEqual({ page: '1', issuesOnly: 'true', ownerId: owner.id, stage: history.stage, search: '历史' })
  await filters.getByRole('button', { name: '清空筛选' }).click()
  await expect(search).toBeFocused()
  await expect(table.getByRole('button', { name: current.name })).toBeVisible()
  await expect.poll(() => api.queries.at(-1)).toEqual({ page: '1', issuesOnly: 'false' })
  api.deny()
  await filters.getByRole('button', { name: '刷新纷享项目' }).click()
  await expect(page.getByText('当前账号无法查看纷享项目。')).toBeVisible()
  await expect(table).toHaveCount(0)
  expect(api.unexpected).toEqual([])
})

test('fxiaoke-access', { tag: '@普通项目成员直达纷享项目地址时既无入口也不读取数据' }, async ({ page }) => {
  const api = await mockProjects(page, false)
  await page.goto('/projects/fxiaoke')
  await expect(page.getByText('当前账号没有访问权限，请联系管理员。')).toBeVisible()
  await expect(page.getByRole('tab', { name: '纷享项目' })).toHaveCount(0)
  expect(api.queries).toEqual([])
  expect(api.unexpected).toEqual([])
})
