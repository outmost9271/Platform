import { Badge, Group, Table, Text } from '@mantine/core'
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
    { label: text('当前完成', 'Closed won'), metric: completed, goal: performanceGoal,
      hint: text('本季度赢单的生效报价总额', 'Effective quotes for deals won this quarter') },
    { label: text('预测完成', 'Forecast'), metric: predicted, goal: performanceGoal,
      hint: text('当前完成 + 本季度必签 + 本季度低风险冲刺', 'Closed won + committed + low-risk stretch this quarter') },
    { label: text('重点保障', 'Priority'), metric: important,
      hint: text('预签在本季度、标记为重要的进行中项目', 'Important open projects expected to sign this quarter') },
    { label: text('预测毛利完成', 'Forecast gross profit'), metric: grossProfit, goal: grossProfitGoal, coverage: predicted.count,
      hint: text('预测完成中有生效报价的项目：含税报价减采购成本。数量为有生效报价的项目数 / 预测项目数。',
        'Effective quotes less costs. Counts show quoted projects / all forecast projects.') },
  ]
  return <section aria-label={label}>
    <Group gap="xs" justify="space-between">
      <MetricLabel icon={mdiChartLine}>{label}</MetricLabel>
      <Text size="sm" c="dimmed">{quarterName(quarter)} · {target(performanceGoal)}</Text>
    </Group>
    <dl className={css.progress}>
      {rows.map(({ label, metric, goal, hint, coverage }) => <div key={label} title={hint}>
        <dt>{label}{coverage !== undefined && target(grossProfitGoal)}</dt>
        <dd>
          <strong data-negative={metric.amount < 0}><Money value={metric.amount} /></strong>
          <span>{text('万', '×10k')}</span>
          <span className={css.rate}>{goal !== undefined && planAttainment(metric.amount, goal)}</span>
          <span>{metric.count}{coverage !== undefined && ` / ${coverage}`}{text(' 个', ' deals')}</span>
        </dd>
      </div>)}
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
    <Group gap="xs" justify="space-between">
      <MetricLabel icon={mdiBriefcaseOutline}>{label}{text('（万元 / 个）', ' (10k CNY / deals)')}</MetricLabel>
      <Text size="sm" c="dimmed">{quarterName(current)} → {quarterName(next)}</Text>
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
          <Table.Th scope="row">{name}</Table.Th>{cell(current[key])}{cell(next[key])}
        </Table.Tr>)}
        <Table.Tr data-total title={text('（季度目标 − 当前完成）÷ 10% − 商机保有量，正数为缺口，负数为富余。',
          '(Target − closed won) ÷ 10% − pipeline. Positive is a shortfall; negative is a surplus.')}>
          <Table.Th scope="row">{text('保有量缺口', 'Gap')} <Badge size="sm" aria-label={text('转化率 10%', 'Conversion 10%')}>10%</Badge></Table.Th>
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
    [text('本周商机新增', 'New this week'), data.weekNew],
    [text('本月商机新增', 'New this month'), data.monthNew],
    [text('本季度即创即签', 'Created & won this quarter'), data.createdAndWon],
    [text('下季度预计签约', 'Expected next quarter'), data.nextSigning],
  ] as const
  return <section aria-label={label}>
    <MetricLabel icon={mdiPlusCircleOutline}>{label}</MetricLabel>
    <dl className={css.additions}>
      {items.map(([name, { amount, count }]) => <div key={name}>
        <dt>{name}</dt>
        <dd><strong><Money value={amount} /></strong> {text('万', '×10k')} · {text(`${count} 个`, `${count} deals`)}</dd>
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
