import { expect, test, type Page } from '@playwright/test'

const syncedAt = '2026-08-02T02:30:00Z'
const contract = { id: 'ab'.repeat(32), name: '采购合同（签章版）100%.pdf', size: 1536 }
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
    // A non-admin must not gain a download action even if metadata is present.
    const response = pathname === '/api/sales-orders/local-1' ? { ...order, remark: '仅在详情中返回', contractFiles: [contract] }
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
  await expect(dialog).not.toContainText(contract.name)
  await expect(dialog.getByRole('button', { name: /新增|编辑|删除|上传|下载|同步|保存/ })).toHaveCount(0)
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

const sampleOrder = {
  id: 'sample', sourceId: 'crm-sample', number: 'SO-SAMPLE', name: '演示订单', ownerId: 'test', ownerName: '演示负责人',
  customerName: '示例客户', projectName: '示例项目', amount: null, currency: 'CNY', orderDate: '2026-07-31',
  status: '已审核', sourceModifiedAt: null, syncedAt,
}

test('won-project-order', { tag: '@从赢单直达非当页订单，查看项目需要项目权限，关闭清除直达参数' }, async ({ page }) => {
  const id = '01900000-0000-7000-8000-000000000021'
  const linkedProjectId = '01900000-0000-7000-8000-000000000022'
  const permissions = ['salesOrders.access']
  await page.route('**/api/account/profile', route => route.fulfill({ json: { userId: 'reader', role: 'User', permissions } }))
  await page.route('**/api/sales-orders**', route => route.fulfill({ json:
    new URL(route.request().url()).pathname === `/api/sales-orders/${id}`
      ? { ...sampleOrder, id, number: 'SO-LINKED', linkedProjectId, remark: null }
      : { items: [sampleOrder], total: 2, page: 1, pageSize: 1, owners: [], statuses: [], lastSyncedAt: syncedAt },
  }))
  await page.goto(`/sales-orders?orderId=${id}`)
  const detail = page.getByRole('dialog', { name: '销售订单详情' })
  const link = detail.getByRole('link', { name: '查看赢单项目' })
  await expect(detail).toContainText('SO-LINKED')
  await expect(link).toHaveCount(0)
  permissions.push('projects.access')
  await page.reload()
  await expect(link).toHaveAttribute('href', `/projects/${linkedProjectId}`)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/sales-orders')
  await expect(detail).toHaveCount(0)
})

test('web-fields', { tag: '@只读详情按顺序分区，保留网页文本与精度，旧合同仅显示清单，关闭归焦，未授权时恢复简版' }, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 560 })
  const order = sampleOrder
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
    userId: 'reader', role: authorized ? 'Admin' : 'User', permissions: ['salesOrders.access'],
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
    '演示来源', '演示业务', '演示商务', '是', '电子发票', 'invoice@example.invalid', /示例合同\.pdf.*原件尚未同步/s, '示例合同类型', '否', '—',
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
  expect(await attachments.getByText(contracts, { exact: true }).innerText()).toBe(contracts)
  await expect(dialog.getByRole('button', { name: /下载/ })).toHaveCount(0)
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

const supplement = { id: 'cd'.repeat(32), name: `补充协议-${'ABC123'.repeat(30)}.pdf`, size: 1310720 }

async function openContracts(page: Page, contractFiles: unknown[]) {
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'reader', role: 'Admin' } }))
  await page.route('**/api/sales-orders?*', (route) => route.fulfill({ json: {
    items: [sampleOrder], total: 1, page: 1, pageSize: 20, owners: [], statuses: [], lastSyncedAt: syncedAt,
  } }))
  await page.route('**/api/sales-orders/sample', (route) => route.fulfill({ json: {
    ...sampleOrder, remark: null, webFields: { contracts: '旧清单.pdf（123 B）' }, contractFiles,
  } }))
  await page.goto('/sales-orders')
  await page.getByRole('button', { name: /演示订单/ }).click()
  const dialog = page.getByRole('dialog', { name: '销售订单详情' })
  const field = dialog.locator('dl > div').filter({ hasText: '合同上传' })
  return { dialog, field }
}

test('contract-download', { tag: '@合同原位逐个下载，校验标识和元数据，保留中文名与二进制，等待时阻止重复请求' }, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 560 })
  const bytes = Buffer.alloc(contract.size, Buffer.from([0, 255, 128, 10, 13, 37]))
  const release = Promise.withResolvers<void>()
  const requests: string[] = []
  await page.route('**/api/sales-orders/*/contracts/*', async (route) => {
    requests.push(`${route.request().method()} ${route.request().url()}`)
    await release.promise
    await route.fulfill({ contentType: 'application/octet-stream', body: bytes, headers: {
      'Content-Disposition': `attachment; filename="contract.pdf"; filename*=UTF-8''${encodeURIComponent(contract.name)}`,
    } })
  })
  const { dialog, field } = await openContracts(page, [
    contract, supplement, contract, null, { ...contract, id: 'A'.repeat(64) }, { ...contract, id: '../other' },
    { ...contract, id: '1'.repeat(64), size: -1 }, { ...contract, id: '2'.repeat(64), name: '../bad.pdf' },
  ])
  await expect(field.getByRole('button')).toHaveCount(2)
  await expect(field.getByText(contract.name)).toBeVisible()
  await expect(field.getByText('1.5 KB')).toBeVisible()
  await expect(field.getByText(supplement.name)).toBeVisible()
  await expect(field.getByText('1.25 MB')).toBeVisible()
  await expect(dialog).not.toContainText('旧清单')
  await expect(dialog.locator('a')).toHaveCount(0)
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(requests).toHaveLength(0)
  const button = field.getByRole('button', { name: `下载 ${contract.name}`, exact: true })
  const pending = page.waitForEvent('download')
  try {
    await button.press('Enter')
    await expect(button).toBeDisabled()
    await button.evaluate((el) => (el as HTMLButtonElement).click())
  } finally {
    release.resolve()
  }
  const download = await pending
  expect(download.suggestedFilename()).toBe(contract.name)
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  expect(Buffer.concat(chunks)).toEqual(bytes)
  await expect(button).toBeEnabled()
  await expect(page).toHaveURL('/sales-orders')
  expect(requests).toEqual([`GET ${new URL(page.url()).origin}/api/sales-orders/sample/contracts/${contract.id}`])
})

test('contract-failures', { tag: '@原件失效撤下对应入口，非附件响应不保存，重试遇失权撤下订单' }, async ({ page }) => {
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  let denied = false
  await page.route('**/api/sales-orders/*/contracts/*', (route) => {
    if (route.request().url().endsWith(`/${supplement.id}`)) return route.fulfill({ status: 404 })
    return route.fulfill(denied ? { status: 403 } : { contentType: 'text/html', body: 'x'.repeat(contract.size) })
  })
  const { dialog, field } = await openContracts(page, [contract, supplement])
  const missing = field.getByRole('button', { name: /下载 补充协议/ })
  await missing.click()
  await expect(field.getByText(/合同原件已不可用/)).toBeVisible()
  await expect(missing).toHaveCount(0)
  const button = field.getByRole('button', { name: /下载 采购合同/ })
  await button.click()
  await expect(field.getByText('合同下载失败，请重试。')).toBeVisible()
  denied = true
  await button.click()
  await expect(page.getByText(/当前账号没有销售订单查看权限/)).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('table', { name: '销售订单' })).toHaveCount(0)
  expect(downloads).toHaveLength(0)
})
