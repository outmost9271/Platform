import { Badge, Group, Progress, Table, Text } from '@mantine/core'
import { mdiBriefcaseOutline, mdiChartLine, mdiPlusCircleOutline } from '@mdi/js'
import { planAttainment } from '@Features/marketing/public/attainment'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { MetricLabel } from '@Shared/ui/MetricDisplay'
import { formatMoney, wanNumber } from '@Shared/utils/currency'
import type { ForecastMetric, ForecastQuarter, ProjectForecast } from '../model/projectBoard'
import css from './QuarterForecast.module.css'

function quarterName({ start }: ForecastQuarter) {
  return `${start.slice(0, 4)} Q${Math.ceil(Number(start.slice(5, 7)) / 3)}`
}

function Money({ value, signed = false }: { value: number | null; signed?: boolean }) {
  const text = useBilingualText()
  if (value === null) return <span title={text('没有可用的季度目标', 'No quarterly target available')}>—</span>
  return <span title={formatMoney(value)}>{signed && value > 0 && '+'}{wanNumber(value, 'fixed2')}</span>
}

function SalesProgress({ quarter }: { quarter: ForecastQuarter }) {
  const text = useBilingualText()
  const { completed, predicted, important, grossProfit, performanceGoal, grossProfitGoal } = quarter
  const label = text('销售进展及预测', 'Sales progress & forecast')
  const target = (goal: number | null) => <span>{text('目标', 'Target')} <Money value={goal} />{goal !== null && text(' 万', ' ×10k')}</span>
  const rows = [
    { key: 'completed', label: text('当前完成', 'Closed won'), metric: completed, goal: performanceGoal, primary: true,
      hint: text('本季度赢单的生效报价总额', 'Effective quotes for deals won this quarter') },
    { key: 'predicted', label: text('预测完成', 'Forecast'), metric: predicted, goal: performanceGoal, primary: true,
      hint: text('当前完成 + 本季度必签 + 本季度低风险冲刺', 'Closed won + committed + low-risk stretch this quarter') },
    { key: 'important', label: text('重点保障', 'Priority'), metric: important, primary: false,
      hint: text('预签在本季度、标记为重要的进行中项目', 'Important open projects expected to sign this quarter') },
    { key: 'grossProfit', label: text('预测毛利完成', 'Forecast gross profit'), metric: grossProfit, goal: grossProfitGoal,
      coverage: predicted.count, primary: false,
      hint: text('预测完成中有生效报价的项目：含税报价减采购成本。数量为有生效报价的项目数 / 预测项目数。',
        'Effective quotes less costs. Counts show quoted projects / all forecast projects.') },
  ]
  return <section aria-label={label}>
    <Group gap="xs" justify="space-between" wrap="nowrap" className={css.sectionHeader}>
      <MetricLabel icon={mdiChartLine}>{label}</MetricLabel>
      <Text size="xs" c="dimmed" className={css.quarterMeta}>{quarterName(quarter)} · {target(performanceGoal)}</Text>
    </Group>
    <dl className={css.progress}>
      {rows.map(({ key, label, metric, goal, hint, coverage, primary }) => {
        const rate = goal !== undefined ? planAttainment(metric.amount, goal) : null
        const ratio = goal != null && goal > 0 ? metric.amount / goal : null
        const tone = ratio === null ? undefined : ratio < 0 ? 'negative' : ratio >= 1 ? 'achieved' : 'active'
        return <div key={key} title={hint} data-primary={primary || undefined}>
          <dt>{label}{coverage !== undefined && target(grossProfitGoal)}</dt>
          <dd>
            <span className={css.amountGroup}>
              <strong data-negative={metric.amount < 0 || undefined}><Money value={metric.amount} /></strong>
              <span className={css.unit}>{text('万', '×10k')}</span>
            </span>
            <span className={css.rate} data-tone={tone}>{rate}</span>
            <span className={css.deals}>{metric.count}{coverage !== undefined && ` / ${coverage}`}{text(' 个', ' deals')}</span>
          </dd>
          {ratio !== null && <dd className={css.meter} aria-hidden="true">
            <Progress size={3} w="100%" bg="var(--app-hairline)" value={Math.max(0, Math.min(100, ratio * 100))}
              color={tone === 'achieved' ? 'var(--dot-committed)' : 'var(--app-measure)'} />
          </dd>}
        </div>
      })}
    </dl>
  </section>
}

