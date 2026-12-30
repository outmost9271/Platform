import { expect, test } from '@playwright/test'

const syncedAt = '2026-08-02T02:30:00Z'
const compactLabels = [
  '订单编号', '订单名称', '客户', '关联项目', '负责人', '订单日期', '订单状态', '订单金额', '币种', '备注',
  'CRM 记录 ID', 'CRM 修改时间', '订单同步时间',
]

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
  await expect(dialog.locator('dt')).toHaveText(compactLabels)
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

test('web-fields', { tag: '@只读详情按顺序分区，保留网页文本与精度，关闭归焦，未授权时恢复简版' }, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 560 })
  const order = {
    id: 'sample', sourceId: 'crm-sample', number: 'SO-SAMPLE', name: '演示订单', ownerId: 'test', ownerName: '演示负责人',
    customerName: '示例客户', projectName: '示例项目', amount: null, currency: 'CNY', orderDate: '2026-07-31',
    status: '已审核', sourceModifiedAt: null, syncedAt,
  }
  const remark = `第一行\n${'ABC123'.repeat(80)}\n最后一行`
  const contracts = '示例合同.pdf (1.25 MB)\n示例补充协议.pdf (12 KB)'
  const webFields = {
    manufacturerSales: '演示销售', partnerName: null, salesType: '直销', companyName: '演示公司',
    purchaseCost: '9,007,199,254,740,993.0100', performanceDepartment: '演示部门', marketingExpense: '20.00',
    usedMarketingExpense: '0', remainingMarketingExpense: '20.00', grossProfit: '-123.40', grossMargin: '-12.3400%',
    source: '演示来源', recordType: '演示业务', businessType: '演示商务', invoiceRequired: '是', invoiceType: '电子发票',
    invoiceEmail: 'invoice@example.invalid', contracts, contractType: '示例合同类型', profitCalculation: '否',
    targetGrossProfit: '  ', otherProfitRecovery: '', warrantyDays: '365', industryScenario: '演示场景',
    hasWarranty: '有', warrantyPeriod: '一年', serviceDeadline: '2027年7月31日', goldAdvanceBalance: '1,200.000',
    goldDeduction: '0.00', amount: '不使用重复金额', extra: '不显示未知字段',
  }
  const restricted = Promise.withResolvers<void>()
  let authorized = true
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: {
    userId: 'reader', role: 'User', permissions: ['salesOrders.access'],
  } }))
  await page.route('**/api/sales-orders**', async (route) => {
    const detail = new URL(route.request().url()).pathname === '/api/sales-orders/sample'
    if (detail && !authorized) await restricted.promise
    const response = detail
      ? { ...order, remark, webFields: authorized ? webFields : null }
      : { items: [order], total: 1, page: 1, pageSize: 20, owners: [], statuses: [], lastSyncedAt: syncedAt }
    const body = JSON.stringify(response).replace('"amount":null', '"amount":12345678901234567.123400')
    return route.fulfill({ contentType: 'application/json', body })
  })
  await page.goto('/sales-orders')
  const table = page.getByRole('table', { name: '销售订单' })
  const trigger = table.getByRole('button', { name: /演示订单/ })
  await trigger.press('Enter')
  const dialog = page.getByRole('dialog', { name: '销售订单详情' })
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(['基本信息', '质保情况', '预付款金额', '其他信息'])
  const basic = dialog.getByRole('region', { name: '基本信息' })
  await expect(basic.locator('dt')).toHaveText([
    '销售订单编号', '项目名称', '客户名称', '原厂销售', '合作甲方名称', '销售类型', '所属公司', '订单金额', '采购成本',
    '负责人', '业绩部门', '市场活动费用', '已使用市场活动费用', '剩余可申请市场活动费用', '毛利额', '不含税毛利率',
    '来源', '业务类型', '商务类型', '是否开票', '开票类型', '发票收件邮箱', '合同上传', '合同类型', '是否利润计算',
    '目标毛利额(隐藏)', '备注', '其他利润补回', '质保期天数', '行业场景',
  ])
  await expect(basic.locator('dd')).toHaveText([
    order.number, order.projectName, order.customerName, '演示销售', '—', '直销', '演示公司', '12,345,678,901,234,567.123400',
    '9,007,199,254,740,993.0100', order.ownerName, '演示部门', '20.00', '0', '20.00', '-123.40', '-12.3400%',
    '演示来源', '演示业务', '演示商务', '是', '电子发票', 'invoice@example.invalid', contracts, '示例合同类型', '否', '—',
    remark, '—', '365', '演示场景',
  ])
  const warranty = dialog.getByRole('region', { name: '质保情况' })
  await expect(warranty.locator('dt')).toHaveText(['是否有质保', '质保期', '服务截止日期'])
  await expect(warranty.locator('dd')).toHaveText(['有', '一年', '2027年7月31日'])
  const advance = dialog.getByRole('region', { name: '预付款金额' })
  await expect(advance.locator('dt')).toHaveText(['金牌预付款余额', '金牌扣款金额'])
  await expect(advance.locator('dd')).toHaveText(['1,200.000', '0.00'])
  const other = dialog.getByRole('region', { name: '其他信息' })
  await expect(other.locator('dt')).toHaveText(['订单名称', '订单日期', '订单状态', '币种', 'CRM 记录 ID', 'CRM 修改时间', '订单同步时间'])
  await expect(other.locator('dd')).toHaveText([order.name, order.orderDate, order.status, order.currency, order.sourceId, '—', '2026-08-02 10:30'])
  await expect(dialog.locator('dt')).toHaveCount(42)
  await expect(dialog.locator('a, input, textarea')).toHaveCount(0)
  const attachments = basic.locator('dd').filter({ hasText: '示例合同.pdf' })
  expect(await attachments.innerText()).toBe(contracts)
  expect(await basic.locator('dd').filter({ hasText: '第一行' }).innerText()).toBe(remark)
  const last = other.locator('dd').last()
  await expect(last).not.toBeInViewport()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
  expect(await dialog.evaluate((el) => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()

  authorized = false
  try {
    await trigger.press('Enter')
    await expect(dialog).toBeVisible()
    await expect(dialog).not.toContainText(contracts)
  } finally {
    restricted.resolve()
  }
  await expect(dialog.locator('dt')).toHaveText(compactLabels)
  await expect(dialog).not.toContainText(contracts)
  await expect(dialog).toContainText('12,345,678,901,234,567.123400')
})
