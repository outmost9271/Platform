import { Badge, Stack, Text } from '@mantine/core'
import {
  mdiBriefcaseOutline, mdiCancel, mdiCheckCircleOutline, mdiClockOutline, mdiCloseCircleOutline, mdiTicketConfirmationOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import type { ProjectMetadata } from '@Features/projects/public/contracts'
import {
  getStageName, ProjectName, projectsBaseUrl, projectsPageSize, useStageText, type ProjectListResponse,
} from '@Features/projects/public/customerRecords'
import type { TicketList } from '@Features/serviceTickets/public/contracts'
import { TicketLevelLabel, ticketPath, ticketsUrl, type ProblemLevel } from '@Features/serviceTickets/public/customerRecords'
import { isForbiddenError, isResourceUnavailable, isUnauthorizedError } from '@Shared/api/httpError'
import { loadModule } from '@Shared/api/moduleApi'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { formatMoney } from '@Shared/utils/currency'
import { readPhase } from '@Shared/utils/readPhase'
import customerStyles from '../CustomerWorkspace.module.css'
import { customerDrillRequest, customerOriginQuery, type RelatedTab } from '../model/customerDrill'
import { CustomerPanelActions } from './CustomerPanelActions'
import styles from './CustomerRelatedRecords.module.css'

type RelatedPage = ProjectListResponse | TicketList
type RelatedLabels = ProjectMetadata | ProblemLevel[]

const active = { icon: mdiClockOutline, color: 'blue' }
const completed = { icon: mdiCheckCircleOutline, color: 'teal' }
const statusAppearance = {
  active, completed,
  open: active,
  won: completed,
  lost: { icon: mdiCloseCircleOutline, color: 'red' },
  invalid: { icon: mdiCancel, color: 'gray' },
}

function Status({ value, label }: { value: keyof typeof statusAppearance; label: string }) {
  const { color, icon } = statusAppearance[value]
  return (
    <Badge component="span" size="lg" variant="light" color={color} className={customerStyles.statusBadge}
      leftSection={<Icon path={icon} size="1.15em" aria-hidden />}>
      {label}
    </Badge>
  )
}

function useRelatedPage(customerId: string, projects: boolean, page: number, filters?: Record<string, string>) {
  const base = projects ? projectsBaseUrl : ticketsUrl
  const url = `${base}?${new URLSearchParams({ customerId, page: String(page), ...filters })}`
  const { mutate: updateCache } = useSWRConfig()
  const [verified, setVerified] = useState<string>()
  if (verified && verified !== url) setVerified(undefined)
  const clearPages = () => {
    // Revoked access invalidates all related pages, not only the visible one.
    void updateCache((key) => typeof key === 'string' && key.startsWith(`${base}?customerId=`), undefined, { revalidate: false })
  }
  const options = { keepPreviousData: false, shouldRetryOnError: false }
  const list = useSWR(url, loadModule<RelatedPage>, {
    ...options, dedupingInterval: 0,
    onSuccess: () => setVerified(url),
    onError: (error) => { if (isResourceUnavailable(error)) clearPages() },
  })
  const labels = useSWR(projects ? `${base}/metadata` : `${base}/options/problem-levels`, loadModule<RelatedLabels>, {
    ...options, refreshInterval: 0,
    onError: (error) => { if (isUnauthorizedError(error) || isForbiddenError(error)) clearPages() },
  })
  const labelsDenied = isUnauthorizedError(labels.error) || isForbiddenError(labels.error)
  const denied = labelsDenied || isResourceUnavailable(list.error)
  const error = labelsDenied ? labels.error : list.error || labels.error
  const validating = list.isValidating || labels.isValidating
  const refresh = () => {
    void list.mutate()
    void labels.mutate()
  }
  // Projects echo the requested page; tickets clamp it server-side. Never redirect on a cache hit alone.
  const result = denied ? undefined : list.data
  const pageSize = result && 'pageSize' in result ? result.pageSize : projectsPageSize
  const validPage = result && (projects ? Math.min(page, Math.max(1, Math.ceil(result.total / pageSize))) : result.page)
  const data = validPage === page ? result : undefined
  const actualPage = verified === url && !list.error ? validPage : undefined
  // Access loss still revokes the project tab, including while drilling into a subset.
  const total = denied ? null : filters ? undefined : result?.total
  const phase = readPhase({ hasData: !!data, empty: data?.total === 0, error, validating })
  return { data, labels: labels.data, total, pageSize, actualPage, phase, error, denied, validating, refresh }
}

export function CustomerRelatedRecords({ customerId, kind, onTotalChange }: {
  customerId: string
  kind: RelatedTab
  onTotalChange: (total: number | null) => void
}) {
  const { t } = useTranslation()
  const stageText = useStageText()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const projects = kind === 'projects'
  const requested = params.get('page') ?? ''
  const maxPage = projects ? 100_000 : 2_147_483_647
  const page = /^[1-9]\d*$/.test(requested) && Number(requested) <= maxPage ? Number(requested) : 1
  const filters = customerDrillRequest(params, kind)
  const query = customerOriginQuery(params, kind).toString()
  const customerOrigin = { customerId, tab: kind, page, listKey: location.state?.listKey, query }
  const { data, labels, total, pageSize, actualPage, phase, error, denied, validating, refresh } =
    useRelatedPage(customerId, projects, page, filters)
  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(params)
    if (nextPage > 1) next.set('page', String(nextPage))
    else next.delete('page')
    setParams(next, { replace: true, state: location.state })
  }
  const reportTotal = useEffectEvent(onTotalChange)
  const correctPage = useEffectEvent(setPage)
  useEffect(() => {
    if (total !== undefined) reportTotal(total)
  }, [customerId, kind, total])
  useEffect(() => {
    if (actualPage !== undefined && actualPage !== page) correctPage(actualPage)
  }, [actualPage, page])

  const title = t(projects ? 'customers.related.projects' : 'common.tab.service_tickets')
  const columns = projects ? [
    t('customers.related.project'), t('customers.related.stage'), t('customers.related.amount'),
    t('customers.related.owner'), t('customers.related.result'),
  ] : [
    t('customers.related.ticket_number'), t('serviceTickets.product_line'), t('serviceTickets.problem_level'),
    t('serviceTickets.date'), t('serviceTickets.status'),
  ]
  const stages = !Array.isArray(labels) ? labels?.stages : undefined
  const levels = Array.isArray(labels) ? labels : undefined
  return (
    <Stack gap="md" className={styles.panel} aria-busy={validating}>
      {!denied && (
        <CustomerPanelActions>
          <RefreshButton label={t('common.button.refresh')} loading={validating} onClick={refresh} />
        </CustomerPanelActions>
      )}
      {(phase === 'failed' || (phase === 'stale' && !labels)) && <ReadError error={error} retry={refresh} loading={validating} />}
      {phase === 'stale' && labels && (
        <RetryNotice appearance="quiet" loading={validating} onRetry={refresh} retryLabel={t('customers.retry')}>
          {t('customers.refresh_error')}
        </RetryNotice>
      )}
      {phase === 'pending' && <WorkspacePending />}
      {data?.total === 0 && (
        <Empty appearance="panel" mdiPath={projects ? mdiBriefcaseOutline : mdiTicketConfirmationOutline}
          title={t(projects ? 'customers.related.projects_empty' : 'serviceTickets.empty')} />
      )}
      {data && data.total > 0 && (
        <div className={styles[kind]}>
          <div className={styles.columns} aria-hidden="true">
            {columns.map((label) => <span key={label}>{label}</span>)}
          </div>
          <RecordList variant="clickable" aria-label={title}>
            {data.items.map((item) => {
              const project = 'stage' in item
              const level = !project && levels?.find((option) => option.value === item.faultHandling.problemLevel)
              return (
                <li key={item.id}>
                  <Link className={styles.row} to={project ? `/projects/${item.id}` : ticketPath(item.id)}
                    state={{ customerOrigin }}>
                    {project ? <>
                      <div>
                        <span data-record-title><ProjectName project={item} /></span>
                        <Text size="xs" c="dimmed">{item.code}</Text>
                      </div>
                      <span data-label={columns[1]}>{stages ? stageText(getStageName(stages, item.stage, t('customers.related.closed'))) : '—'}</span>
                      <span data-label={columns[2]}>{item.opportunityAmount == null ? '—' : formatMoney(item.opportunityAmount)}</span>
                      <span data-label={columns[3]}>{item.ownerName}</span>
                      <div data-label={columns[4]}><Status value={item.result} label={t(`customers.related.${item.result}`)} /></div>
                    </> : <>
                      <span data-record-title>{item.displayNumber}</span>
                      <span data-label={columns[1]}>{item.faultHandling.productLineName}</span>
                      <div data-label={columns[2]}>
                        {level ? <TicketLevelLabel option={level} /> : item.faultHandling.problemLevel.split('_')[0].toUpperCase()}
                      </div>
                      <time data-label={columns[3]} dateTime={item.startDate}>{item.startDate}</time>
                      <div data-label={columns[4]}>
                        <Status value={item.completedAt ? 'completed' : 'active'}
                          label={t(item.completedAt ? 'serviceTickets.completed' : 'serviceTickets.active')} />
                      </div>
                    </>}
                  </Link>
                </li>
              )
            })}
          </RecordList>
        </div>
      )}
      {(phase === 'pending' || (data && data.total > 0)) && (
        <ListFooter px="md" page={page} pageSize={pageSize} total={data?.total ?? 0} pending={!data} onPageChange={setPage}>
          {data && t(projects ? 'customers.related.projects_total' : 'serviceTickets.total', { count: data.total })}
        </ListFooter>
      )}
    </Stack>
  )
}
