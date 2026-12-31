import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { formatMoney } from '@Shared/utils/currency'
import type { ProjectStatus, ProjectSummary } from '../api/projectApi'
import type { ProjectLane, useProjectLanes } from '../hooks/useProjectLanes'
import type { ForecastQuarter, ProjectBoardData } from '../model/projectBoard'
import { emptyFilters, type ProjectFilters } from '../model/projectFilters'
import { projectContactsLabel } from '../model/projectLabels'
import { GroupedBoard } from './GroupedBoard'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })

const metric = (amount: number, count: number) => ({ amount, count })
const quarter: ForecastQuarter = {
  start: '2026-10-01', performanceGoal: 1000000, grossProfitGoal: 200000,
  completed: metric(400000, 2), completedGrossMargin: 30, predicted: metric(900000, 4), important: metric(500000, 1),
  grossProfit: metric(220000, 4), profitBreakdown: { completed: 120000, committed: 70000, lowRisk: 30000 },
  committed: metric(300000, 1), lowRisk: metric(200000, 1),
  otherSprint: metric(100000, 1), highRisk: metric(150000, 1), pipeline: metric(750000, 4), gap: 5250000,
}

const boardData: ProjectBoardData = {
  today: '2026-12-10',
  forecast: {
    current: quarter,
    next: { ...quarter, start: '2027-01-01', gap: -100000 },
    weekNew: metric(100000, 1), monthNew: metric(300000, 3), createdAndWon: metric(200000, 1), nextSigning: metric(500000, 2),
  },
  summary: {
    count: 4, opportunityAmount: 1150000.09, openAmount: 750000.09, contractAmount: 400000,
    highRisk: 1, overdue: 1, unfollowed: 2, pending: 1,
  },
  months: [{ key: '2026-12', metrics: { count: 3, opportunityAmount: 650000.09 } }],
  statuses: [
    { key: 'sprint', metrics: { count: 2, opportunityAmount: 700000, open: 1, openAmount: 300000 } },
    { key: 'highRisk', metrics: { count: 1, opportunityAmount: 150000.09, open: 1, openAmount: 150000.09 } },
    { key: 'committed', metrics: { count: 1, opportunityAmount: 300000, open: 1, openAmount: 300000 } },
  ],
  results: [
    { key: 'open', metrics: { count: 3, opportunityAmount: 750000.09 } },
    { key: 'won', metrics: { count: 1, opportunityAmount: 400000 } },
    { key: 'lost', metrics: { count: 0, opportunityAmount: 0 } },
    { key: 'invalid', metrics: { count: 0, opportunityAmount: 0 } },
  ],
}

function summaryItem(overrides: Partial<ProjectSummary> & { id: string; name: string; projectStatus: ProjectStatus }): ProjectSummary & { analysisCount: number } {
  return {
    code: `XM-${overrides.id}`, customerName: `客户-${overrides.id}`, stage: 2, stagePath: [1, 2, 3, 4, 5, 6],
    result: 'open', opportunityAmount: 200000, estimatedGrossProfit: 40000, contacts: [{ id: 'c1', name: '李工' }], contactsUnknown: false, channels: null, updatedAt: Date.parse('2026-12-09'),
    ownerId: 'u1', ownerName: '王晓', isImportant: false, isLowRisk: false, projectType: 'initialContact',
    expectedSigningDate: '2026-12-20', analysisCount: 0, ...overrides,
  }
}

function makeLane(status: ProjectStatus, items: (ProjectSummary & { analysisCount: number })[], enabled = true): ProjectLane {
  return {
    status, page: 1, move: () => {}, attach: () => undefined, enabled,
    data: enabled ? { items, total: items.length, page: 1, stageCounts: [] } : undefined,
    error: undefined, loading: false, refresh: () => {}, position: () => ({ page: 1, top: 0 }),
  }
}

