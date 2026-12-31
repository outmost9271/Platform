import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import type { ForecastQuarter, ProjectForecast } from '../model/projectBoard'
import { QuarterForecast } from './QuarterForecast'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const metric = (amount: number, count: number) => ({ amount, count })
const current: ForecastQuarter = {
  start: '2026-10-01', performanceGoal: 15000000, grossProfitGoal: 1453000,
  completed: metric(12728000, 138), predicted: metric(16123000, 172), important: metric(668000, 5),
  grossProfit: metric(2297000, 109), committed: metric(3295000, 33), lowRisk: metric(100000, 1),
  otherSprint: metric(347000, 6), highRisk: metric(2497000, 14), pipeline: metric(6239000, 54), gap: 16481000,
}
const data: ProjectForecast = {
  current,
  next: { ...current, start: '2027-01-01', performanceGoal: 0, completed: metric(0, 0), gap: -6239000 },
  weekNew: metric(2455000, 15), monthNew: metric(14405000, 60), createdAndWon: metric(983000, 3), nextSigning: metric(49629000, 225),
}

function render(input: ProjectForecast) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LanguageProvider>
        <MantineProvider>
          <QuarterForecast data={input} />
        </MantineProvider>
      </LanguageProvider>
    </I18nextProvider>,
  ).replace(/<style[^>]*>.*?<\/style>/gs, '').replace(/<[^>]+>|\s/g, '')
}

describe('项目看板季度预测', () => {
  it('对照跨年季度，展示金额、达成率、报价覆盖数和有正负号的缺口', () => {
    const view = render(data)
    for (const value of [
      '2026Q4季度业绩预测目标1500.00万',
      '当前完成138个1272.80万84.9%',
      '预测完成172个1612.30万107.5%',
      '重点保障66.80万5个',
      '预测毛利完成目标145.30万229.70万158.1%109/172个',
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
      current: { ...current, performanceGoal: 0, grossProfitGoal: null, grossProfit: metric(-12000, 6) },
      next: { ...data.next, performanceGoal: null, gap: null },
    })
    expect(view).toContain('目标0.00万')
    expect(view).toContain('当前完成138个1272.80万—')
    expect(view).toContain('预测完成172个1612.30万—')
    expect(view).toContain('预测毛利完成目标—-1.20万—6/172个')
    expect(view).toContain('保有量缺口(10%)+1648.10—')
  })
})
