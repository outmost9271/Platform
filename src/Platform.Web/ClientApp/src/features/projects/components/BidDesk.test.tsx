import { MantineProvider } from '@mantine/core'
import { ModalsProvider } from '@mantine/modals'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { SWRConfig, unstable_serialize } from 'swr'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { ProjectDetail, ProjectMetadata, ProjectQuote, ProjectSalesOrder } from '../api/projectApi'
import BidDesk from './BidDesk'
import ProjectJourney from './ProjectJourney'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const meta: ProjectMetadata = {
  stageLayout: 'horizontal', requestToken: 'token', userId: 'sales', isAdmin: false,
  canApprove: false, canReadChannels: false, users: [{ id: 'sales', name: '销售甲' }, { id: 'reviewer', name: '审批乙' }],
  stages: [
    { number: 1, name: '需求识别', fields: [], tasks: ['客户需求明确'] },
    { number: 2, name: '价值认可', fields: ['客户反馈'], tasks: ['获得关键人支持'] },
    { number: 3, name: '推动立项', fields: ['立项安排'], tasks: ['协助客户立项'] },
    { number: 4, name: '引导采购', fields: ['采购方式', '采购要求'], tasks: ['厂商/渠道竞合分析'] },
    { number: 5, name: '制定投标策略', fields: ['投标策略'], tasks: ['标书检查及投标预演'] },
    { number: 6, name: '项目完结', fields: ['项目结果'], tasks: [] },
  ],
}
const draft: ProjectQuote = {
  id: 'q1', code: 'BJ0001', projectName: '', customerName: '', status: 'draft', note: '含首年维保', partners: [], companyRoles: [], winningTier: 0, steps: [],
  lines: [{ groupKey: 1, category: 'gateway', product: '防火墙', name: '主机设备', specification: '标准配置', quantity: 2,
    unit: '台', costPrice: 80, unitPrice: 100, amount: 200, taxRate: '13%', remark: '' }],
  pricing: { mode: 'discount', gateway: 0, cloud: 0, service: 0, total: 0, rates: { gateway: 0.45, cloud: 1, service: 0.8 } },
  costTotal: 160, total: 200, submittedBy: null, submittedByName: '', submittedAt: null,
  withdrawnBy: null, withdrawnByName: '', withdrawnAt: null, approvalRouteId: null, approvalRouteName: null,
}
const project: ProjectDetail = {
  id: 'p1', code: 'XM001', name: '安全网关升级项目', customerId: 'c1', customerName: '示例客户',
  contacts: [{ id: 'ct1', name: '张经理' }], contactsUnknown: false, channels: null, ownerId: 'sales', ownerName: '销售甲', projectStatus: 'committed', isImportant: false, isLowRisk: false,
  projectType: 'initialContact', opportunityAmount: 50000, estimatedGrossProfit: 10, expectedSigningDate: '2026-12-31', stage: 4, stagePath: [1, 2, 3, 4, 5, 6],
  result: 'open', completedDate: null, createdAt: 1700000000000, updatedAt: 1700000000000, version: 1,
  allowedProjectTypes: ['initialContact', 'other'], stageReady: false, canComplete: false, salesOrders: [],
  content: { requirement: '', budget: '', stages: {}, quotes: [draft], followUps: [], events: [], completedBy: null },
}
function renderView(view: ReactNode) {
  return renderToStaticMarkup(<MemoryRouter><I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><ModalsProvider>
    {view}
  </ModalsProvider></MantineProvider></LanguageProvider></I18nextProvider></MemoryRouter>)
}
function render(quote = draft, actor = meta, detail = project, ...others: ProjectQuote[]) {
  return renderView(<BidDesk meta={actor} project={{ ...detail, content: { ...detail.content, quotes: [quote, ...others] } }} quoteId={quote.id}
    listPosition={null} rememberList={() => {}} backLink={null} refresh={null}
    onSelect={() => {}} onChange={() => {}} onHandled={() => {}} onLock={() => {}} />)
}
function journey(detail: ProjectDetail, options?: ProjectSalesOrder[]) {
  const view = <ProjectJourney meta={meta} project={detail}
    onChange={() => {}} onLock={() => {}} onQuote={() => {}} />
  if (!options) return renderView(view)
  const key = unstable_serialize([`/api/sales-projects/${detail.id}/sales-order-options`, meta.userId, detail.version])
  return renderView(<SWRConfig value={{ revalidateOnMount: false, fallback: { [key]: options } }}>{view}</SWRConfig>)
}
function button(html: string, label: string) {
  const match = html.match(/<button\b.*?<\/button>/gs)?.find(tag => tag.includes(`>${label}<`))
  expect(match).toBeDefined()
  return match
}

