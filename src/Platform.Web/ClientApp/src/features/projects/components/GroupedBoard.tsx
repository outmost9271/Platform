import { ActionIcon, Badge, Center, Loader, Progress, Text, UnstyledButton } from '@mantine/core'
import {
  mdiAlertCircleOutline,
  mdiArrowCollapse,
  mdiArrowExpand,
  mdiCurrencyCny,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import type { MouseEvent } from 'react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { Empty } from '@Shared/ui/Empty'
import { PageNumbers } from '@Shared/ui/ListFooter'
import { DistributionRing, MetricLabel } from '@Shared/ui/MetricDisplay'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RecordList } from '@Shared/ui/RecordList'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { formatDateTime } from '@Shared/utils/businessDate'
import { formatMoney, wanNumber } from '@Shared/utils/currency'
import { readPhase } from '@Shared/utils/readPhase'
import { projectsPageSize, type ProjectStatus, type ProjectSummary } from '../api/projectApi'
import type { ProjectLane, useProjectLanes } from '../hooks/useProjectLanes'
import {
  leadingSigningMonths,
  selectSigningMonth,
  type OpenMetrics,
  type ProjectBoardData,
} from '../model/projectBoard'
import { includesOpenProjects, type ProjectFilters } from '../model/projectFilters'
import { formatOpportunityAmount, projectContactsLabel, useProjectLabels, useProjectResults } from '../model/projectLabels'
import { projectResultColors } from '../public/customerRecords'
import { ProjectName } from './ProjectName'
import { QuarterForecast } from './QuarterForecast'
import css from './GroupedBoard.module.css'

type ProjectRowItem = ProjectSummary & { analysisCount: number }

export interface BoardDetailLink {
  state?: Record<string, unknown>
  onClick?: (event: MouseEvent) => void
}

interface Props {
  data: ProjectBoardData
  groups: ReturnType<typeof useProjectLanes>
  filters: ProjectFilters
  apply: (next: ProjectFilters) => void
  steps: string[]
  link: BoardDetailLink
}

const resultKeys = ['open', 'won', 'lost', 'invalid'] as const

function StageMeter({ stage, stagePath }: Pick<ProjectSummary, 'stage' | 'stagePath'>) {
  const index = stagePath.indexOf(stage)
  if (index < 0) return null
  return (
    <div className={css.stageMeter}>
      <span className={css.meterTrack} aria-hidden="true">
        {stagePath.map((id, stepIndex) => (
          <i key={id} data-past={stepIndex < index} data-current={stepIndex === index} />
        ))}
      </span>
      <span>{index + 1}/{stagePath.length}</span>
    </div>
  )
}

function SigningDate({ date, overdue, label }: { date: string; overdue: boolean; label: string }) {
  if (!overdue) return <span>{date}</span>
  return (
    <span className={css.overdue} title={label}>
      <Icon path={mdiAlertCircleOutline} size={0.62} aria-hidden="true" />
      {date}
    </span>
  )
}

function LaneStage({ item, steps, lowRiskLabel, compact = false }: {
  item: ProjectRowItem
  steps: string[]
  lowRiskLabel: string
  compact?: boolean
}) {
  const showLowRisk = item.projectStatus === 'sprint' && item.isLowRisk
  return (
    <div className={css.dealStage}>
      <span className={css.stageBadges}>
        <Text span size="xs" fw={500}>{steps[item.stage]}</Text>
        {showLowRisk && <Badge size="xs" variant="light">{lowRiskLabel}</Badge>}
      </span>
      {!compact && <StageMeter stage={item.stage} stagePath={item.stagePath} />}
    </div>
  )
}

