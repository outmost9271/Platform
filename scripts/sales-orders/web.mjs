// This entire function runs in the logged-in CRM tab. Only the small projection below
// crosses the browser boundary. The connector alone receives short-lived, file-scoped links;
// no request headers, login credentials or raw CRM records are passed to the platform.
export async function readSalesOrders(scope, batch, includeContracts = false) {
  const fail = (reason) => { throw new Error(reason) }
  const path = '/FHH/EM1HNCRM/API/v1/object/SalesOrderObj/controller/'
  const check = (ok, reason) => { if (!ok) fail(reason) }
  const sleep = () => new Promise(resolve => setTimeout(resolve, 450))
  const post = async (operation, body) => {
    check(location.origin === 'https://www.fxiaoke.com' && location.pathname === '/XV/UI/Home'
      && location.hash === '#paasapp/list/=/appId_CRM/SalesOrderObj', 'page')
    const response = await fetch(path + operation, {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    })
    check(response.ok, 'request')
    const { Result, Value } = await response.json()
    check(Result?.StatusCode === 0 && Value, 'request')
    check(Result.UserInfo?.EnterpriseAccount === scope.tenant && String(Result.UserInfo.EmployeeID) === scope.employeeId, 'identity')
    return Value
  }
  function identity(row) {
    check(typeof row?._id === 'string' && /^[a-f0-9]{24}$/i.test(row._id) && row.tenant_id === scope.tenantId, 'identity')
    check(row.owner_department_id === scope.departmentId && ['云信安-销售部', '云信安销售部'].includes(row.owner_department)
      && Array.isArray(row.owner) && row.owner.length === 1 && (typeof row.owner[0] === 'string' || Number.isSafeInteger(row.owner[0]))
      && /^[1-9]\d*$/.test(row.owner[0]), 'department')
    check(Number.isSafeInteger(row.last_modified_time) && row.last_modified_time > 0 && row.last_modified_time <= 253402300799999, 'revision')
    return { id: row._id, ownerId: String(row.owner[0]), modified: row.last_modified_time }
  }
  function files(row) {
    const list = row.field_1czFo__c ?? []
    check(Array.isArray(list) && list.every(file => file && typeof file === 'object' && !Array.isArray(file)), 'attachment')
    return list
  }

  // Exact readable field names distinguish empty values from a changed schema or a hidden field.
  const required = {
    name: '销售订单编号', project_name__c: '项目名称', account_id: '客户名称', original_salesperson__c: '原厂销售',
    partner_name__c: '合作甲方名称', sales_type__c: '销售类型', company_name__c: '所属公司', field_s6ne4__c: '订单金额',
    order_cost__c: '采购成本', owner: '负责人', department__c: '业绩部门', commission__c: '市场活动费用',
    used_mktg_expense__c: '已使用市场活动费用', field_uhtC5__c: '剩余可申请市场活动费用', field_fcfuf__c: '毛利额',
    gross_margin__c: '不含税毛利率', resource: '来源', record_type: '业务类型', business_type__c: '商务类型',
    is_invoice_needed__c: '是否开票', invoice_type__c: '开票类型', invoice_email_address__c: '发票收件邮箱',
    field_1czFo__c: '合同上传', contract_type__c: '合同类型', virtual_order__c: '是否利润计算',
    target_profit_margin_hidde__c: '目标毛利额(隐藏)', remark: '备注', other_profit_recovery__c: '其他利润补回',
    quality_assurance_period_d__c: '质保期天数', industry_scenario__c: '行业场景',
    is_warranty_period_exist__c: '是否有质保', warranty_period__c: '质保期', service_deadline__c: '服务截止日期',
    field_Vlbo9__c: '金牌预付款余额', gold_medal_deduction_amoun__c: '金牌扣款金额',
  }
  if (batch === null) {
    check(globalThis.crypto?.subtle, 'request')
    const encoder = new TextEncoder()
    const fields = [...Object.keys(required).filter(field => field !== 'field_1czFo__c' && field !== 'owner'),
      'project_name__c__r', 'account_id__r', 'partner_name__c__r', 'industry_scenario__c__r',
      'order_time', 'currency_unit', 'currency', 'life_status', 'order_status', 'sales_order_status']
    async function indexEntry(row) {
      const key = identity(row)
      const person = row.owner__r
      check((person?.id == null || String(person.id) === key.ownerId)
        && (person?.dept == null || String(person.dept) === scope.departmentId)
        && (person?.tenantId == null || String(person.tenantId) === scope.tenantId), 'department')
      // Only ordered scalar projections enter the digest. Never hash an entire relation or a signed ticket.
      const contracts = files(row).map(file => [file.filename, file.path, file.size])
      const values = [scope.tenant, scope.employeeId, row.tenant_id, row.owner_department_id, row.owner_department,
        key.id, key.modified, key.ownerId, typeof person === 'string' ? person : person?.nickname || person?.name,
        fields.map(field => row[field]), row.department__c__l?.map(d => d.deptName), contracts]
      const input = JSON.stringify(values, (_, value) => {
        check(value == null || typeof value !== 'object' || Array.isArray(value), 'field')
        return value
      })
      const hash = await crypto.subtle.digest('SHA-256', encoder.encode(input))
      const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
      return { ...key, digest, contractCount: contracts.length }
    }
    const rows = []
    let total
    do {
      if (rows.length) await sleep()
      const page = await post('List', {
        object_describe_api_name: 'SalesOrderObj', include_describe: false, include_layout: false,
        search_template_type: 'default', ignore_scene_record_type: false, serializeEmpty: false,
        search_query_info: JSON.stringify({ limit: 100, offset: rows.length,
          filters: [{ field_name: 'owner_department', operator: 'IN', field_values: [scope.departmentId] }],
          orders: [{ fieldName: '_id', isAsc: true }],
        }),
      })
      total ??= page.total
      // The web list reports 1000 for 1000+. Never infer removals from a truncated or empty list.
      check(Number.isSafeInteger(total) && total > 0 && total < 1000 && page.total === total
        && page.offset === rows.length && page.limit === 100 && Array.isArray(page.dataList)
        && page.dataList.length === Math.min(100, total - rows.length), 'incomplete')
      for (const item of page.dataList) {
        const key = await indexEntry(item)
        check(!rows.length || rows.at(-1).id < key.id, 'revision')
        rows.push(key)
      }
    } while (rows.length < total)
    return rows
  }

  async function detail(key) {
    const { data: row, objectDescribeExt: description } = await post('WebDetail', {
      objectDataId: key.id, objectDescribeApiName: 'SalesOrderObj', fromRecycleBin: false,
      management: false, serializeEmpty: false, describeVersionMap: {}, layoutVersion: '',
    })
    const record = identity(row)
    const attachments = files(row)
    check(record.id === key.id && record.ownerId === key.ownerId && record.modified === key.modified
      && attachments.length === key.contractCount, 'revision')
    check(description?.api_name === 'SalesOrderObj' && description.fields, 'schema')
    const fields = description.fields
    for (const [field, label] of Object.entries(required)) {
      check(fields[field]?.label === label && ![false, 'false', 0, '0'].includes(fields[field].is_active), 'schema')
    }
    const person = row.owner__r
    check(person && String(person.id) === record.ownerId && String(person.dept) === scope.departmentId
      && String(person.tenantId) === scope.tenantId && (person.nickname || person.name), 'department')
    const text = (value) => {
      if (value == null || value === '') return null
      check(typeof value === 'string' || typeof value === 'boolean' || Number.isSafeInteger(value), 'field')
      return String(value).trim() || null
    }
    const select = field => {
      const value = text(row[field])
      if (!value) return null
      const label = fields[field]?.options?.find(item => String(item.value) === value)?.label
      check(typeof label === 'string' && !!label.trim(), 'option')
      return label
    }
    const reference = field => {
      const label = text(row[field + '__r'])
      check(!row[field] || !!label, 'reference')
      return label
    }
    const money = field => {
      const value = text(row[field])
      check(value === null || /^-?\d+(\.\d+)?$/.test(value), 'amount')
      return value
    }
    const day = field => {
      const value = text(row[field])
      if (!value) return null
      check(/^\d{11,13}$/.test(value), 'date')
      return new Date(Number(value) + 8 * 3600000).toISOString().slice(0, 10)
    }
    const resources = []
    const contracts = attachments.map(file => {
      check(typeof file.filename === 'string' && file.filename.trim() && !/[\r\n]/.test(file.filename)
        && Number.isSafeInteger(file.size) && file.size >= 0, 'attachment')
      if (includeContracts) {
        check(typeof file.path === 'string' && !!file.path && typeof file.signedUrl === 'string', 'attachment')
        resources.push({ name: file.filename, size: file.size, source: file.path, url: file.signedUrl })
      }
      return `${file.filename}（${file.size} B）`
    })
    const depts = row.department__c__l ?? []
    check(depts.length === (row.department__c?.length ?? 0) && depts.every(d => d.deptName), 'reference')
    const margin = money('gross_margin__c')
    // Historical orders can keep a project ID after its display name is no longer visible.
    const project = text(row.project_name__c__r)
    const unresolvedProjectId = project ? null : text(row.project_name__c)
    check(!unresolvedProjectId || /^[a-f0-9]{24}$/i.test(unresolvedProjectId), 'reference')
    const status = select('order_status') ?? select('sales_order_status')
    const currency = text(row.currency_unit) ? (fields.currency_unit?.options?.length ? select('currency_unit') : text(row.currency_unit))
      : fields.currency?.options?.length ? select('currency') : text(row.currency)
    return { ...record, ...(includeContracts ? { resources } : {}), tenantId: row.tenant_id, departmentId: row.owner_department_id,
      department: row.owner_department, ownerName: person.nickname || person.name,
      number: text(row.name), customer: reference('account_id'), project, unresolvedProjectId,
      amount: money('field_s6ne4__c'), remark: text(row.remark), date: day('order_time'),
      status: row.life_status === 'normal' && status ? status : select('life_status') ?? status,
      currency,
      fields: {
        manufacturerSales: text(row.original_salesperson__c), partnerName: reference('partner_name__c'),
        salesType: select('sales_type__c'), companyName: select('company_name__c'), purchaseCost: money('order_cost__c'),
        performanceDepartment: depts.map(d => d.deptName).join('、') || null, marketingExpense: money('commission__c'),
        usedMarketingExpense: money('used_mktg_expense__c'), remainingMarketingExpense: money('field_uhtC5__c'),
        grossProfit: money('field_fcfuf__c'), grossMargin: margin === null ? null : margin + '%',
        source: select('resource'), recordType: select('record_type'), businessType: select('business_type__c'),
        invoiceRequired: select('is_invoice_needed__c'), invoiceType: select('invoice_type__c'),
        invoiceEmail: text(row.invoice_email_address__c), contracts: contracts.join('\n') || null,
        contractType: select('contract_type__c'), profitCalculation: select('virtual_order__c'),
        targetGrossProfit: money('target_profit_margin_hidde__c'), otherProfitRecovery: money('other_profit_recovery__c'),
        warrantyDays: money('quality_assurance_period_d__c'), industryScenario: reference('industry_scenario__c'),
        hasWarranty: select('is_warranty_period_exist__c'), warrantyPeriod: select('warranty_period__c'),
        serviceDeadline: day('service_deadline__c'), goldAdvanceBalance: money('field_Vlbo9__c'),
        goldDeduction: money('gold_medal_deduction_amoun__c'),
      },
    }
  }
  // Keep the list order. On a failed group, never start another group or retry throttled requests.
  const result = []
  for (let i = 0; i < batch.length; i += 4) {
    await sleep()
    const group = await Promise.allSettled(batch.slice(i, i + 4).map(detail))
    for (const item of group) {
      if (item.status === 'rejected') throw item.reason
      result.push(item.value)
    }
  }
  return result
}