describe('项目推进与报价提交', () => {
  const unquoted: ProjectDetail = { ...project, content: { ...project.content, quotes: [] } }

  it('简化流程无报价也可编辑并保存需求识别', () => {
    const stage = journey({ ...unquoted, stage: 1, projectType: 'renewal', stagePath: [1, 4, 6] })
    expect(stage).toContain('可编辑')
    expect(stage).toContain('保存阶段')
    expect(stage).toContain('编制报价')
    expect(button(stage, '进入下一阶段')).toContain(' disabled=')
  })

  it.each([2, 3, 5])('阶段 %i 保存齐全后，无前序记录或报价也可推进', stage => {
    const { fields, tasks } = meta.stages[stage - 1]
    const saved = { fields: Object.fromEntries(fields.map(field => [field, '已确认'])), completedTasks: tasks }
    const html = journey({ ...unquoted, stage, stageReady: true, content: { ...unquoted.content, stages: { [stage]: saved } } })
    expect(html).toContain('已满足推进条件')
    expect(button(html, stage === 5 ? '进入项目完结' : '进入下一阶段')).not.toContain(' disabled=')
  })

  it('简化流程的第二步仍是引导采购，已保存采购信息和报价明细但未审批时不可推进', () => {
    const saved = { fields: { 采购方式: '招标', 采购要求: '按期交付' }, completedTasks: meta.stages[3].tasks }
    const stage = journey({ ...project, projectType: 'renewal', stagePath: [1, 4, 6],
      content: { ...project.content, stages: { 4: saved } } })
    expect(stage).toContain('尚无生效报价')
    expect(stage).not.toMatch(/还需填写|还需确认/)
    expect(button(stage, '进入项目完结')).toContain(' disabled=')
  })

  it('报价提示自身缺项，引导采购提示本阶段缺项和审批条件，不影响保存报价或回退', () => {
    const bid = render({ ...draft, lines: [] })
    expect(bid).toContain('暂不能保存或提交')
    expect(bid).toContain('请配置 1 至 100 条物料')
    expect(button(bid, '提交审批')).toContain(' disabled=')
    expect(button(bid, '保存报价')).not.toContain(' disabled=')
    const stage = journey({ ...unquoted, content: { ...unquoted.content, stages: { 4: { fields: { 采购方式: '招标' }, completedTasks: [] } } } })
    const visible = stage.replace(/<[^>]+>/g, '')
    expect(visible).toContain('暂不能推进：尚无生效报价')
    expect(visible).toContain('还需填写 1 项信息：采购要求')
    expect(visible).toContain('还需确认 1 个事项：厂商/渠道竞合分析')
    expect(button(stage, '进入下一阶段')).toContain(' disabled=')
    expect(button(stage, '回退项目阶段')).toContain('aria-disabled="false"')
  })

  const order: ProjectSalesOrder = { id: 'o+1', number: 'SO-101', name: '年度服务', projectName: '续费项目',
    amount: '9007199254740993.01000', currency: 'CNY', orderDate: '2026-12-01', status: '已审核' }

  it('赢单须核对已保存订单，不要求生效报价；无权限、缺单、订单失效和提前完结均不可确认赢单', () => {
    const stage = journey({ ...unquoted, stage: 6 })
    expect(stage).toContain('请选择项目结果')
    expect(stage).not.toMatch(/报价审批|生效报价|项目完结确认事项|实际签约|项目总结/)
    expect(button(stage, '确认完结')).toContain(' disabled=')
    const saved = { fields: { 项目结果: 'won' }, completedTasks: [], salesOrderIds: [order.id] }
    const ready = { ...unquoted, stage: 6, salesOrders: [order], stageReady: true, canComplete: true, content: { ...unquoted.content, stages: { 6: saved } } }
    expect(button(journey(ready, [order]), '确认完结')).not.toContain(' disabled=')
    expect(button(journey(ready), '确认完结')).toContain(' disabled=')
    const stale = journey(ready, [])
    expect(stale).toContain('请移除已失效的销售订单')
    expect(button(stale, '确认完结')).toContain(' disabled=')
    const missing = journey({ ...ready, salesOrders: [], content: { ...ready.content, stages: { 6: { ...saved, salesOrderIds: [] } } } }, [order])
    expect(missing).toContain('赢单需至少关联一张销售订单')
    expect(button(missing, '确认完结')).toContain(' disabled=')
    const denied = journey({ ...ready, salesOrders: null })
    expect(denied).toContain('赢单需要销售订单查看权限')
    expect(denied).not.toContain(order.number)
    expect(button(denied, '确认完结')).toContain(' disabled=')
    const early = journey({ ...ready, content: { ...ready.content, earlyClosingFrom: 1 } })
    expect(button(early, '确认完结')).toContain(' disabled=')
    expect(early).not.toContain('value="won"')
  })

  it('只读结果不依赖完结日期，缺失时不以预签时间或当前日期代替', () => {
    const closed = { ...unquoted, stage: 7, result: 'won' as const }
    const undated = journey(closed)
    expect(undated).toContain('赢单')
    expect(undated).toContain('未关联')
    expect(undated).not.toMatch(/完结日期|实际签约日期|Invalid Date|确认完结|\d{4}-\d{2}-\d{2}/)
    const dated = journey({ ...closed, completedDate: '2026-12-10' })
    expect(dated).toContain('完结日期')
    expect(dated).toContain('2026-12-10')
    const linked = journey({ ...closed, salesOrders: [order, { ...order, id: 'o2', number: 'SO-102', amount: null }] })
    expect(linked).toContain('/sales-orders?orderId=o%2B1')
    expect(linked).toContain('9007199254740993.01000 CNY')
    expect(linked).toContain('部分订单缺少金额或币种，未计算合计')
    expect(linked).not.toContain('未关联')
    const hidden = journey({ ...closed, salesOrders: null })
    expect(hidden).toContain('没有销售订单查看权限')
    expect(hidden).not.toMatch(/未关联|orderId=/)
  })
})

