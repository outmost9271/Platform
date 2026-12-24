import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { buildPlanTree, periodKey } from '../model/planTree'
import { periodFor, type PlanEntry, type PlanKind } from '../model/plans'
import { PlanCalendar } from './PlanCalendar'
import { PlanScope } from './PlanLedger'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const today = '2027-01-02'
function entry(kind: PlanKind, date = '2026-12-01'): PlanEntry {
  return { ...periodFor(kind, date), id: `${kind}:${date}`, version: 1, opportunityCount: 0,
    opportunityAmount: kind === 'week' ? 0 : 500, completedAmount: 125, performanceGoal: 100, completedPerformance: 150,
    grossProfitGoal: 10_000, completedGrossProfit: -1_234.56 }
}
const year = entry('year')
const quarter = entry('quarter')
const month = entry('month')
function render(selected: PlanEntry, weeks: PlanEntry[] = []) {
  const tree = buildPlanTree([year, quarter, month, ...weeks])!
  const scope = tree.nodes.get(periodKey(selected))!
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><MemoryRouter>
    <PlanScope scope={scope} today={today} link={() => ({ state: { listKey: 'source' }, onClick: () => {} })} />
  </MemoryRouter></MantineProvider></LanguageProvider></I18nextProvider>)
}

describe('单列计划目录', () => {
  it('只展开所选月份的季度，缺月不占位，未建月份的季度仍可选择', () => {
    const spring = entry('quarter', '2026-04-01')
    const may = entry('month', '2026-05-01')
    const tree = buildPlanTree([year, spring, may, entry('quarter', '2026-07-01'), quarter, month])!
    const scope = tree.nodes.get(periodKey(may))!
    const html = renderToStaticMarkup(<I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider>
      <PlanCalendar roots={tree.roots} scope={scope} today="2026-12-12" select={() => {}} />
    </MantineProvider></LanguageProvider></I18nextProvider>)
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(html).toContain('aria-label="2026 年 5 月"')
    expect(html).not.toMatch(/aria-label="2026 年 (4|6|12) 月"/)
    expect(html).toContain('第三季度')
    expect(html).toContain('本季度')
  })
})

describe('所选计划与直属下级', () => {
  it('毛利用元和千分位，区分缺值与零，支持省略单位和英文', async () => {
    function Examples() {
      const { grossProfitMoney } = usePlanLabels()
      return [grossProfitMoney(null), grossProfitMoney(0), grossProfitMoney(12_345), grossProfitMoney(-1_234.5),
        grossProfitMoney(1_234.56, false)].join(' / ')
    }
    const english = createInstance()
    await english.init({ lng: 'en-US', resources: { 'en-US': { translation: {} } } })
    const examples = (language: typeof i18n) => renderToStaticMarkup(
      <I18nextProvider i18n={language}><LanguageProvider><Examples /></LanguageProvider></I18nextProvider>)
    expect(examples(i18n)).toBe('— / 0 元 / 12,345 元 / -1,234.5 元 / 1,234.56')
    expect(examples(english)).toBe('— / 0 CNY / 12,345 CNY / -1,234.5 CNY / 1,234.56')
  })

  it('摘要与列表按业绩、毛利、商机金额排列，保留亏损和负达成率，进度条最低为零', () => {
    const [summary, table] = render(year).split('<table')
    expect(summary).toMatch(/已完成业绩.*实际毛利.*实际商机金额/s)
    const bar = summary.match(/<[^>]*role="progressbar"[^>]*>/g)?.find((tag) => tag.includes('毛利达成率'))
    expect(bar).toContain('aria-valuenow="0"')
    expect(bar).toContain('aria-valuetext="-12.35%"')
    expect(table).toMatch(/data-label="业绩".*data-label="毛利".*data-label="商机金额"/s)
    for (const section of [summary, table]) {
      expect(section).toContain('-1,234.56 元')
      expect(section).toContain('10,000 元')
      expect(section).toContain('var(--mantine-color-error)')
      expect(section).toContain('-12.35%')
    }
  })

  it('所选计划与直属下级分开进入制定和完成，不再分级新建', () => {
    const html = render(year, [entry('week', today)])
    expect(html).toContain('kind=year&amp;date=2026-01-01"')
    expect(html).toContain('kind=year&amp;date=2026-01-01&amp;review=1')
    expect(html.match(/计划制定/g)).toHaveLength(2)
    expect(html.match(/计划完成/g)).toHaveLength(2)
    expect(html).not.toContain('新建')
    expect(html).toContain('150%')
    expect(html).toContain('季度计划列表')
    expect(html).toContain('2026 年 0.05 万元 × 100%')
    expect(html).not.toMatch(/月计划列表|周计划列表|kind=week|kind=month/)
  })

  it('跨年空计划只可制定；已复盘的历史计划仍可制定和复盘，已填零目标仍显示实绩', () => {
    const pending = { ...entry('week', today), version: 0, performanceGoal: 0, completedAmount: null, completedPerformance: null,
      grossProfitGoal: 0, completedGrossProfit: null }
    const reviewed = { ...entry('week', '2026-12-14'), reviewedAt: 1, performanceGoal: 0, completedGrossProfit: 0 }
    const html = render(month, [pending, reviewed])
    expect(html).not.toContain('新建')
    expect(html).toContain('实际商机金额')
    const [past, current] = html.split('<tbody')[1].split('</tr>')
    expect(past).toContain('kind=week&amp;date=2026-12-14"')
    expect(past).toContain('kind=week&amp;date=2026-12-14&amp;review=1')
    expect(past).toContain('已复盘')
    expect(past).toContain('0.015 万元')
    expect(past).toContain('/ 0 万元')
    expect(past.replace(/<[^>]+>/g, '')).toContain('0 元 / 10,000 元')
    expect(past).toContain('title="毛利达成率">0%</p>')
    expect(past).toContain('占月目标 25%')
    expect(past).toContain('title="商机金额达成率">—</p>')
    expect(current).toContain('2026-12-28 – 2027-01-03')
    expect(current).toContain('待制定')
    expect(current).toContain('kind=week&amp;date=2026-12-28"')
    expect(current).not.toMatch(/元|review=1|占月目标|达成率/)
  })
})