function renderBoard({ expanded = null, disabledStatus, filters = emptyFilters, mixedRows = false, sprintLowRisk = null, sprintData }: {
  expanded?: ProjectStatus | null
  sprintLowRisk?: boolean | null
  sprintData?: ProjectLane['data'] | null
  disabledStatus?: ProjectStatus
  filters?: ProjectFilters
  mixedRows?: boolean
} = {}) {
  const lanes = [
    makeLane('sprint', [
      summaryItem({ id: '1', name: '冲刺核心单', projectStatus: 'sprint', contacts: [], contactsUnknown: true, isImportant: true, isLowRisk: true, expectedSigningDate: '2026-12-01', opportunityAmount: 300000 }),
    ], disabledStatus !== 'sprint'),
    makeLane('highRisk', [
      summaryItem({ id: '3', name: '高风险预警单', projectStatus: 'highRisk', contacts: [], contactsUnknown: true, projectType: 'other', expectedSigningDate: '2026-12-05', opportunityAmount: 150000.09 }),
    ], disabledStatus !== 'highRisk'),
    makeLane('committed', [
      summaryItem({ id: '4', name: '必签大单', projectStatus: 'committed', expectedSigningDate: '2026-12-28', opportunityAmount: 300000 }),
    ], disabledStatus !== 'committed'),
  ]
  if (sprintData !== undefined) {
    lanes[0].data = sprintData ?? undefined
    lanes[0].page = sprintData?.page ?? 1
    lanes[0].loading = sprintData === null
  }
  if (mixedRows) {
    const results = ['won', 'lost', 'invalid'] as const
    lanes.forEach((lane, index) => lane.data?.items.push(summaryItem({
      id: `closed-${index}`, name: '已完结项目样例', projectStatus: lane.status, result: results[index], stage: 7,
    })))
  }
  const groups: ReturnType<typeof useProjectLanes> = {
    lanes, expanded, setExpanded: () => {}, reset: () => {}, unavailable: undefined, loading: false, refresh: () => {},
    sprintRisk: { value: sprintLowRisk, onChange: () => {} },
    position: () => ({ expanded, sprintLowRisk, sprint: { page: lanes[0].page, top: 0 }, highRisk: { page: 1, top: 0 },
      committed: { page: 1, top: 0 } }),
  }
  return renderToStaticMarkup(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <LanguageProvider>
          <MantineProvider>
            <GroupedBoard data={boardData} groups={groups} filters={filters} apply={() => {}}
              steps={['项目总数', '需求识别', '价值认可', '推动立项', '引导采购', '制定投标策略', '项目完结', '已完结']}
              link={{}} />
          </MantineProvider>
        </LanguageProvider>
      </I18nextProvider>
    </MemoryRouter>,
  )
}