describe('独立报价单', () => {
  const simple: ProjectQuote = { ...draft, kind: 'simple', lines: [], note: '', total: 120.5, costTotal: 0 }
  const pending: ProjectQuote = {
    ...simple, status: 'pending', submittedBy: meta.userId, submittedByName: project.ownerName, submittedAt: 1700000100000,
    customerName: project.customerName, projectName: project.name, allowSelfApproval: true,
    steps: [{ label: '核准', userId: meta.userId, userName: project.ownerName, status: 'pending', opinion: '', decidedAt: null }],
  }

  it('简易单仅提供四项整单编辑和通用操作，零成本可保存、提交和只读审批', () => {
    const editor = render(simple)
    for (const label of ['出货价格', '拿货成本', '毛利金额', '毛利率']) expect(editor).toContain(`aria-label="${label}"`)
    for (const action of ['保存报价', '复制报价', '删除报价', '提交审批']) expect(editor).toContain(action)
    const review = render(pending, { ...meta, canApprove: true })
    expect(review).toContain('100.00%')
    expect(review).toContain('审批意见')
    expect(review).not.toMatch(/保存报价|删除报价|aria-label="拿货成本"/)
    expect(render({ ...pending, allowSelfApproval: false }, { ...meta, canApprove: true })).not.toContain('审批意见')
    for (const html of [editor, review]) {
      expect(html).toContain('简易报价单')
      expect(html).not.toMatch(/导入合同清单|快速定位|产品明细|原厂折扣率|产品配置说明|合同链|导出报价单|暂不能保存/)
    }
  })

  it('未记录提交人的简易单正常显示审批轨迹，报价详情和其他草稿提示相同的撤回条件', () => {
    const approved: ProjectQuote = {
      ...pending, id: 'q2', code: 'BJ0002', status: 'approved', submittedBy: null, submittedByName: '占位账号', allowSelfApproval: false,
      steps: [{ ...pending.steps[0], status: 'approved', opinion: '同意出货', decidedAt: 1700000200000 }],
    }
    const html = render(approved)
    expect(html).toContain('审批轨迹')
    expect(html).toContain('同意出货')
    expect(html).toContain('复制报价')
    expect(html).toContain('撤回报价')
    expect(html).not.toMatch(/占位账号|待我审批|审批意见|提交审批/)
    const blocked = render(simple, meta, project, approved)
    expect(blocked).toContain('BJ0002 已通过')
    expect(blocked).not.toContain('>提交审批<')
    for (const view of [html, blocked]) {
      expect(view).toContain('实际批准人')
      expect(view).toContain('项目负责人或管理员')
      expect(view).not.toContain('原提交人')
    }
    const later = render(approved, meta, { ...project, stage: 5 })
    expect(later).toContain('回退项目阶段')
    expect(later).not.toContain('撤回报价')
    const withdrawn = render({
      ...approved, status: 'withdrawn', withdrawnBy: meta.userId, withdrawnByName: project.ownerName, withdrawnAt: 1700000300000,
    })
    expect(withdrawn).toContain('同意出货')
    expect(withdrawn).toContain('撤回人')
    expect(withdrawn).not.toContain('撤回报价')
  })

  it('编制中直接编辑，概览置于明细和计价区之前，保留保存、复制、删除与审批操作', () => {
    const html = render()
    expect(html).not.toMatch(/编辑报价|退出编辑|修改价格|原厂原价|原价合计/)
    for (const action of ['保存报价', '提交审批', '复制报价', '导出报价单', '删除报价', '导入合同清单', '新增产品']) expect(html).toContain(action)
    expect(html).toContain('aria-label="第 1 行采购单价"')
    expect(html).toContain('aria-label="第 1 行销售单价"')
    expect(html).toContain('20.00%')
    expect(html.match(/id="quote-(overview|products|pricing)"/g)).toEqual(['id="quote-overview"', 'id="quote-products"', 'id="quote-pricing"'])
    const early = render(draft, meta, { ...project, stage: 2 })
    expect(early).toContain('保存报价')
    expect(early).not.toContain('>提交审批<')
    expect(early).toContain('仅在引导采购阶段可提交审批')
  })

  it('三种计价方式都可记录三类折扣率，总价方式的销售单价只读', () => {
    const category = render({ ...draft, pricing: { ...draft.pricing, mode: 'categoryTotal', gateway: 200 } })
    const total = render({ ...draft, pricing: { ...draft.pricing, mode: 'total', total: 200 } })
    expect(category).toContain('aria-label="网关产品分类报价"')
    expect(total).toContain('aria-label="整单含税总价"')
    for (const html of [category, total]) expect(html).not.toContain('aria-label="第 1 行销售单价"')
    for (const html of [render(), category, total]) {
      for (const label of ['网关产品', '大云产品', '服务']) expect(html).toContain(`aria-label="${label}原厂折扣率"`)
    }
  })

  it('合同链从我司出货开始，逐行增加渠道，末行签约，所有层级独立选分工和单选中标方', () => {
    const actor = { ...meta, canReadChannels: true }
    const visible = { ...project, channels: [] }
    const single = render(draft, actor, visible)
    expect(single).toContain('新增渠道')
    expect(single).not.toMatch(/下游渠道层数|渠道贡献|签约方|采购金额|与客户签约/)
    const multi = { ...draft, partners: ['甲', '乙', '丙'].map((name, i) => ({ channelId: String(i), name, amount: 300, roles: ['商务推进', '售后维保'] })), winningTier: 2 }
    const html = render(multi, actor, visible)
    expect(html).toContain('搜索并选择渠道')
    expect(html).toContain('aria-label="二级渠道 · 渠道"')
    expect(html).toContain('签约层级')
    for (const tier of ['我司出货', '二级渠道', '三级渠道', '与客户签约']) {
      for (const field of ['中标方', '角色分工', '成交金额', '毛利金额', '毛利率']) expect(html).toContain(`aria-label="${tier} · ${field}"`)
    }
    const masked = render(multi)
    expect(masked).toContain('无查看权限')
    expect(masked).not.toMatch(/新增渠道|删除第 1 家渠道|搜索并选择渠道|>丙</)
    const readonly = render(multi, { ...actor, userId: 'other' }, visible)
    expect(readonly).toContain('>丙<')
    expect(readonly).toContain('导出报价单')
    expect(readonly).not.toMatch(/新增渠道|删除第 1 家渠道|aria-label="三级渠道 · 毛利率"/)
    expect(readonly).toContain('商务推进、售后维保')
    expect(readonly.match(/>中标</g)).toHaveLength(1)
  })

  it('负毛利告警；越权、已完结和审批中的单据不能改价，审批人可填写意见', () => {
    expect(render({ ...draft, lines: [{ ...draft.lines[0], costPrice: 120 }], costTotal: 240 })).toContain('含税报价低于采购成本')
    const review = render({ ...draft, status: 'pending', customerName: project.customerName, projectName: project.name,
      submittedBy: 'sales', submittedByName: '销售甲', submittedAt: 1700000100000, approvalRouteId: 'r1', approvalRouteName: '标准审批',
      steps: [{ label: '初审', userId: 'reviewer', userName: '审批乙', status: 'pending', opinion: '', decidedAt: null },
        { label: '终审', userId: 'boss', userName: '总监', status: 'waiting', opinion: '', decidedAt: null }],
    }, { ...meta, userId: 'reviewer', canApprove: true })
    expect(review).toContain('待我审批')
    expect(review).toContain('审批意见')
    for (const html of [review, render(draft, { ...meta, userId: 'other' }), render(draft, meta, { ...project, stage: 7, result: 'won', completedDate: '2026-12-10' })]) {
      expect(html).not.toMatch(/保存报价|删除报价|导入合同清单|aria-label="第 1 行采购单价"/)
      expect(html).toContain('0.45')
    }
  })
})
