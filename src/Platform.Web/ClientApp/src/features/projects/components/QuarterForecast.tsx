import { Progress, Table, Tooltip } from '@mantine/core'
import { mdiStar } from '@mdi/js'
import { Icon } from '@mdi/react'
import { planAttainment } from '@Features/marketing/public/attainment'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { formatMoney, wanNumber } from '@Shared/utils/currency'
import type { ForecastMetric, ForecastQuarter, ProjectForecast } from '../model/projectBoard'
import { quarterOf } from '../model/projectFilters'
import css from './QuarterForecast.module.css'

function quarterLabel(start: string) {
  return `${start.slice(0, 4)} ${quarterOf(start)}`
}

function attainment(amount: number | null, goal: number | null) {
  if (amount === null || goal === null || goal <= 0) return null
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

function AttainmentRate({ amount, goal }: { amount: number | null; goal: number | null }) {
  return (
    <span className={css.rate} data-tone={amount === null ? 'muted' : rateTone(attainment(amount, goal), amount)}>
      {amount === null ? '—' : planAttainment(amount, goal)}
    </span>
  )
}

function CompletedFigure({ quarter }: { quarter: ForecastQuarter }) {
  const text = useBilingualText()
  const amount = quarter.completed.amount
  const profit = quarter.profitBreakdown.completed
  const margin = quarter.completedGrossMargin
  const restricted = text('仅管理员可见', 'Admins only')
  return (
    <AmountFigure label={text('当前完成毛利明细', 'Closed won profit details')} total={amount} rows={[
      [text('毛利金额', 'Gross profit'), profit === null ? restricted : formatMoney(profit)],
      [text('毛利率（不含税）', 'Gross margin (excl. tax)'), margin == null ? restricted : `${margin.toFixed(2)}%`],
      [text('当前完成', 'Closed won'), amount === null ? text('需销售订单权限', 'Order access required') : formatMoney(amount)],
    ]} />
  )
}

function ForecastFigure({ quarter, profit = false }: { quarter: ForecastQuarter; profit?: boolean }) {
  const text = useBilingualText()
  const total = profit ? quarter.grossProfit.amount : quarter.predicted.amount
  const parts = profit ? quarter.profitBreakdown : {
    completed: quarter.completed.amount, committed: quarter.committed.amount, lowRisk: quarter.lowRisk.amount,
  }
  const unavailable = profit ? text('仅管理员可见', 'Admins only') : text('需销售订单权限', 'Order access required')
  const rows = [
    [text('当前完成（赢单）', 'Closed won'), parts.completed === null ? unavailable : formatMoney(parts.completed)],
    [text('必签', 'Committed'), formatMoney(parts.committed)],
    [text('冲刺勾选（低风险）', 'Stretch (low risk)'), formatMoney(parts.lowRisk)],
    [text('合计', 'Total'), total === null ? '—' : formatMoney(total)],
  ]
  const label = profit ? text('预测毛利完成组成', 'Projected gross profit breakdown') : text('预测完成组成', 'Projected close breakdown')
  return <AmountFigure label={label} total={total} rows={rows} className={profit ? css.subAmount : css.kpiFigure} />
}

function AmountFigure({ label, total, rows, className = css.kpiFigure }: {
  label: string
  total: number | null
  rows: string[][]
  className?: string
}) {
  const text = useBilingualText()
  const breakdown = (
    <span className={css.breakdown}>
      {rows.map(([label, value]) => <span key={label}>{label}<span>{value}</span></span>)}
    </span>
  )
  return (
    <Tooltip label={breakdown} withArrow events={{ hover: true, focus: true, touch: false }}>
      <span
        tabIndex={0}
        className={`${className} ${css.breakdownTarget}`}
        data-negative={total !== null && total < 0 || undefined}
        aria-label={label}
        aria-description={rows.map((row) => row.join(' ')).join(' · ')}
      >
        {total === null ? '—' : <>{wanNumber(total, 'fixed2')}<small>{text('万', '×10k')}</small></>}
      </span>
    </Tooltip>
  )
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

  const completedBar = clampPercent(attainment(current.completed.amount, current.performanceGoal))
  const predictedBar = clampPercent(attainment(current.predicted.amount, current.performanceGoal))
  const incrementalBar = Math.max(0, predictedBar - completedBar)

  const formatGoal = (goal: number | null) =>
    goal === null ? '—' : `${wanNumber(goal, 'fixed2')} ${unitWan}`

  const pipelineRows: {
    key: keyof Pick<ForecastQuarter, 'committed' | 'lowRisk' | 'otherSprint' | 'highRisk'>
    label: string
    dot: string
  }[] = [
    { key: 'committed', label: text('必签', 'Committed'), dot: 'light-dark(var(--mantine-color-teal-7), var(--mantine-color-teal-4))' },
    { key: 'lowRisk', label: text('冲刺勾选（低风险）', 'Stretch (low risk)'), dot: 'var(--app-measure)' },
    { key: 'otherSprint', label: text('冲刺未勾选', 'Stretch (other)'), dot: 'var(--app-measure-secondary)' },
    { key: 'highRisk', label: text('高风险', 'High risk'), dot: 'light-dark(var(--mantine-color-red-6), var(--mantine-color-red-5))' },
  ]

  const momentumItems: { key: string; label: string; metric: ForecastMetric }[] = [
    { key: 'weekNew', label: text('本周商机新增', 'Added this week'), metric: data.weekNew },
    { key: 'monthNew', label: text('本月商机新增', 'Added this month'), metric: data.monthNew },
    { key: 'createdAndWon', label: text(`${currentQ} 即创即签`, `${currentQ} created & won`), metric: data.createdAndWon },
    { key: 'nextSigning', label: text(`${nextQ} 预计签约`, `${nextQ} expected signing`), metric: data.nextSigning },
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
                <span className={css.kpiLabel} title={text('按实际完结日期汇总赢单关联的销售订单金额', 'Linked order amounts by closing date')}>
                  {text('当前完成', 'Closed won')}
                </span>
                <span>{current.completed.count} {countUnit}</span>
              </div>
              <div className={css.kpiNumbers}>
                <CompletedFigure quarter={current} />
                <AttainmentRate amount={current.completed.amount} goal={current.performanceGoal} />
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
                <ForecastFigure quarter={current} />
                <AttainmentRate amount={current.predicted.amount} goal={current.performanceGoal} />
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
                <ForecastFigure quarter={current} profit />
                <span className={css.subMeta}>
                  <AttainmentRate amount={current.grossProfit.amount} goal={current.grossProfitGoal} />
                  <span>{current.grossProfit.count} {countUnit}</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className={css.matrix}>
          <div className={css.sectionHead}>
            <div className={css.headGroup}>
              <h3 className={css.title}>{text('季度商机保有量', 'Quarterly pipeline')}</h3>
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
                  <Table.Th scope="col" ta="right">{currentQ}</Table.Th>
                  <Table.Th scope="col" ta="right">{nextQ}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {pipelineRows.map((row) => (
                  <Table.Tr key={row.key}>
                    <Table.Th scope="row">
                      <span className={css.categoryCell}>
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