describe('项目看板布局与字段', () => {
  it('按冲刺、高风险、必签顺序展示三栏，保留汇总指标、低风险和逾期信息', () => {
    const html = renderBoard()
    const sprintIndex = html.indexOf('aria-label="冲刺项目"')
    const highRiskIndex = html.indexOf('aria-label="高风险项目"')
    const committedIndex = html.indexOf('aria-label="必签项目"')
    expect(sprintIndex).toBeGreaterThan(-1)
    expect(highRiskIndex).toBeGreaterThan(sprintIndex)
    expect(committedIndex).toBeGreaterThan(highRiskIndex)

    const text = html.replace(/<style[^>]*>.*?<\/style>/gs, '').replace(/<[^>]+>|\s/g, '')
    for (const expected of [
      '商机总额（万元）115.00', '进行中商机75.00', '合同金额40.00',
      '项目总数', '进行中375.00', '赢单140.00', '2026-1265.00·3个',
      '重点关注2026-12-10', '进行中高风险1个', '预签已逾期1个', '进行中未跟进2个', '报价审批中1个',
      '冲刺项目130.00万元', '冲刺核心单', '客户-1', '低风险', '2026-12-01',
      '高风险项目115.00万元', '高风险预警单', '必签项目130.00万元', '必签大单',
    ]) {
      expect(text).toContain(expected)
    }
    expect(text.match(/联系人：未知/g)).toHaveLength(2)
    expect(html.slice(sprintIndex)).not.toMatch(/赢单|输单|无效/)
    expect(text).toContain('价值认可·王晓')
    expect(html.match(/data-status="[^"]+"/g)).toEqual(['data-status="sprint"', 'data-status="highRisk"', 'data-status="committed"'])
    expect(html).toContain('title="预签已逾期"')
    for (const amount of [1150000.09, 750000.09, 650000.09, 150000.09]) expect(html).toContain(`title="${formatMoney(amount)}"`)
  })

  it('冲刺风险下拉只在冲刺栏出现，收起和展开均取筛后跨页数量及精确金额', () => {
    expect(renderBoard()).toContain('value="全部"')
    expect(renderBoard({ expanded: 'highRisk' })).not.toContain('冲刺项目风险筛选')
    const item = summaryItem({ id: '21', name: '最后一项', projectStatus: 'sprint', isLowRisk: true })
    const sprintData = { items: [item], total: 21, totalOpportunityAmount: 234567.89, page: 2, stageCounts: [] }
    for (const expanded of [null, 'sprint'] as const) {
      const html = renderBoard({ expanded, sprintLowRisk: true, sprintData })
      expect(html.match(/<input[^>]*aria-label="冲刺项目风险筛选"/g)).toHaveLength(1)
      expect(html).toContain('value="冲刺勾选（低风险）"')
      expect(html).toContain('>21<')
      expect(html).toContain('23.46 万元')
      expect(html).toContain(`title="${formatMoney(234567.89)}"`)
      expect(html).toContain('第 2 / 2 页 · 共 21 条')
    }
  })

  it('冲刺未勾选加载时不显示未筛选总额，确认无匹配后显示零', () => {
    const pending = renderBoard({ expanded: 'sprint', sprintLowRisk: false, sprintData: null })
    expect(pending).toContain('value="冲刺未勾选"')
    expect(pending).not.toContain('万元')
    expect(pending).not.toContain('暂无项目')
    const empty = renderBoard({ expanded: 'sprint', sprintLowRisk: false,
      sprintData: { items: [], total: 0, totalOpportunityAmount: 0, page: 1, stageCounts: [] } })
    expect(empty).toContain('>0<')
    expect(empty).toContain('>0.00 万元<')
    expect(empty).toContain('暂无项目')
  })

  it('即使明细混入已完结记录，三栏和展开视图均不展示', () => {
    for (const expanded of [null, 'sprint', 'highRisk', 'committed'] as const) {
      expect(renderBoard({ expanded, mixedRows: true })).not.toContain('已完结项目样例')
    }
  })

  it('仅筛选完结结果时保留上方汇总，引导去列表查看，不展示分栏项目', () => {
    const html = renderBoard({ filters: { ...emptyFilters, result: ['won', 'lost', 'invalid'] } })
    expect(html).toContain('aria-label="项目结果"')
    expect(html).toContain('请切换到项目列表查看已完结项目')
    expect(html).not.toContain('冲刺核心单')
  })

  it('展开单栏时隐藏汇总并显示项目类型列', () => {
    const html = renderBoard({ expanded: 'highRisk' })
    expect(html).not.toContain('aria-label="季度商机保有量"')
    expect(html).not.toContain('aria-label="项目结果"')
    expect(html).not.toContain('aria-label="冲刺项目"')
    expect(html).toContain('aria-label="高风险项目"')
    expect(html).toContain('项目类型')
    expect(html).toContain('>其他<')
    expect(html).toContain('>未知<')
    expect(html).toContain(`title="${formatMoney(150000.09)}"`)
    expect(html).toContain('收起高风险项目')
  })

  it('英文展示只翻译显式未知，不把空白或同名真人当作未知', () => {
    const en = (_zh: string, english: string) => english
    expect(projectContactsLabel({ contacts: [], contactsUnknown: true }, en)).toBe('Unknown')
    expect(projectContactsLabel({ contacts: [], contactsUnknown: false }, en)).toBe('—')
    expect(projectContactsLabel({ contacts: [{ id: 'c', name: '未知' }], contactsUnknown: false }, en)).toBe('未知')
  })

  it('被状态筛选排除的分栏展示排除说明，不提供展开按钮', () => {
    const html = renderBoard({ disabledStatus: 'committed' })
    expect(html).toContain('已按状态筛选排除')
    expect(html).not.toContain('展开必签项目')
  })
})
