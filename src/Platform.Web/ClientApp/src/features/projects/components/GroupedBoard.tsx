import { ActionIcon, Badge, Group, Progress, Stack, Text, Title, Tooltip, UnstyledButton } from '@mantine/core'
import {
  mdiAlertCircleOutline, mdiArrowCollapse, mdiArrowExpand, mdiBellOutline, mdiCalendarMonthOutline,
  mdiCheckCircleOutline, mdiFlagOutline, mdiTarget,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { Link, type LinkProps } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { Empty } from '@Shared/ui/Empty'
import { PageNumbers } from '@Shared/ui/ListFooter'
import { DistributionRing, MetricLabel } from '@Shared/ui/MetricDisplay'
import { RecordList } from '@Shared/ui/RecordList'
import { formatMoney, wanNumber } from '@Shared/utils/currency'
import { projectsPageSize } from '../api/projectApi'
import type { ProjectLane, useProjectLanes } from '../hooks/useProjectLanes'
import { leadingSigningMonths, selectSigningMonth, type ProjectBoardData, type ProjectMetrics } from '../model/projectBoard'
import { projectPeriods, type ProjectFilters } from '../model/projectFilters'
import { useProjectLabels, useProjectResults } from '../model/projectLabels'
import { projectResultColors } from '../public/customerRecords'
import { ProjectName } from './ProjectName'
import { QuarterForecast } from './QuarterForecast'
import css from './GroupedBoard.module.css'

interface Props {
  data: ProjectBoardData
  filters: ProjectFilters
  apply: (next: ProjectFilters) => void
  groups: ReturnType<typeof useProjectLanes>
  steps: string[]
  link: Pick<LinkProps, 'state' | 'onClick'>
}

const amount = (value: number) => <span title={formatMoney(value)}>{wanNumber(value, 'fixed2')}</span>

function GroupedSummary({ data, filters, apply }: Pick<Props, 'data' | 'filters' | 'apply'>) {
  const text = useBilingualText()
  const results = useProjectResults()
  const { summary, today } = data
  const months = leadingSigningMonths(data.months)
  const composition = data.results.filter(({ metrics }) => metrics.opportunityAmount > 0)
  const signals = [
    { key: 'highRisk', label: text('进行中高风险', 'Open high risk'), count: summary.highRisk, severity: 'danger' },
    { key: 'overdue', label: text('预签已逾期', 'Overdue signing'), count: summary.overdue, severity: 'danger' },
    { key: 'unfollowed', label: text('进行中未跟进', 'Never followed up'), count: summary.unfollowed, severity: 'warning' },
    { key: 'pending', label: text('报价审批中', 'Quotes in review'), count: summary.pending, severity: 'info' },
  ] as const
  return <div className={css.summary}>
    <section className={css.totals}>
      <MetricLabel icon={mdiTarget}>{text('商机总额（万元）', 'Opportunity value (10k CNY)')}</MetricLabel>
      <div className={css.total}>{amount(summary.opportunityAmount)}</div>
      <Progress.Root size={4} mb={8} aria-hidden="true">
        {composition.map(({ key, metrics }) => <Progress.Section key={key} color={projectResultColors[key]}
          title={`${results[key]} · ${formatMoney(metrics.opportunityAmount)}`}
          value={metrics.opportunityAmount / summary.opportunityAmount * 100} />)}
      </Progress.Root>
      <div className={css.fact}>
        <span className={css.factLabel}>{text('进行中商机', 'Open value')}</span>
        <strong>{amount(summary.openAmount)}</strong>
      </div>
      <div className={css.fact}>
        <span className={css.factLabel}>{text('合同金额', 'Contract value')}</span>
        <strong>{amount(summary.contractAmount)}</strong>
      </div>
    </section>
    <section className={css.outcomes} aria-label={text('项目结果', 'Outcomes')}>
      <DistributionRing label={text('项目总数', 'Projects')} value={String(summary.count)}
        sections={data.results.map(({ key, metrics }) => ({ color: projectResultColors[key], value: metrics.count / summary.count * 100 }))} />
      <div className={css.outcomeList}>{data.results.map(({ key, metrics }) => {
        const active = filters.result.length === 1 && filters.result[0] === key
        return <UnstyledButton key={key} className={css.outcome} aria-pressed={active} disabled={!metrics.count}
          onClick={() => apply({ ...filters, result: active ? [] : [key] })}>
          <span className={css.legend}><i style={{ background: projectResultColors[key] }} />{results[key]}</span>
          <strong>{metrics.count}</strong>
        </UnstyledButton>
      })}</div>
    </section>
    <section>
      <Group justify="space-between" gap="xs" wrap="nowrap" className={css.summaryHeader}>
        <MetricLabel icon={mdiCalendarMonthOutline}>{text('预签月份', 'Expected signing')}</MetricLabel>
        <Text size="xs" c="dimmed">{text('商机金额前四（万元）', 'Top 4 by value (10k CNY)')}</Text>
      </Group>
      <div className={css.monthList}>
        {months.map(({ key, metrics }) => {
          const next = selectSigningMonth(filters, key)
          const monthRange = projectPeriods(`${key}-01`).month
          const active = filters.dateField === 'expectedSigningDate' && filters.from === monthRange.from && filters.to === monthRange.to
          return <UnstyledButton className={css.month} key={key} aria-current={active} disabled={!next}
            onClick={() => next && apply(next)}>
            <span className={css.monthKey}>{key}</span>
            <Progress aria-hidden size={6} color="var(--app-measure)" bg="var(--app-hairline)"
              value={metrics.opportunityAmount / months[0].metrics.opportunityAmount * 100} />
            <strong>{amount(metrics.opportunityAmount)}</strong>
          </UnstyledButton>
        })}
      </div>
    </section>
    <section>
      <Group justify="space-between" gap="xs" wrap="nowrap" className={css.summaryHeader}>
        <MetricLabel icon={mdiBellOutline}>{text('重点关注', 'Needs attention')}</MetricLabel>
        <Text size="xs" c="dimmed" className={css.todayBadge}>{today}</Text>
      </Group>
      <div className={css.signals}>
        {signals.map(({ key, label, count, severity }) => <div className={css.signal} key={key}
          data-severity={count > 0 ? severity : 'clear'}>
          <span>{label}</span>
          <strong>{text(`${count} 个`, `${count}`)}</strong>
        </div>)}
      </div>
    </section>
  </div>
}

const symbols = { sprint: mdiFlagOutline, highRisk: mdiAlertCircleOutline, committed: mdiCheckCircleOutline }

function Lane({ lane, metrics, steps, link, today, expanded, toggle, detailed }: Pick<Props, 'steps' | 'link'> & {
  lane: ProjectLane; metrics: ProjectMetrics; today: string; expanded: boolean; toggle: () => void; detailed: boolean
}) {
  const text = useBilingualText()
  const results = useProjectResults()
  const { statuses, types, lowRisk } = useProjectLabels()
  const { status, data, error, page, attach, move, refresh, loading } = lane
  const title = text(`${statuses[status]}项目`, `${statuses[status]} projects`)
  const action = expanded ? text(`收起${title}`, `Collapse ${title}`) : text(`展开${title}`, `Expand ${title}`)
  return <section aria-label={title} className={css.lane} data-status={status} data-detailed={detailed} data-expanded={expanded}>
    <Group gap="xs" className={css.heading} wrap="nowrap">
      <span className={css.laneIcon} aria-hidden="true">
        <Icon path={symbols[status]} size={0.82} />
      </span>
      <Title order={2} className={css.title}>{title}</Title>
      <span className={css.laneCount}>{metrics.count}</span>
      <Text size="sm" fw={650} ms="auto" ta="end" className={css.laneAmount}>
        {amount(metrics.opportunityAmount)} <span className={css.laneUnit}>{text('万元', '×10k')}</span>
      </Text>
      <Tooltip label={action}>
        <ActionIcon variant="subtle" color="gray" className={css.expandAction} aria-label={action} aria-expanded={expanded} onClick={toggle}>
          <Icon path={expanded ? mdiArrowCollapse : mdiArrowExpand} size={0.78} aria-hidden />
        </ActionIcon>
      </Tooltip>
    </Group>
    {error && <ReadError error={error} retry={refresh} loading={loading} />}
    {!data && !error && <WorkspacePending />}
    {data && !data.total && <div className={css.laneEmpty}><Empty appearance="compact" description={text('暂无项目', 'No projects')} /></div>}
    {data && data.items.length > 0 && <>
      <div ref={attach} className={css.scroll}>
        <div className={`${css.row} ${css.columns}`} aria-hidden="true">
          <span>{detailed ? text('项目 / 客户', 'Project / Customer') : text('项目名称', 'Project')}</span>
          {detailed && <>
            <span>{text('阶段 / 结果', 'Stage / Result')}</span>
            {expanded && <span>{text('项目类型', 'Type')}</span>}
            <span>{text('负责销售', 'Sales owner')}</span>
            <span>{text('预签日期', 'Signing date')}</span>
          </>}
          <span>{text('商机（万）', 'Value (10k)')}</span>
        </div>
        <RecordList variant="clickable" aria-label={title}>
          {data.items.map(item => {
            const stage = item.result === 'open' ? steps[item.stage] : results[item.result]
            const overdue = item.result === 'open' && item.expectedSigningDate < today
            return <li key={item.id}>
              <Link to={`/projects/${encodeURIComponent(item.id)}`} {...link} className={`${css.row} ${css.record}`}>
                <div>
                  <Text data-record-title size="sm" truncate title={item.name}><ProjectName project={item} /></Text>
                  <Text size="xs" c="dimmed" truncate title={detailed ? item.customerName : undefined} className={css.subline}>
                    {detailed ? item.customerName : <>
                      {overdue && <i className={css.overdueDot} title={text('预签已逾期', 'Overdue signing')} aria-hidden="true" />}
                      {item.ownerName} · {stage}
                    </>}
                  </Text>
                </div>
                {detailed && <>
                  <div className={css.stageCell}>
                    {item.result !== 'open'
                      ? <Badge size="sm" variant="light" color={item.result === 'won' ? 'teal' : 'gray'}>{stage}</Badge>
                      : <span>{stage}</span>}
                    {item.projectStatus === 'sprint' && item.isLowRisk && <span className={css.lowRisk}>{lowRisk}</span>}
                  </div>
                  {expanded && <span>{types[item.projectType]}</span>}
                  <Text size="sm" truncate title={item.ownerName}>{item.ownerName}</Text>
                  <span>
                    <span className={overdue ? css.overdue : undefined} title={overdue ? text('预签已逾期', 'Overdue signing') : undefined}>
                      {item.expectedSigningDate}
                    </span>
                  </span>
                </>}
                <strong>{amount(item.opportunityAmount)}</strong>
              </Link>
            </li>
          })}
        </RecordList>
      </div>
      {data.total > projectsPageSize && <Group justify="center" mt="sm" role="group" aria-label={text(`${title}分页`, `${title} pages`)}>
        <PageNumbers size="xs" siblings={0} total={Math.ceil(data.total / projectsPageSize)} value={page} onChange={move} />
      </Group>}
    </>}
  </section>
}

export function GroupedBoard({ data, groups, steps, link, filters, apply }: Props) {
  const text = useBilingualText()
  const lanes = groups.lanes.filter(lane => lane.enabled)
  const { expanded, setExpanded } = groups
  return <Stack component="section" aria-label={text('分组看板', 'Grouped board')} className={css.board} gap="sm">
    {!expanded && <>
      <QuarterForecast data={data.forecast} />
      <GroupedSummary data={data} filters={filters} apply={apply} />
    </>}
    <div className={css.lanes} data-count={expanded ? 1 : lanes.length}>
      {lanes.map(lane => {
        if (expanded && expanded !== lane.status) return null
        const group = data.statuses.find(group => group.key === lane.status)
        return group && <Lane key={lane.status} lane={lane} metrics={group.metrics} today={data.today} steps={steps} link={link}
          detailed={lanes.length < 3 || lane.status === 'sprint' || Boolean(expanded)} expanded={expanded === lane.status}
          toggle={() => setExpanded(expanded ? null : lane.status)} />
      })}
    </div>
  </Stack>
}
