import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PassThrough } from 'node:stream'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { contractProgress } from './progress.mjs'
import { createHash } from 'node:crypto'
import { sendContracts, splitContracts } from './contracts.mjs'
import { runInNewContext } from 'node:vm'
import { readSalesOrders } from './web.mjs'

const scope = { tenant: 'example', tenantId: '25', employeeId: '13', departmentId: '31' }
const sample = {
  _id: 'abcd01234567890123456789', tenant_id: '25', name: 'SO-1', owner_department: '云信安销售部', owner_department_id: '31',
  owner: ['42'], owner__r: { id: 42, tenantId: 25, dept: '31', name: '示例', phone: 'private' }, last_modified_time: 1760000000000,
  account_id: 'account', account_id__r: '客户甲', project_name__c: 'project', project_name__c__r: '示例项目',
  field_s6ne4__c: '100.1200', order_amount: '999', gross_margin__c: '18.23', order_cost__c: '0.00',
  department__c: ['21'], department__c__l: [{ deptName: '业绩组' }], virtual_order__c: 'no', service_deadline__c: 1893254400000,
  field_1czFo__c: [{ filename: 'example.pdf', size: 30, path: 'private', signedUrl: 'private' }],
}
const labels = {
  name: '销售订单编号', project_name__c: '项目名称', account_id: '客户名称', original_salesperson__c: '原厂销售',
  partner_name__c: '合作甲方名称', sales_type__c: '销售类型', company_name__c: '所属公司', field_s6ne4__c: '订单金额',
  order_cost__c: '采购成本', owner: '负责人', department__c: '业绩部门', commission__c: '市场活动费用',
  used_mktg_expense__c: '已使用市场活动费用', field_uhtC5__c: '剩余可申请市场活动费用', field_fcfuf__c: '毛利额',
  gross_margin__c: '不含税毛利率', resource: '来源', record_type: '业务类型', business_type__c: '商务类型',
  is_invoice_needed__c: '是否开票', invoice_type__c: '开票类型', invoice_email_address__c: '发票收件邮箱',
  field_1czFo__c: '合同上传', contract_type__c: '合同类型', virtual_order__c: '是否利润计算', target_profit_margin_hidde__c: '目标毛利额(隐藏)',
  remark: '备注', other_profit_recovery__c: '其他利润补回', quality_assurance_period_d__c: '质保期天数', industry_scenario__c: '行业场景',
  is_warranty_period_exist__c: '是否有质保', warranty_period__c: '质保期', service_deadline__c: '服务截止日期',
  field_Vlbo9__c: '金牌预付款余额', gold_medal_deduction_amoun__c: '金牌扣款金额',
}
function setup(beforeDetail = async () => {}) {
  const fields = Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, { label }]))
  fields.virtual_order__c.options = [{ value: 'no', label: '否' }]
  const page = { limit: 100, offset: 0, total: 1, dataList: [sample] }
  const detail = { objectDescribeExt: { api_name: 'SalesOrderObj', fields }, data: { ...sample } }
  const UserInfo = { EnterpriseAccount: 'example', EmployeeID: 13 }
  const load = runInNewContext(`(${readSalesOrders.toString()})`, {
    location: new URL('https://www.fxiaoke.com/XV/UI/Home#paasapp/list/=/appId_CRM/SalesOrderObj'),
    AbortSignal, setTimeout: callback => callback(),
    async fetch(url, init) {
      assert.equal(init.mode, 'same-origin')
      assert.equal(init.redirect, 'error')
      const request = JSON.parse(init.body)
      const list = url.endsWith('/List')
      assert.equal(url, '/FHH/EM1HNCRM/API/v1/object/SalesOrderObj/controller/' + (list ? 'List' : 'WebDetail'))
      if (list) assert.deepEqual(JSON.parse(request.search_query_info).filters, [{ field_name: 'owner_department', operator: 'IN', field_values: ['31'] }])
      else {
        assert.equal(request.objectDataId, sample._id)
        await beforeDetail()
      }
      return { ok: true, json: () => ({ Result: { StatusCode: 0, UserInfo }, Value: list ? page : detail }) }
    },
  })
  return { read: (batch, include) => load(scope, batch, include), page, detail, UserInfo }
}

