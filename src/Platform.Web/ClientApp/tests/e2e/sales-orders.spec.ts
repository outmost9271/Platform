import { expect, test } from '@playwright/test'

const syncedAt = '2026-08-02T02:30:00Z'

test('access-and-empty', { tag: '@登录并单独授权才读取订单，区分尚未同步与同步后无订单' }, async ({ page }) => {
  let permissions: string[] | undefined
  let reads = 0
  await page.route('**/api/account/profile', (route) => route.fulfill(permissions
    ? { json: { userId: 'reader', role: 'User', permissions } } : { status: 401 }))
  await page.route('**/api/sales-orders**', (route) => route.fulfill({ json: {
    items: [], total: 0, page: 1, pageSize: 20, owners: [], statuses: [], lastSyncedAt: ++reads === 1 ? null : syncedAt,
  } }))
  const entry = page.getByRole('link', { name: '销售订单', exact: true })
  await page.goto('/sales-orders')
  await expect(page).toHaveURL(`/account/login?from=${encodeURIComponent('/sales-orders')}`)
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await expect(entry).toHaveCount(0)
  expect(reads).toBe(0)
  permissions = ['projects.access']
  await page.goto('/sales-orders')
  await expect(page.getByText(/当前账号没有销售订单查看权限/)).toBeVisible()
  await expect(entry).toHaveCount(0)
  expect(reads).toBe(0)
  permissions = ['salesOrders.access']
  await page.reload()
  await expect(entry).toHaveAttribute('aria-current', 'location')
  await expect(page.getByRole('link', { name: '项目管理' })).toHaveCount(0)
  await expect(page.getByText('尚未同步销售订单')).toBeVisible()
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(page.getByText('暂无销售订单')).toBeVisible()
  await expect(page.getByText('最近同步 2026-08-02 10:30')).toBeVisible()
  await expect(page.getByText('尚未同步销售订单')).toHaveCount(0)
})

test('read-only', { tag: '@订单按服务端分页与筛选，整行打开只读详情，保留原始金额与缺失字段，失权撤下记录' }, async ({ page }) => {
  const order = {
    id: 'local-1', sourceId: 'crm-1', name: '设备采购', number: 'SO-001', ownerId: 'a+b', ownerName: '陈晓',
    customerName: '客户甲', projectName: null, status: null, amount: null, currency: null, orderDate: '2026-07-31',
    sourceModifiedAt: null, syncedAt,
  }
  const other = { ...order, id: 'local-2', sourceId: 'crm-2', name: '专项服务', number: 'SO-002', status: '已审核', amount: 0, currency: 'USD' }
  const meta = { pageSize: 1, owners: [{ id: order.ownerId, name: order.ownerName }], statuses: ['已审核'], lastSyncedAt: syncedAt }
  let denied = false
  const requests: string[] = []
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: {
    userId: 'reader', role: 'User', permissions: denied ? [] : ['salesOrders.access'],
  } }))
  await page.route('**/api/sales-orders**', (route) => {
    const request = route.request()
    const { pathname, searchParams } = new URL(request.url())
    requests.push(request.method())
    if (denied && pathname === '/api/sales-orders/local-1') return route.fulfill({ status: 403 })
    const current = Number(searchParams.get('page'))
    const filtered = searchParams.get('search') === '采购&A' && searchParams.get('ownerId') === order.ownerId &&
      searchParams.get('status') === other.status && current === 1
    const response = pathname === '/api/sales-orders/local-1' ? { ...order, remark: '仅在详情中返回' }
      : { ...meta, page: current, total: filtered ? 0 : 2, items: filtered ? [] : [current === 2 ? other : order] }
    // A JSON number that would lose its fractional part if decoded as a JS Number first.
    const body = JSON.stringify(response).replace('"amount":null', '"amount":1234567890123456.123456')
    return route.fulfill({ contentType: 'application/json', body })
  })
  await page.goto('/sales-orders')
  const table = page.getByRole('table', { name: '销售订单' })
  await expect(table).toContainText('1,234,567,890,123,456.123456')
  await expect(table).not.toContainText('仅在详情中返回')
  await expect(page.getByRole('main').getByRole('button', { name: /新增|编辑|删除|上传|同步/ })).toHaveCount(0)
  const lastCell = (await table.getByRole('cell').last().boundingBox())!
  await page.mouse.click(lastCell.x + lastCell.width / 2, lastCell.y + lastCell.height / 2)
  const dialog = page.getByRole('dialog', { name: '销售订单详情' })
  await expect(dialog).toContainText('仅在详情中返回')
  await expect(dialog).toContainText('1,234,567,890,123,456.123456')
  for (const label of ['订单状态', '币种']) {
    await expect(dialog.locator('dl > div').filter({ hasText: label }).locator('dd')).toHaveText('—')
  }
  await expect(dialog.getByRole('button', { name: /新增|编辑|删除|上传|同步|保存/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(table.getByRole('button', { name: /设备采购/ })).toBeFocused()
  await page.getByRole('button', { name: '2', exact: true }).click()
  await expect(table).toContainText('0 USD')
  const search = page.getByRole('textbox', { name: /搜索订单/ })
  await search.fill(' 采购&A ')
  await search.press('Enter')
  await expect(table).toContainText('设备采购')
  await page.getByRole('combobox', { name: '负责人' }).click()
  await page.getByRole('option', { name: '陈晓' }).click()
  await page.getByRole('combobox', { name: '订单状态' }).click()
  await page.getByRole('option', { name: other.status }).click()
  await expect(page.getByText('未找到符合条件的销售订单')).toBeVisible()
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(search).toBeFocused()
  await expect(table).toContainText('设备采购')
  denied = true
  await table.getByRole('button', { name: /设备采购/ }).press('Enter')
  await expect(page.getByText(/当前账号没有销售订单查看权限/)).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(table).toHaveCount(0)
  expect([...new Set(requests)]).toEqual(['GET'])
})
