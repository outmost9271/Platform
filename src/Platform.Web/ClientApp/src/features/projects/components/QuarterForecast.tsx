import { Progress, Table } from '@mantine/core'
import { mdiStar } from '@mdi/js'
import { Icon } from '@mdi/react'
import { planAttainment } from '@Features/marketing/public/attainment'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { formatMoney, wanNumber } from '@Shared/utils/currency'
import type { ForecastMetric, ForecastQuarter, ProjectForecast } from '../model/projectBoard'
import css from './QuarterForecast.module.css'

function quarterLabel(start: string) {
  const [year, month] = start.split('-').map(Number)
  return `${year} Q${Math.floor((month - 1) / 3) + 1}`
}

function attainment(amount: number, goal: number | null) {
  if (goal === null || goal <= 0) return null
  return (amount * 100) / goal
}

function clampPercent(rate: number | null) {
  if (rate === null) return 0
  return Math.max(0, Math.min(100, rate))
}

function formatGap(gap: number | null) {
  if (gap === null) return '—'
  const number = wanNumber(gap, 'fixed2')
  return gap > 0 ? `+${number}` : number
}

function gapState(gap: number | null): 'shortage' | 'surplus' | 'neutral' | 'none' {
  if (gap === null) return 'none'
  if (gap > 0) return 'shortage'
  if (gap < 0) return 'surplus'
  return 'neutral'
}

function rateTone(rate: number | null, amount: number): 'positive' | 'negative' | 'muted' | undefined {
  if (rate === null) return 'muted'
  if (amount < 0 || rate < 0) return 'negative'
  if (rate >= 100) return 'positive'
  return undefined
}

function MetricPairCell({ metric }: { metric: ForecastMetric }) {
  return (
    <span title={formatMoney(metric.amount)}>
      {wanNumber(metric.amount, 'fixed2')}
      <span className={css.pairCount}> / {metric.count}</span>
    </span>
  )
}

