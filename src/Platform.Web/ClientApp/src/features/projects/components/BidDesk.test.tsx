import { MantineProvider } from '@mantine/core'
import { ModalsProvider } from '@mantine/modals'
import { createInstance } from 'i18next'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { ProjectDetail, ProjectMetadata, ProjectQuote } from '../api/projectApi'
import BidDesk from './BidDesk'
import ProjectJourney from './ProjectJourney'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const meta: ProjectMetadata = {
  stageLayout: 'horizontal', requestToken: 'token', userId: 'sales', isAdmin: false,
  canApprove: false, canReadChannels: false, stages: [], users: [{ id: 'sales', name: '销售甲' }, { id: 'reviewer', name: '审批乙' }],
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
  contacts: [{ id: 'ct1', name: '张经理' }], channels: null, ownerId: 'sales', ownerName: '销售甲', projectStatus: 'committed', isImportant: false, isLowRisk: false,
  projectType: 'initialContact', opportunityAmount: 50000, estimatedGrossProfit: 10, expectedSigningDate: '2026-12-31', stage: 4, stagePath: [1, 2, 3, 4, 5, 6],
  result: 'open', completedDate: null, createdAt: 1700000000000, updatedAt: 1700000000000, version: 1,
  allowedProjectTypes: ['initialContact', 'other'], stageReady: false, canComplete: false, progressBlockReason: null,
  content: { requirement: '', budget: '', stages: {}, quotes: [draft], followUps: [], events: [], completedBy: null },
}
function renderView(view: ReactNode) {
  return renderToStaticMarkup(<MemoryRouter><I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><ModalsProvider>
    {view}
  </ModalsProvider></MantineProvider></LanguageProvider></I18nextProvider></MemoryRouter>)
}
function render(quote = draft, actor = meta, detail = project) {
  return renderView(<BidDesk meta={actor} project={{ ...detail, content: { ...detail.content, quotes: [quote] } }} quoteId={quote.id}
    listPosition={null} rememberList={() => {}} backLink={null} refresh={null}
    onSelect={() => {}} onChange={() => {}} onHandled={() => {}} onLock={() => {}} />)
}
function journey(detail: ProjectDetail) {
  const stages = [
    { number: 1, name: '需求识别', fields: [], tasks: [] },
    { number: 4, name: '引导采购', fields: ['采购方式', '采购要求'], tasks: ['厂商/渠道竞合分析'] },
    { number: 6, name: '项目完结', fields: ['项目结果', '完结日期', '实际签约金额', '项目总结'], tasks: ['完成合同链签约'] },
  ]
  return renderView(<ProjectJourney meta={{ ...meta, stages }} project={{ ...detail, projectType: 'renewal', stagePath: [1, 4, 6] }}
    onChange={() => {}} onLock={() => {}} onQuote={() => {}} onCloseProject={() => {}} />)
}
function button(html: string, label: string) {
  const match = html.match(/<button\b.*?<\/button>/gs)?.find(tag => tag.includes(`>${label}<`))
  expect(match).toBeDefined()
  return match
}

describe('项目推进与报价提交', () => {
  it('项目资料缺项与报价、阶段缺项同时可见，不影响保存报价或回退', () => {
    const progressBlockReason = '请到「项目资料」补充联系人、预估毛利。'
    const detail = { ...project, progressBlockReason }
    const bid = render({ ...draft, lines: [] }, meta, detail)
    expect(bid).toContain('暂不能提交报价')
    expect(bid).toContain(progressBlockReason)
    expect(bid).toContain('请配置 1 至 100 条物料')
    expect(button(bid, '提交审批')).toContain(' disabled=')
    expect(button(bid, '保存报价')).not.toContain(' disabled=')
    const stage = journey({ ...detail, content: { ...detail.content, stages: { 4: { fields: { 采购方式: '招标' }, completedTasks: [] } } } })
    const visible = stage.replace(/<[^>]+>/g, '')
    expect(visible).toContain(`暂不能推进：${progressBlockReason}`)
    expect(visible).toContain('还需填写 1 项信息：采购要求')
    expect(visible).toContain('还需确认 1 个事项：厂商/渠道竞合分析')
    expect(visible).toContain('尚无生效报价')
    expect(button(stage, '回退项目阶段')).toContain('aria-disabled="false"')
  })

  it('完结处显示回退指引和赢单实际字段，不把前置阻断误报为已就绪', () => {
    const progressBlockReason = '请先回退到「引导采购」，完成报价审批。'
    const fields = { 项目结果: 'won', 项目总结: '如期签约' }
    const stage = journey({ ...project, stage: 6, canComplete: true, progressBlockReason,
      content: { ...project.content, stages: { 6: { fields, completedTasks: [] } } } })
    const visible = stage.replace(/<[^>]+>/g, '')
    expect(visible).toContain(`暂不能完结：${progressBlockReason}`)
    expect(visible).toContain('还需填写 2 项信息：实际签约日期、实际签约金额（元）')
    expect(visible).toContain('还需确认 1 个事项：完成合同链签约')
    expect(button(stage, '确认完结')).toContain(' disabled=')
  })
})

describe('独立报价单', () => {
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
    for (const html of [review, render(draft, { ...meta, userId: 'other' }), render(draft, meta, { ...project, stage: 7, result: 'won' })]) {
      expect(html).not.toMatch(/保存报价|删除报价|导入合同清单|aria-label="第 1 行采购单价"/)
      expect(html).toContain('0.45')
    }
  })
})
