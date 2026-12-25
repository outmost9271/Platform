import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { SWRConfig } from 'swr'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { PricingMode, ProjectDetail, ProjectMetadata, ProjectQuote } from '../api/projectApi'
import BidDesk from './BidDesk'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })

const baseMeta: ProjectMetadata = {
  stageLayout: 'horizontal',
  requestToken: 'token',
  userId: 'sales',
  isAdmin: false,
  canApprove: false,
  canReadChannels: false,
  stages: [],
  users: [
    { id: 'sales', name: '销售甲' },
    { id: 'reviewer', name: '审批乙' },
  ],
}

function makeLine(overrides: Partial<{
  groupKey: number
  category: 'gateway' | 'cloud' | 'service'
  product: string
  name: string
  quantity: number
  unit: string
  costPrice: number
  unitPrice: number
  amount: number
}> = {}) {
  return {
    groupKey: 1,
    category: 'gateway' as const,
    product: '下一代防火墙',
    name: '主机设备',
    specification: '标准配置',
    quantity: 2,
    unit: '台',
    costPrice: 80,
    unitPrice: 100,
    amount: 200,
    taxRate: '13%',
    remark: '',
    ...overrides,
  } as ProjectQuote['lines'][number]
}

function makeQuote(overrides: Partial<ProjectQuote> = {}): ProjectQuote {
  return {
    id: 'q1',
    code: 'BJ0001',
    projectName: '安全网关升级项目',
    customerName: '示例客户',
    status: 'draft',
    note: '含首年维保',
    lines: [makeLine()],
    partners: [],
    pricing: {
      mode: 'discount',
      gateway: 0,
      cloud: 0,
      service: 0,
      total: 0,
      rates: { gateway: 0.45, cloud: 1, service: 0.8 },
    },
    costTotal: 160,
    total: 200,
    submittedBy: null,
    submittedByName: '',
    submittedAt: null,
    withdrawnBy: null,
    withdrawnByName: '',
    withdrawnAt: null,
    approvalRouteId: null,
    approvalRouteName: null,
    steps: [],
    ...overrides,
  }
}

function makeProject(overrides: Partial<ProjectDetail> = {}, quotes: ProjectQuote[] = [makeQuote()]): ProjectDetail {
  return {
    id: 'p1',
    code: 'XM001',
    name: '安全网关升级项目',
    customerId: 'c1',
    customerName: '示例客户',
    contacts: [{ id: 'ct1', name: '张经理' }],
    channels: null,
    ownerId: 'sales',
    ownerName: '销售甲',
    projectStatus: 'committed',
    projectType: 'initialContact',
    opportunityAmount: 50000,
    expectedSigningDate: '2026-12-31',
    stage: 4,
    stagePath: [1, 2, 3, 4, 5, 6],
    result: 'open',
    completedDate: null,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    version: 1,
    allowedProjectTypes: ['initialContact'],
    stageReady: false,
    canComplete: false,
    content: {
      requirement: '',
      budget: '',
      stages: {},
      quotes,
      followUps: [],
      events: [],
      completedBy: null,
    },
    ...overrides,
  }
}

function renderDesk({
  meta = baseMeta,
  project = makeProject(),
  quoteId = 'q1',
}: {
  meta?: ProjectMetadata
  project?: ProjectDetail
  quoteId?: string | null
} = {}) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SWRConfig value={{ provider: () => new Map(), isPaused: () => true }}>
        <I18nextProvider i18n={i18n}>
          <LanguageProvider>
            <MantineProvider>
              <BidDesk
                meta={meta}
                project={project}
                quoteId={quoteId}
                listPosition={null}
                rememberList={() => {}}
                backLink={<a href="#list">返回报价单列表</a>}
                refresh={<button type="button">刷新项目</button>}
                onSelect={() => {}}
                onChange={() => {}}
                onHandled={() => {}}
                onLock={() => {}}
              />
            </MantineProvider>
          </LanguageProvider>
        </I18nextProvider>
      </SWRConfig>
    </MemoryRouter>,
  )
}