test('每批最多四笔详情并发；拒绝时停止后续分组', async () => {
  let active = 0, peak = 0, calls = 0
  const { read } = setup(async () => {
    calls++
    peak = Math.max(peak, ++active)
    await Promise.resolve()
    active--
    if (calls > 4) throw new Error('stop')
  })
  const [key] = await read(null)
  await assert.rejects(read(Array(12).fill(key)), /stop/)
  assert.equal(peak, 4)
  assert.equal(calls, 8)
})

test('六路合同传输按完整清单恢复已校验文件，不复用其他身份进度', async () => {
  const dir = await mkdtemp(`${tmpdir()}/order-resume-`)
  const ids = Array.from({ length: 10 }, (_, i) => String(i).repeat(64))
  const tickets = new Map(ids.map(id => [id, { size: 30, link: 'https://img.fxiaoke.com/' }]))
  const body = Buffer.from('%PDF-'.padEnd(30))
  let active = 0, peak = 0, calls = 0
  const get = async () => {
    calls++
    peak = Math.max(peak, ++active)
    await new Promise(resolve => setImmediate(resolve))
    active--
    return new Response(body)
  }
  try {
    const first = await contractProgress(dir, scope, [], ids)
    await sendContracts(new PassThrough(), tickets, ids, get, first)
    assert.equal(peak, 6)
    assert.equal(calls, 10)
    const resume = await contractProgress(dir, scope, [], ids)
    await sendContracts(new PassThrough(), tickets, ids, get, resume)
    assert.equal(calls, 10)
    const other = await contractProgress(dir, { ...scope, employeeId: '99' }, [], ids)
    assert.equal(await other.load(ids[0], tickets.get(ids[0])), null)
    await other.clear()
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('网页订单只带出核准字段和合同清单，区分空值与零，按业务字段取值', async () => {
  const { read } = setup()
  const [row] = await read(await read(null))
  assert.equal(row.amount, '100.1200')
  assert.equal(row.customer, '客户甲')
  assert.equal(row.project, '示例项目')
  assert.equal(Object.keys(row.fields).length, 29)
  assert.equal(row.fields.purchaseCost, '0.00')
  assert.equal(row.fields.manufacturerSales, null)
  assert.equal(row.fields.grossMargin, '18.23%')
  assert.equal(row.fields.performanceDepartment, '业绩组')
  assert.equal(row.fields.profitCalculation, '否')
  assert.equal(row.fields.serviceDeadline, '2029-12-30')
  assert.equal(row.fields.contracts, 'example.pdf（30 B）')
  assert.doesNotMatch(JSON.stringify(row), /private|signedUrl|phone/)
})

test('原件只使用本批核准的文件地址，清单不含地址，字节与摘要一致', async () => {
  const { read, detail } = setup()
  const file = detail.data.field_1czFo__c[0]
  file.signedUrl = 'https://img.fxiaoke.com/FilesOne/Anonymity/Sign/download?Fid=demo&Sig=demo'
  const orders = await read(await read(null), true)
  const tickets = splitContracts(orders, scope.tenantId)
  const [{ id }] = orders[0].contractFiles
  assert.doesNotMatch(JSON.stringify(orders), /private|Sig|fxiaoke/)
  const socket = new PassThrough()
  const chunks = []
  socket.on('data', chunk => chunks.push(chunk))
  const body = Buffer.from('%PDF-'.padEnd(30))
  await sendContracts(socket, tickets, [id], (url, init) => {
    assert.equal(url.href, file.signedUrl)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    return new Response(body)
  })
  const frame = Buffer.concat(chunks)
  assert.equal(frame.subarray(0, 32).toString('hex'), id)
  assert.equal(frame.subarray(32, 64).toString('hex'), createHash('sha256').update(body).digest('hex'))
  assert.equal(frame.readUInt32BE(64), body.length)
  assert.deepEqual(frame.subarray(68), body)
  await assert.rejects(sendContracts(socket, tickets, ['wrong']), /manifest/)
  await assert.rejects(sendContracts(socket, tickets, [id], () => new Response('short')), /length/)
  await assert.rejects(sendContracts(socket, tickets, [id], () => new Response('<html>'.padEnd(30))), /length/)
  const second = await read(await read(null), true)
  second[0].resources[0].url = 'https://img.fxiaoke.com/FilesOne/Sign/AuthXC/?Fid=demo&Sig=fresh'
  assert.ok(splitContracts(second, scope.tenantId).has(id))
  for (const url of ['https://invalid.example/FilesOne/Anonymity/Sign/download?Fid=demo&Sig=demo',
    'https://img.fxiaoke.com/FilesOne/Sign/other/download?Fid=demo&Sig=demo', 'https://img.fxiaoke.com/FilesOne/Sign/AuthXC/download',
    'https://img.fxiaoke.com/FilesOne/Sign/AuthXC/?Sig=demo']) {
    const altered = await read(await read(null), true)
    altered[0].resources[0].url = url
    assert.throws(() => splitContracts(altered, scope.tenantId), /host/)
  }
  socket.destroy()
})

test('网页 JPEG 大小不一致时仅接受完整且两次相同的下载件', async () => {
  const id = 'c'.repeat(64)
  const tickets = new Map([[id, { link: 'https://img.fxiaoke.com/', size: 60, jpeg: true }]])
  const body = Buffer.from([255, 216, 255, 1, 2, 3, 255, 217])
  const response = bytes => new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'content-disposition': 'attachment; filename=test.jpg' } })
  const socket = new PassThrough()
  const frames = []
  socket.on('data', chunk => frames.push(chunk))
  let calls = 0
  await sendContracts(socket, tickets, [id], () => { calls++; return response(body) })
  assert.equal(calls, 2)
  assert.equal(Buffer.concat(frames).readUInt32BE(64), body.length)
  assert.deepEqual(Buffer.concat(frames).subarray(68), body)
  await assert.rejects(sendContracts(socket, tickets, [id], () => response(body.subarray(0, 7))), /jpeg/)
  await assert.rejects(sendContracts(socket, tickets, [id], () => {
    const changed = Buffer.from(body)
    changed[3] = calls++
    return response(changed)
  }), /inconsistent/)
  socket.destroy()
})

test('网页保留项目编号但没有名称时不冒充名称，空关联不报冲突', async () => {
  const { read, detail } = setup()
  const keys = await read(null)
  delete detail.data.project_name__c__r
  detail.data.project_name__c = '0123456789abcdef12345678'
  const [row] = await read(keys)
  assert.equal(row.project, null)
  assert.equal(row.unresolvedProjectId, detail.data.project_name__c)
  delete detail.data.project_name__c
  assert.equal((await read(keys))[0].unresolvedProjectId, null)
})

test('网页列表不完整、身份变化、越界、字段权限变化和扫描期间改动均停止', async () => {
  const { read, page, detail, UserInfo } = setup()
  const keys = await read(null)
  page.total = 1000
  await assert.rejects(read(null), /incomplete/)
  detail.data.owner_department = '其他部门'
  await assert.rejects(read(keys), /department/)
  detail.data.owner_department = sample.owner_department
  detail.data.last_modified_time++
  await assert.rejects(read(keys), /revision/)
  detail.data.last_modified_time--
  delete detail.objectDescribeExt.fields.order_cost__c
  await assert.rejects(read(keys), /schema/)
  UserInfo.EmployeeID++
  await assert.rejects(read(null), /identity/)
})