export function QuarterForecast({ data }: { data: ProjectForecast }) {
  const text = useBilingualText()
  const { current, next } = data
  const currentQ = quarterLabel(current.start)
  const nextQ = quarterLabel(next.start)
  const unitWan = text('万', '×10k')
  const countUnit = text('个', '')

  const completedRate = attainment(current.completed.amount, current.performanceGoal)
  const predictedRate = attainment(current.predicted.amount, current.performanceGoal)
  const profitRate = attainment(current.grossProfit.amount, current.grossProfitGoal)

  const completedBar = clampPercent(completedRate)
  const predictedBar = clampPercent(predictedRate)
  const incrementalBar = Math.max(0, predictedBar - completedBar)

  const formatGoal = (goal: number | null) =>
    goal === null ? '—' : `${wanNumber(goal, 'fixed2')} ${unitWan}`

  const pipelineRows: {
    key: keyof Pick<ForecastQuarter, 'committed' | 'lowRisk' | 'otherSprint' | 'highRisk'>
    label: string
    dot: string
    indent?: boolean
  }[] = [
    { key: 'committed', label: text('必签', 'Committed'), dot: 'light-dark(var(--mantine-color-teal-7), var(--mantine-color-teal-4))' },
    { key: 'lowRisk', label: text('冲刺勾选（低风险）', 'Stretch (low risk)'), dot: 'var(--app-measure)', indent: true },
    { key: 'otherSprint', label: text('冲刺未勾选', 'Stretch (other)'), dot: 'var(--app-measure-secondary)', indent: true },
    { key: 'highRisk', label: text('高风险', 'High risk'), dot: 'light-dark(var(--mantine-color-red-6), var(--mantine-color-red-5))' },
  ]

  const momentumItems: { key: string; label: string; metric: ForecastMetric }[] = [
    { key: 'weekNew', label: text('本周商机新增', 'Added this week'), metric: data.weekNew },
    { key: 'monthNew', label: text('本月商机新增', 'Added this month'), metric: data.monthNew },
    { key: 'createdAndWon', label: text('本季度即创即签', 'Created & won'), metric: data.createdAndWon },
    { key: 'nextSigning', label: text('下季度预计签约', 'Next quarter signing'), metric: data.nextSigning },
  ]

  return (
    <section className={css.slab} aria-label={text('季度预测与商机保有量', 'Quarterly forecast and pipeline')}>
      <div className={css.main}>
        <div className={css.cockpit}>
          <div className={css.sectionHead}>
            <div className={css.headGroup}>
              <span className={css.quarterTag}>{currentQ}</span>
              <h2 className={css.title}>{text('季度业绩预测', 'Quarterly forecast')}</h2>
            </div>
            <span
              className={css.goalNote}
              title={current.performanceGoal !== null ? formatMoney(current.performanceGoal) : undefined}
            >
              {text('目标', 'Target')} <strong>{formatGoal(current.performanceGoal)}</strong>
            </span>
          </div>

          <div className={css.primaryPair}>
            <div className={css.kpiWell}>
              <div className={css.kpiTop}>
                <span className={css.kpiLabel}>{text('当前完成', 'Closed won')}</span>
                <span>{current.completed.count} {countUnit}</span>
              </div>
              <div className={css.kpiNumbers}>
                <span className={css.kpiFigure} title={formatMoney(current.completed.amount)}>
                  {wanNumber(current.completed.amount, 'fixed2')}
                  <small>{unitWan}</small>
                </span>
                <span className={css.rate} data-tone={rateTone(completedRate, current.completed.amount)}>
                  {planAttainment(current.completed.amount, current.performanceGoal)}
                </span>
              </div>
              <Progress.Root size={5} aria-hidden="true">
                {completedBar > 0 && <Progress.Section value={completedBar} color="var(--app-measure)" />}
              </Progress.Root>
            </div>

            <div className={css.kpiWell}>
              <div className={css.kpiTop}>
                <span
                  className={css.kpiLabel}
                  title={text('当前完成 + 本季必签 + 本季低风险冲刺', 'Closed won + committed + low-risk stretch')}
                >
                  {text('预测完成', 'Projected close')}
                </span>
                <span>{current.predicted.count} {countUnit}</span>
              </div>
              <div className={css.kpiNumbers}>
                <span className={css.kpiFigure} title={formatMoney(current.predicted.amount)}>
                  {wanNumber(current.predicted.amount, 'fixed2')}
                  <small>{unitWan}</small>
                </span>
                <span className={css.rate} data-tone={rateTone(predictedRate, current.predicted.amount)}>
                  {planAttainment(current.predicted.amount, current.performanceGoal)}
                </span>
              </div>
              <Progress.Root size={5} aria-hidden="true">
                {completedBar > 0 && <Progress.Section value={completedBar} color="var(--app-measure)" />}
                {incrementalBar > 0 && <Progress.Section value={incrementalBar} color="var(--app-measure-secondary)" />}
              </Progress.Root>
            </div>
          </div>

          <div className={css.secondaryPair}>
            <div className={css.subWell}>
              <span
                className={css.subLabel}
                title={text('本季保有量中标为重要项目的商机', 'Important deals within this quarter pipeline')}
              >
                <Icon
                  path={mdiStar}
                  size={0.68}
                  aria-hidden="true"
                  color="light-dark(var(--mantine-color-yellow-9), var(--mantine-color-yellow-5))"
                />
                {text('重点保障', 'Priority coverage')}
              </span>
              <div className={css.subValueRow}>
                <span className={css.subAmount} title={formatMoney(current.important.amount)}>
                  {wanNumber(current.important.amount, 'fixed2')}
                  <small>{unitWan}</small>
                </span>
                <span className={css.subMeta}>{current.important.count} {countUnit}</span>
              </div>
            </div>

            <div className={css.subWell}>
              <div className={css.kpiTop}>
                <span className={css.kpiLabel}>{text('预测毛利完成', 'Projected gross profit')}</span>
                <span title={current.grossProfitGoal !== null ? formatMoney(current.grossProfitGoal) : undefined}>
                  {text('目标', 'Target')} {formatGoal(current.grossProfitGoal)}
                </span>
              </div>
              <div className={css.subValueRow}>
                <span
                  className={css.subAmount}
                  data-negative={current.grossProfit.amount < 0 || undefined}
                  title={formatMoney(current.grossProfit.amount)}
                >
                  {wanNumber(current.grossProfit.amount, 'fixed2')}
                  <small>{unitWan}</small>
                </span>
                <span className={css.subMeta}>
                  <span className={css.rate} data-tone={rateTone(profitRate, current.grossProfit.amount)}>
                    {planAttainment(current.grossProfit.amount, current.grossProfitGoal)}
                  </span>
                  <span title={text('含生效报价项目数 / 预测项目数', 'Approved quotes / projected projects')}>
                    {current.grossProfit.count} / {current.predicted.count} {countUnit}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className={css.matrix}>
          <div className={css.sectionHead}>
            <div className={css.headGroup}>
              <h3 className={css.title}>{text('季度商机保有量', 'Quarterly pipeline')}</h3>
              <span className={css.goalNote}>{currentQ} → {nextQ}</span>
            </div>
            <span className={css.goalNote}>{text('万元 / 个', '10k CNY / count')}</span>
          </div>

          <div className={css.matrixCard}>
            <BusinessTable
              variant="metrics"
              aria-label={text('季度商机保有量', 'Quarterly pipeline')}
              className={css.pipelineTable}
              horizontalSpacing="xs"
              verticalSpacing={5}
            >
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{text('构成', 'Segment')}</Table.Th>
                  <Table.Th scope="col" ta="right">{text('本季度保有', 'This quarter')}</Table.Th>
                  <Table.Th scope="col" ta="right">{text('下季度保有', 'Next quarter')}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {pipelineRows.map((row) => (
                  <Table.Tr key={row.key}>
                    <Table.Th scope="row">
                      <span className={css.categoryCell} data-indent={row.indent || undefined}>
                        <i style={{ backgroundColor: row.dot }} aria-hidden="true" />
                        {row.label}
                      </span>
                    </Table.Th>
                    <Table.Td ta="right"><MetricPairCell metric={current[row.key]} /></Table.Td>
                    <Table.Td ta="right"><MetricPairCell metric={next[row.key]} /></Table.Td>
                  </Table.Tr>
                ))}
                <Table.Tr className={css.totalRow}>
                  <Table.Th scope="row">{text('商机保有量', 'Total pipeline')}</Table.Th>
                  <Table.Td ta="right"><MetricPairCell metric={current.pipeline} /></Table.Td>
                  <Table.Td ta="right"><MetricPairCell metric={next.pipeline} /></Table.Td>
                </Table.Tr>
                <Table.Tr className={css.gapRow} title={text('（季度目标 − 当前完成）÷ 10% − 商机保有量，正数为缺口，负数为富余。',
                  '(Target − closed won) ÷ 10% − pipeline. Positive is a shortfall; negative is a surplus.')}>
                  <Table.Th scope="row">{text('保有量缺口 (10%)', 'Pipeline gap (10%)')}</Table.Th>
                  {[current, next].map((quarter) => (
                    <Table.Td key={quarter.start} ta="right">
                      <span
                        className={css.gapValue}
                        data-gap={gapState(quarter.gap)}
                        title={quarter.gap !== null ? formatMoney(quarter.gap) : undefined}
                      >
                        {formatGap(quarter.gap)}
                      </span>
                    </Table.Td>
                  ))}
                </Table.Tr>
              </Table.Tbody>
            </BusinessTable>
          </div>
        </div>
      </div>

      <div className={css.momentum} role="group" aria-label={text('商机新增与签约节奏', 'Pipeline intake and signing pace')}>
        {momentumItems.map(({ key, label, metric }) => (
          <div key={key} className={css.momentumItem}>
            <span className={css.momentumLabel}>{label}</span>
            <span className={css.momentumValue} title={formatMoney(metric.amount)}>
              {wanNumber(metric.amount, 'fixed2')} {unitWan}
              <span> · {metric.count} {countUnit}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