function Pipeline({ current, next }: Pick<ProjectForecast, 'current' | 'next'>) {
  const text = useBilingualText()
  const label = text('项目管理', 'Project pipeline')
  const rows = [
    ['committed', text('必签', 'Committed')],
    ['lowRisk', text('冲刺勾选（低风险）', 'Stretch · low risk')],
    ['otherSprint', text('冲刺未勾选', 'Stretch · other')],
    ['highRisk', text('高风险', 'High risk')],
    ['pipeline', text('商机保有量', 'Total pipeline')],
  ] as const
  const cell = ({ amount, count }: ForecastMetric) => <Table.Td ta="end">
    <Money value={amount} /> <span className={css.count}>/ {count}</span>
  </Table.Td>
  const gapCell = ({ gap }: ForecastQuarter) => <Table.Td ta="end" data-gap={gap === null || gap === 0 ? undefined : gap > 0 ? 'short' : 'surplus'}>
    <Money value={gap} signed />
  </Table.Td>
  return <section>
    <Group gap="xs" justify="space-between" wrap="nowrap" className={css.sectionHeader}>
      <MetricLabel icon={mdiBriefcaseOutline}>{label}{text('（万元 / 个）', ' (10k CNY / deals)')}</MetricLabel>
      <Text size="xs" c="dimmed" className={css.quarterMeta}>{quarterName(current)} → {quarterName(next)}</Text>
    </Group>
    <BusinessTable variant="metrics" className={css.pipeline} aria-label={text('季度商机保有量', 'Quarterly pipeline')}
      title={text('按预签时间统计各季度进行中的项目', 'Open projects by expected signing quarter')}
      horizontalSpacing="xs" verticalSpacing={2}>
      <Table.Thead><Table.Tr>
        <Table.Th scope="col">{text('项目状态', 'Status')}</Table.Th>
        <Table.Th scope="col" ta="end">{text('本季度保有', 'This quarter')}</Table.Th>
        <Table.Th scope="col" ta="end">{text('下季度保有', 'Next quarter')}</Table.Th>
      </Table.Tr></Table.Thead>
      <Table.Tbody>
        {rows.map(([key, name]) => <Table.Tr key={key} data-total={key === 'pipeline' || undefined}>
          <Table.Th scope="row">
            {key !== 'pipeline' && <i className={css.dot} data-kind={key} aria-hidden="true" />}
            {name}
          </Table.Th>
          {cell(current[key])}{cell(next[key])}
        </Table.Tr>)}
        <Table.Tr data-total data-gap-row title={text('（季度目标 − 当前完成）÷ 10% − 商机保有量，正数为缺口，负数为富余。',
          '(Target − closed won) ÷ 10% − pipeline. Positive is a shortfall; negative is a surplus.')}>
          <Table.Th scope="row">{text('保有量缺口', 'Gap')} <Badge size="xs" variant="default" className={css.rateBadge} aria-label={text('转化率 10%', 'Conversion 10%')}>10%</Badge></Table.Th>
          {gapCell(current)}{gapCell(next)}
        </Table.Tr>
      </Table.Tbody>
    </BusinessTable>
  </section>
}

function NewOpportunities({ data }: { data: ProjectForecast }) {
  const text = useBilingualText()
  const label = text('本季度商机新增管理', 'New opportunities')
  const items = [
    { key: 'weekNew', name: text('本周商机新增', 'New this week'), metric: data.weekNew, accent: false },
    { key: 'monthNew', name: text('本月商机新增', 'New this month'), metric: data.monthNew, accent: false },
    { key: 'createdAndWon', name: text('本季度即创即签', 'Created & won this quarter'), metric: data.createdAndWon, accent: true },
    { key: 'nextSigning', name: text('下季度预计签约', 'Expected next quarter'), metric: data.nextSigning, accent: false },
  ] as const
  return <section aria-label={label}>
    <Group gap="xs" justify="space-between" wrap="nowrap" className={css.sectionHeader}>
      <MetricLabel icon={mdiPlusCircleOutline}>{label}</MetricLabel>
    </Group>
    <dl className={css.additions}>
      {items.map(({ key, name, metric: { amount, count }, accent }) => <div key={key} data-accent={accent || undefined}>
        <dt>{name}</dt>
        <dd>
          <span className={css.addAmount}><strong><Money value={amount} /></strong> {text('万', '×10k')}</span>
          <span className={css.addCount}> · {text(`${count} 个`, `${count} deals`)}</span>
        </dd>
      </div>)}
    </dl>
  </section>
}

export function QuarterForecast({ data }: { data: ProjectForecast }) {
  return <div className={css.forecast}>
    <SalesProgress quarter={data.current} />
    <Pipeline current={data.current} next={data.next} />
    <NewOpportunities data={data} />
  </div>
}