describe('单张报价单内页布局与交互', () => {
  it('有权编辑的编制中报价打开即编辑，无编辑切换按钮，且不显示原厂原价及反推说明', () => {
    const html = renderDesk()
    expect(html).not.toContain('编辑报价')
    expect(html).not.toContain('退出编辑')
    expect(html).not.toContain('修改价格')
    expect(html).not.toContain('原厂原价')
    expect(html).not.toContain('原价合计')
    expect(html).not.toContain('原厂单价 ÷')

    expect(html).toContain('保存报价')
    expect(html).toContain('提交审批')
    expect(html).toContain('复制报价')
    expect(html).toContain('删除报价')
    expect(html).toContain('导入合同清单')
    expect(html).toContain('新增产品')
    expect(html).toContain('aria-label="第 1 行采购单价"')
    expect(html).toContain('aria-label="第 1 行报价单价"')
    expect(html).toContain('aria-label="网关产品原厂折扣率"')
    expect(html).toContain('aria-label="大云产品原厂折扣率"')
    expect(html).toContain('aria-label="服务原厂折扣率"')
    expect(html).toContain('仅作记录')

    // 概览（采购成本/含税报价/毛利金额/毛利率）位于产品明细和计价汇总之前
    expect(html.indexOf('id="quote-overview"')).toBeLessThan(html.indexOf('id="quote-products"'))
    expect(html.indexOf('id="quote-products"')).toBeLessThan(html.indexOf('id="quote-pricing"'))
    expect(html).toContain('采购成本')
    expect(html).toContain('含税报价')
    expect(html).toContain('毛利金额')
    expect(html).toContain('毛利率')
    expect(html).toContain('20.00%')
  })

  it('非引导采购阶段可编辑并保存，但不展示提交审批按钮', () => {
    const html = renderDesk({ project: makeProject({ stage: 2 }) })
    expect(html).toContain('保存报价')
    expect(html).not.toContain('提交审批')
    expect(html).toContain('仅在引导采购阶段可提交审批')
  })

  it('切换分项总价和总价计价模式时展示对应输入，原厂折扣率三类始终独立保留', () => {
    const forMode = (mode: PricingMode, extra: Partial<ProjectQuote['pricing']> = {}) =>
      renderDesk({
        project: makeProject({}, [
          makeQuote({
            pricing: {
              mode,
              gateway: 200,
              cloud: 0,
              service: 0,
              total: 200,
              rates: { gateway: 0.45, cloud: 0.9, service: 0.8 },
              ...extra,
            },
          }),
        ]),
      })

    const categoryHtml = forMode('categoryTotal')
    expect(categoryHtml).toContain('aria-label="网关产品分项报价"')
    expect(categoryHtml).not.toContain('aria-label="第 1 行报价单价"')
    expect(categoryHtml).toContain('aria-label="网关产品原厂折扣率"')
    expect(categoryHtml).toContain('aria-label="大云产品原厂折扣率"')
    expect(categoryHtml).toContain('aria-label="服务原厂折扣率"')

    const totalHtml = forMode('total')
    expect(totalHtml).toContain('aria-label="项目总价"')
    expect(totalHtml).not.toContain('aria-label="第 1 行报价单价"')
    expect(totalHtml).toContain('aria-label="网关产品原厂折扣率"')
    expect(totalHtml).toContain('aria-label="大云产品原厂折扣率"')
    expect(totalHtml).toContain('aria-label="服务原厂折扣率"')
  })

  it('负毛利给出风险提示，无权用户和完结项目保持只读，指定审批人保留审批区', () => {
    const lossHtml = renderDesk({
      project: makeProject({}, [
        makeQuote({ lines: [makeLine({ costPrice: 120, unitPrice: 100, amount: 200 })], costTotal: 240, total: 200 }),
      ]),
    })
    expect(lossHtml).toContain('含税报价低于采购成本')

    const readOnlyHtml = renderDesk({ meta: { ...baseMeta, userId: 'other' } })
    expect(readOnlyHtml).not.toContain('保存报价')
    expect(readOnlyHtml).not.toContain('删除报价')
    expect(readOnlyHtml).not.toContain('复制报价')
    expect(readOnlyHtml).not.toContain('导入合同清单')
    expect(readOnlyHtml).not.toContain('aria-label="第 1 行采购单价"')
    expect(readOnlyHtml).toContain('0.45')

    const closedHtml = renderDesk({ project: makeProject({ stage: 7, result: 'won' }) })
    expect(closedHtml).not.toContain('保存报价')
    expect(closedHtml).not.toContain('删除报价')
    expect(closedHtml).not.toContain('复制报价')

    const pendingQuote = makeQuote({
      status: 'pending',
      submittedBy: 'sales',
      submittedByName: '销售甲',
      submittedAt: 1700000100000,
      approvalRouteId: 'r1',
      approvalRouteName: '标准审批',
      steps: [
        { label: '初审', userId: 'reviewer', userName: '审批乙', status: 'pending', opinion: '', decidedAt: null },
        { label: '终审', userId: 'boss', userName: '总监', status: 'waiting', opinion: '', decidedAt: null },
      ],
    })
    const reviewHtml = renderDesk({
      meta: { ...baseMeta, userId: 'reviewer', canApprove: true },
      project: makeProject({}, [pendingQuote]),
    })
    expect(reviewHtml).toContain('审批轨迹')
    expect(reviewHtml).toContain('待我审批')
    expect(reviewHtml).toContain('审批意见')
    expect(reviewHtml).toContain('驳回')
    expect(reviewHtml).toContain('通过')
    expect(reviewHtml).not.toContain('保存报价')
    expect(reviewHtml).not.toContain('删除报价')
  })
})