function PortfolioPulse({
  data,
  filters,
  apply,
  results,
}: Pick<Props, 'data' | 'filters' | 'apply'> & { results: Record<string, string> }) {
  const text = useBilingualText()
  const { summary } = data
  const unitWan = text('万元', '10k CNY')
  const countUnit = text('个', '')

  const resultMap = new Map(data.results.map((entry) => [entry.key, entry.metrics]))
  const resultEntries = resultKeys.map((key) => ({
    key,
    label: results[key],
    color: projectResultColors[key],
    metrics: resultMap.get(key) ?? { count: 0, opportunityAmount: 0 },
  }))
  const ringSections = resultEntries.map(({ color, metrics }) => ({
    color,
    value: summary.count > 0 ? (metrics.count * 100) / summary.count : 0,
  }))

  const toggleResult = (key: string) => {
    const sole = filters.result.length === 1 && filters.result[0] === key
    apply({ ...filters, result: sole ? [] : [key] })
  }

  const topMonths = leadingSigningMonths(data.months)
  const peakMonth = topMonths[0]?.metrics.opportunityAmount ?? 0

  const attentionItems = [
    { key: 'highRisk', label: text('进行中高风险', 'Open high risk'), count: summary.highRisk, tone: 'danger' },
    { key: 'overdue', label: text('预签已逾期', 'Signing overdue'), count: summary.overdue, tone: 'warning' },
    { key: 'unfollowed', label: text('进行中未跟进', 'Unfollowed open'), count: summary.unfollowed, tone: 'caution' },
    { key: 'pending', label: text('报价审批中', 'Quotes in review'), count: summary.pending, tone: 'info' },
  ] as const

  return (
    <div className={css.pulse}>
      <section className={css.pulsePanel} aria-label={text('商机汇总', 'Opportunity summary')}>
        <div>
          <MetricLabel icon={mdiCurrencyCny}>{text('商机总额（万元）', 'Total pipeline (10k CNY)')}</MetricLabel>
          <div className={css.heroAmount} title={formatMoney(summary.opportunityAmount)}>
            {wanNumber(summary.opportunityAmount, 'fixed2')}
          </div>
        </div>
        <div className={css.subAmounts}>
          <div className={css.subMetric}>
            <span>{text('进行中商机', 'Open pipeline')}</span>
            <strong title={formatMoney(summary.openAmount)}>{wanNumber(summary.openAmount, 'fixed2')}</strong>
          </div>
          <div className={css.subMetric}>
            <span>{text('合同金额', 'Won contracts')}</span>
            <strong title={formatMoney(summary.contractAmount)}>{wanNumber(summary.contractAmount, 'fixed2')}</strong>
          </div>
        </div>
      </section>

      <section className={css.pulsePanel} aria-label={text('项目结果', 'Project outcomes')}>
        <div className={css.panelHeader}>
          <h3>{text('项目结果', 'Project outcomes')}</h3>
          <span className={css.panelHint}>{text('数量 / 万元 · 点击筛选', 'Count / 10k CNY · Click to filter')}</span>
        </div>
        <div className={css.outcomeBody}>
          <DistributionRing
            label={text('项目总数', 'Projects')}
            value={String(summary.count)}
            sections={ringSections}
          />
          <div className={css.outcomeList} role="group" aria-label={text('按项目结果筛选', 'Filter by outcome')}>
            {resultEntries.map(({ key, label, color, metrics }) => {
              const active = filters.result.includes(key)
              return (
                <UnstyledButton
                  key={key}
                  type="button"
                  className={css.outcomeRow}
                  aria-pressed={active}
                  disabled={!metrics.count && !active}
                  onClick={() => toggleResult(key)}
                >
                  <span className={css.legend}>
                    <i style={{ backgroundColor: color }} aria-hidden="true" />
                    {label}
                  </span>
                  <strong>{metrics.count}</strong>
                  <span className={css.outcomeAmount} title={formatMoney(metrics.opportunityAmount)}>
                    {wanNumber(metrics.opportunityAmount, 'fixed2')}
                  </span>
                </UnstyledButton>
              )
            })}
          </div>
        </div>
      </section>

      <section className={css.pulsePanel} aria-label={text('预签月份', 'Expected signing months')}>
        <div className={css.panelHeader}>
          <h3>{text('预签月份', 'Signing months')}</h3>
          <span className={css.panelHint}>{text(`商机金额前四（${unitWan}）`, `Top 4 by value (${unitWan})`)}</span>
        </div>
        {topMonths.length === 0 ? (
          <Text size="xs" c="dimmed">{text('暂无预签分布', 'No signing schedule')}</Text>
        ) : (
          <div className={css.monthList}>
            {topMonths.map((month) => {
              const nextFilter = selectSigningMonth(filters, month.key)
              const width = peakMonth > 0 ? (month.metrics.opportunityAmount * 100) / peakMonth : 0
              return (
                <UnstyledButton
                  key={month.key}
                  type="button"
                  className={css.monthRow}
                  disabled={!nextFilter}
                  title={nextFilter
                    ? text(`筛选 ${month.key} 预签项目`, `Filter expected signing in ${month.key}`)
                    : text('当前已按其他时间字段筛选，仅作对比展示', 'Filtered by another date field; comparison only')}
                  onClick={() => { if (nextFilter) apply(nextFilter) }}
                >
                  <div className={css.monthMeta}>
                    <span className={css.monthKey}>{month.key}</span>
                    <span className={css.monthStat} title={formatMoney(month.metrics.opportunityAmount)}>
                      {wanNumber(month.metrics.opportunityAmount, 'fixed2')}
                      <small> · {month.metrics.count} {countUnit}</small>
                    </span>
                  </div>
                  <Progress size={4} value={width} color="var(--app-measure)" bg="var(--app-hairline)" aria-hidden />
                </UnstyledButton>
              )
            })}
          </div>
        )}
      </section>

      <section className={css.pulsePanel} aria-label={text('重点关注', 'Attention signals')}>
        <div className={css.panelHeader}>
          <h3>{text('重点关注', 'Attention')}</h3>
          <span className={css.panelHint}>{data.today}</span>
        </div>
        <div className={css.attentionGrid}>
          {attentionItems.map(({ key, label, count, tone }) => (
            <div key={key} className={css.attentionTile} data-tone={count > 0 ? tone : 'muted'}>
              <span className={css.attentionLabel}>{label}</span>
              <span className={css.attentionCount}>
                {count}
                <small>{countUnit}</small>
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function StatusLane({
  lane,
  sprintRisk,
  title,
  metrics,
  today,
  expanded,
  onToggleExpand,
  steps,
  types,
  lowRiskLabel,
  link,
}: {
  lane: ProjectLane
  sprintRisk?: Props['groups']['sprintRisk']
  title: string
  metrics: OpenMetrics
  today: string
  expanded: boolean
  onToggleExpand: () => void
  steps: string[]
  types: Record<string, string>
  lowRiskLabel: string
  link: BoardDetailLink
}) {
  const text = useBilingualText()
  const wanLabel = text('万元', '10k CNY')
  const shortWan = text('万', '×10k')
  const overdueLabel = text('预签已逾期', 'Expected signing overdue')
  const typeHeading = text('项目类型', 'Project type')
  const toggleLabel = expanded
    ? text(`收起${title}`, `Collapse ${title}`)
    : text(`展开${title}`, `Expand ${title}`)

  const { attach } = lane
  const items = lane.data?.items.filter(item => item.result === 'open') ?? []
  // Never substitute the unfiltered board figures while a filtered page is pending.
  const filtered = lane.enabled && sprintRisk?.value != null
  const headerCount = filtered ? lane.data?.total : metrics.open
  const headerAmount = filtered ? lane.data?.totalOpportunityAmount : metrics.openAmount
  const total = lane.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / projectsPageSize))
  const isWide = lane.status === 'sprint'
  const phase = readPhase({
    enabled: lane.enabled,
    hasData: Boolean(lane.data),
    empty: total === 0,
    error: lane.error,
    validating: lane.loading,
  })

  return (
    <section
      className={css.lane}
      data-status={lane.status}
      data-expanded={expanded || undefined}
      aria-label={title}
    >
      <header className={css.laneHeader}>
        <div className={css.laneIdentity}>
          <h3 className={css.laneTitle}>{title}</h3>
          {sprintRisk && (
            <AppSelect
              appearance="toolbar"
              aria-label={text('冲刺项目风险筛选', 'Sprint risk filter')}
              w="12.5rem"
              maw="100%"
              disabled={!lane.enabled}
              allowDeselect={false}
              filterActive={filtered}
              data={[
                { value: 'all', label: text('全部', 'All') },
                { value: 'true', label: text('冲刺勾选（低风险）', 'Checked (low risk)') },
                { value: 'false', label: text('冲刺未勾选', 'Unchecked') },
              ]}
              value={String(sprintRisk.value ?? 'all')}
              onChange={(value) => sprintRisk.onChange(value === null || value === 'all' ? null : value === 'true')}
            />
          )}
          <span className={css.laneCount}>{headerCount ?? '—'}</span>
        </div>
        <div className={css.laneControls}>
          <span className={css.laneAmount} title={headerAmount === undefined ? undefined : formatMoney(headerAmount)}>
            {headerAmount === undefined ? '—' : `${wanNumber(headerAmount, 'fixed2')} ${wanLabel}`}
          </span>
          {lane.enabled && (
            <ActionIcon
              type="button"
              size="sm"
              variant="subtle"
              aria-label={toggleLabel}
              aria-expanded={expanded}
              title={toggleLabel}
              onClick={onToggleExpand}
            >
              <Icon path={expanded ? mdiArrowCollapse : mdiArrowExpand} size={0.75} aria-hidden="true" />
            </ActionIcon>
          )}
        </div>
      </header>

      <div className={css.laneBody}>
        {phase === 'idle' ? (
          <div className={css.laneNotice}>
            <Empty
              appearance="compact"
              title={text('已按状态筛选排除', 'Excluded by status filter')}
            />
          </div>
        ) : (
          <>
            {(phase === 'failed' || phase === 'stale') && (
              <div className={css.laneNotice}>
                <RetryNotice
                  appearance="quiet"
                  loading={lane.loading}
                  retryLabel={text('重试', 'Retry')}
                  onRetry={lane.refresh}
                >
                  {text('暂时无法读取该栏项目，请重试。', 'Unable to load projects in this column.')}
                </RetryNotice>
              </div>
            )}
            {phase === 'pending' && (
              <PendingRegion minHeight={180}>
                <Center h={180}><Loader size="sm" /></Center>
              </PendingRegion>
            )}
            {(phase === 'empty' || phase === 'refreshing-empty') && (
              <div className={css.laneNotice}>
                <Empty appearance="compact" title={text('暂无项目', 'No projects')} />
              </div>
            )}
            {items.length > 0 && (
              <>
                {expanded && (
                  <div className={`${css.expandedGrid} ${css.expandedHeader}`} aria-hidden="true">
                    <span>{text('项目 / 编号', 'Project / Code')}</span>
                    <span>{text('客户 / 联系人', 'Customer / Contacts')}</span>
                    <span>{text('当前阶段', 'Stage')}</span>
                    <span>{typeHeading}</span>
                    <span>{text('商机金额', 'Amount')}</span>
                    <span>{text('负责销售', 'Owner')}</span>
                    <span>{text('预签时间', 'Signing date')}</span>
                    <span>{text('最近更新', 'Updated')}</span>
                  </div>
                )}

                <div ref={attach} className={css.laneScroll} data-expanded={expanded || undefined}>
                  <RecordList variant="clickable" aria-label={title}>
                    {items.map((item) => {
                      const overdue = item.expectedSigningDate < today
                      const href = `/projects/${encodeURIComponent(item.id)}`
                      const amount = Number.isFinite(item.opportunityAmount) ? `${wanNumber(item.opportunityAmount, 'fixed2')} ${shortWan}` : '—'
                      const amountTitle = formatOpportunityAmount(item.opportunityAmount)

                      if (expanded) {
                        return (
                          <li key={item.id}>
                            <Link className={`${css.expandedGrid} ${css.expandedRow}`} to={href} {...link}>
                              <div className={css.dealPrimary}>
                                <Text data-record-title size="sm" fw={600} lineClamp={2} title={item.name}>
                                  <ProjectName project={item} />
                                </Text>
                                <span className={css.dealMeta}>
                                  <span className={css.code}>{item.code}</span>
                                  {item.analysisCount > 0 && text(` · 分析存档 ${item.analysisCount} 次`, ` · ${item.analysisCount} archived`)}
                                </span>
                              </div>
                              <div className={css.dealPrimary}>
                                <Text size="sm" lineClamp={2} title={item.customerName}>{item.customerName}</Text>
                                <span className={css.dealMeta}>{projectContactsLabel(item, text)}</span>
                              </div>
                              <div>
                                <LaneStage item={item} steps={steps} lowRiskLabel={lowRiskLabel} />
                              </div>
                              <Text size="sm" data-label={typeHeading}>{types[item.projectType]}</Text>
                              <Text size="sm" fw={600} title={amountTitle} data-label={text('商机金额', 'Amount')}>{amount}</Text>
                              <Text size="sm" data-label={text('负责销售', 'Owner')}>{item.ownerName}</Text>
                              <Text size="sm" data-label={text('预签时间', 'Signing date')}>
                                <SigningDate date={item.expectedSigningDate} overdue={overdue} label={overdueLabel} />
                              </Text>
                              <Text size="xs" c="dimmed" data-label={text('最近更新', 'Updated')}>
                                {formatDateTime(item.updatedAt)}
                              </Text>
                            </Link>
                          </li>
                        )
                      }

                      const unknownContacts = item.contactsUnknown && (
                        <span className={css.dealMeta}>{text('联系人：', 'Contacts: ')}{projectContactsLabel(item, text)}</span>
                      )
                      if (isWide) {
                        return (
                          <li key={item.id}>
                            <Link className={css.sprintRow} to={href} {...link}>
                              <div className={css.dealPrimary}>
                                <Text data-record-title size="sm" fw={600} lineClamp={1} title={item.name}>
                                  <ProjectName project={item} />
                                </Text>
                                <span className={css.dealMeta} title={item.customerName}>
                                  {item.customerName}
                                  {' · '}
                                  <span className={css.code}>{item.code}</span>
                                  {item.analysisCount > 0 && text(` · 存档 ${item.analysisCount}`, ` · ${item.analysisCount} arch`)}
                                </span>
                                {unknownContacts}
                              </div>
                              <div>
                                <LaneStage item={item} steps={steps} lowRiskLabel={lowRiskLabel} />
                              </div>
                              <div className={css.dealEconomics}>
                                <span className={css.dealAmount} title={amountTitle}>{amount}</span>
                                <span className={css.dealSubline}>
                                  <span>{item.ownerName}</span>
                                  <SigningDate date={item.expectedSigningDate} overdue={overdue} label={overdueLabel} />
                                </span>
                              </div>
                            </Link>
                          </li>
                        )
                      }

                      return (
                        <li key={item.id}>
                          <Link className={css.compactRow} to={href} {...link}>
                            <div className={css.compactTop}>
                              <Text data-record-title size="sm" fw={600} lineClamp={2} title={item.name}>
                                <ProjectName project={item} />
                              </Text>
                              <span className={css.dealAmount} title={amountTitle}>{amount}</span>
                            </div>
                            <span className={css.dealMeta} title={item.customerName}>{item.customerName}</span>
                            {unknownContacts}
                            <div className={css.compactBottom}>
                              <div className={css.compactTags}>
                                <LaneStage item={item} steps={steps} lowRiskLabel={lowRiskLabel} compact />
                                <span>· {item.ownerName}</span>
                              </div>
                              <SigningDate date={item.expectedSigningDate} overdue={overdue} label={overdueLabel} />
                            </div>
                          </Link>
                        </li>
                      )
                    })}
                  </RecordList>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {lane.enabled && total > 0 && (
        <footer className={css.laneFooter}>
          <span className={css.laneFooterCount}>
            {total > projectsPageSize
              ? text(`第 ${lane.page} / ${totalPages} 页 · 共 ${total} 条`, `${lane.page} / ${totalPages} · ${total}`)
              : text(`共 ${total} 条`, `${total} records`)}
          </span>
          {total > projectsPageSize && (
            <PageNumbers
              aria-label={text(`${title}分页`, `${title} pages`)}
              size="xs"
              gap={4}
              siblings={0}
              boundaries={1}
              value={lane.page}
              total={totalPages}
              onChange={lane.move}
            />
          )}
        </footer>
      )}
    </section>
  )
}

export function GroupedBoard({ data, groups, filters, apply, steps, link }: Props) {
  const text = useBilingualText()
  const results = useProjectResults()
  const { statuses, types, lowRisk } = useProjectLabels()

  const statusMetrics = new Map(data.statuses.map((entry) => [entry.key, entry.metrics]))
  const activeExpanded: ProjectStatus | null =
    groups.expanded && groups.lanes.some((lane) => lane.status === groups.expanded && lane.enabled)
      ? groups.expanded
      : null

  const visibleLanes = activeExpanded
    ? groups.lanes.filter((lane) => lane.status === activeExpanded)
    : groups.lanes

  return (
    <section className={css.board} aria-label={text('项目看板', 'Project board')}>
      {!activeExpanded && (
        <>
          <QuarterForecast data={data.forecast} />
          <PortfolioPulse data={data} filters={filters} apply={apply} results={results} />
        </>
      )}

      {!includesOpenProjects(filters) ? (
        <Empty appearance="panel" title={text('当前筛选不包含进行中项目', 'The current filters exclude open projects')}
          description={text('请切换到项目列表查看已完结项目。', 'Switch to the project list to view closed projects.')} />
      ) : <div className={css.lanes} data-expanded={Boolean(activeExpanded) || undefined}>
        {visibleLanes.map((lane) => {
          const title = text(`${statuses[lane.status]}项目`, `${statuses[lane.status]} projects`)
          const metrics = statusMetrics.get(lane.status) ?? { open: 0, openAmount: 0 }
          return (
            <StatusLane
              key={lane.status}
              lane={lane}
              sprintRisk={lane.status === 'sprint' ? groups.sprintRisk : undefined}
              title={title}
              metrics={metrics}
              today={data.today}
              expanded={activeExpanded === lane.status}
              onToggleExpand={() => groups.setExpanded(activeExpanded === lane.status ? null : lane.status)}
              steps={steps}
              types={types}
              lowRiskLabel={lowRisk}
              link={link}
            />
          )
        })}
      </div>}
    </section>
  )
}
