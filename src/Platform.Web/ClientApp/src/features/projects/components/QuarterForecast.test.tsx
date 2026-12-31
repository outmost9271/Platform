import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { formatMoney } from '@Shared/utils/currency'
import type { ForecastQuarter, ProjectForecast } from '../model/projectBoard'
import { QuarterForecast } from './QuarterForecast'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const metric = (amount: number, count: number) => ({ amount, count })
const current: ForecastQuarter = {
  start: '2026-10-01', performanceGoal: 15000000, grossProfitGoal: 1453000,
  completed: metric(12728000, 138), completedGrossMargin: 15.2, predicted: metric(16123000, 172), important: metric(668000, 5),
  grossProfit: metric(2297000, 172), profitBreakdown: { completed: 1700000, committed: 580000, lowRisk: 17000 },
  committed: metric(3295000, 33), lowRisk: metric(100000, 1),
  otherSprint: metric(347000, 6), highRisk: metric(2497000, 14), pipeline: metric(6239000, 54), gap: 16481000,
}
const data: ProjectForecast = {
  current,
  next: { ...current, start: '2027-01-01', performanceGoal: 0, completed: metric(0, 0), completedGrossMargin: 0, gap: -6239000 },
  weekNew: metric(2455000, 15), monthNew: metric(14405000, 60), createdAndWon: metric(983000, 3), nextSigning: metric(49629000, 225),
}

function markup(input: ProjectForecast) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LanguageProvider>
        <MantineProvider>
          <QuarterForecast data={input} />
        </MantineProvider>
      </LanguageProvider>
    </I18nextProvider>,
  ).replace(/<style[^>]*>.*?<\/style>/gs, '')
}

function render(input: ProjectForecast) {
  return markup(input).replace(/<[^>]+>|\s/g, '')
}

describe('项目看板季度预测', () => {
  it('当前完成显示订单毛利额和不含税毛利率，保留精确完成额，无订单时两项均为零', () => {
    expect(markup(data)).toContain(`毛利金额 ${formatMoney(1700000)} · 毛利率（不含税） 15.20% · 当前完成 ${formatMoney(12728000)}`)
    const empty = markup({ ...data, current: { ...current, completed: metric(0, 1), completedGrossMargin: 0,
      profitBreakdown: { ...current.profitBreakdown, completed: 0 } } })
    expect(empty).toContain(`毛利金额 ${formatMoney(0)} · 毛利率（不含税） 0.00% · 当前完成 ${formatMoney(0)}`)
  })

  it('两个可聚焦金额分别提供赢单、必签、低风险冲刺和精确合计', () => {
    const html = markup(data)
    for (const [won, committed, lowRisk, total] of [[12728000, 3295000, 100000, 16123000], [1700000, 580000, 17000, 2297000]]) {
      expect(html).toContain(`aria-description="当前完成（赢单） ${formatMoney(won)} · 必签 ${formatMoney(committed)} · 冲刺勾选（低风险） ${formatMoney(lowRisk)} · 合计 ${formatMoney(total)}"`)
    }
  })

  it('订单受限时不冒充零或只计入未完结项目', () => {
    const html = markup({ ...data, current: { ...current,
      completed: { amount: null, count: 138 }, predicted: { amount: null, count: 172 }, grossProfit: { amount: null, count: 172 },
      profitBreakdown: { ...current.profitBreakdown, completed: null }, completedGrossMargin: null, gap: null,
    } })
    expect(html).toContain('毛利金额 仅管理员可见 · 毛利率（不含税） 仅管理员可见 · 当前完成 需销售订单权限')
    expect(html).toContain('当前完成（赢单） 需销售订单权限')
    expect(html).toContain('当前完成（赢单） 仅管理员可见')
    expect(html).not.toContain('107.5%')
  })

  it('对照跨年季度，展示金额、达成率、预测项目数和有正负号的缺口', () => {
    const view = render(data)
    for (const value of [
      '2026Q4季度业绩预测目标1500.00万',
      '当前完成138个1272.80万84.9%',
      '预测完成172个1612.30万107.5%',
      '重点保障66.80万5个',
      '预测毛利完成目标145.30万229.70万158.1%172个',
      '季度商机保有量万元/个构成2026Q42027Q1',
      '必签329.50/33',
      '冲刺勾选（低风险）10.00/1',
      '冲刺未勾选34.70/6',
      '高风险249.70/14',
      '商机保有量623.90/54',
      '保有量缺口(10%)+1648.10-623.90',
      '本周商机新增245.50万·15个',
      '本月商机新增1440.50万·60个',
      '2026Q4即创即签98.30万·3个',
      '2027Q1预计签约4962.90万·225个',
    ]) {
      expect(view).toContain(value)
    }
  })

  it('无权或未填写目标不冒充零，显式零目标不计算达成率，保留亏损', () => {
    const view = render({
      ...data,
      current: { ...current, performanceGoal: 0, grossProfitGoal: null, grossProfit: metric(-12000, 172),
        profitBreakdown: { ...current.profitBreakdown, completed: -609000 } },
      next: { ...data.next, performanceGoal: null, gap: null },
    })
    expect(view).toContain('目标0.00万')
    expect(view).toContain('当前完成138个1272.80万—')
    expect(view).toContain('预测完成172个1612.30万—')
    expect(view).toContain('预测毛利完成目标—-1.20万—172个')
    expect(view).toContain('保有量缺口(10%)+1648.10—')
  })
})
