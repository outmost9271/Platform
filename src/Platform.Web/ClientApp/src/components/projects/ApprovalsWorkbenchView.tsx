import {
  Alert,
  Anchor,
  Button,
  Group,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { mdiClipboardCheckOutline, mdiCogOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Components/Empty'
import { ListFooter } from '@Components/ui/ListFooter'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import adminTable from '@Styles/AdminListTable.module.css'
import classes from '@Styles/Projects.module.css'
import responsive from '@Styles/ResponsiveTable.module.css'
import { readPhase } from '@Utils/readPhase'
import { ApprovalReviewPanel } from './ApprovalReviewPanel'
import { PendingApprovalBadge, QuoteStatusBadge } from './ProjectBadges'
import { ProjectRowsPending } from './ProjectsShell'
import {
  type ApprovalRow,
  formatDateTime,
  formatMoney,
  isForbiddenError,
  isUnauthorizedError,
  loadProjectsData,
  type PagedResponse,
  type ProjectMetadata,
  projectsBaseUrl,
  projectsPageSize,
  resolveUserName,
} from './projectApi'

const lastPage = (total: number) => Math.max(1, Math.ceil(total / projectsPageSize))

export function ApprovalsWorkbenchView({ metadata }: { metadata: ProjectMetadata }) {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const handled = searchParams.get('handled') === 'true'
  const reviewId = searchParams.get('review')
  const revParam = searchParams.get('rev')
  const [page, setPage] = useState(1)

  // Resume the list query on every return from a review, even after a decision in another session.
  const url = metadata.canApprove && !reviewId
    ? `${projectsBaseUrl}/approvals?handled=${handled ? 'true' : 'false'}&page=${page}`
    : null

  const { data: result, error, isValidating, mutate } = useSWR(url, loadProjectsData<PagedResponse<ApprovalRow>>, {
    // Never use another page or tab's total. A quick return to a cached page must fetch the new count too.
    keepPreviousData: false,
    dedupingInterval: 0,
    refreshInterval: 0,
    onSuccess: ({ total }) => {
      if (page > lastPage(total)) setPage(lastPage(total))
    },
  })
  // An out-of-range slice belongs to the correction, not to the eventual last page.
  const data = result && page <= lastPage(result.total) && !isUnauthorizedError(error) && !isForbiddenError(error)
    ? result
    : undefined
  const empty = data?.total === 0 && data.items.length === 0
  const missingRows = data && !empty && data.items.length === 0
  const phase = readPhase({ enabled: Boolean(url), hasData: Boolean(data), empty, error, validating: isValidating })

  if (!metadata.canApprove) {
    return (
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={2}>{t('projects.approvals.title')}</Title>
          <Button
            component={Link}
            to="/projects/settings"
            variant="default"
            size="xs"
            leftSection={<Icon path={mdiCogOutline} size={0.8} aria-hidden="true" />}
          >
            {t('projects.approvals.settings_view_btn')}
          </Button>
        </Group>
        <Alert color="orange" role="alert">
          <Text size="sm">{t('projects.common.no_approve_permission')}</Text>
        </Alert>
      </Stack>
    )
  }

  const closeReview = () => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('review')
      next.delete('rev')
      return next
    })
  }

  if (reviewId) {
    const rev = revParam === null ? null : Number(revParam)
    return (
      <ApprovalReviewPanel
        key={reviewId}
        projectId={reviewId}
        revision={rev}
        metadata={metadata}
        backLabel={t('projects.common.back_to_approvals')}
        onBack={closeReview}
      />
    )
  }

  const openReview = (projectId: string, revision: number) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.set('review', projectId)
      next.set('rev', String(revision))
      return next
    })
  }

  const switchHandled = (nextHandled: boolean) => {
    setPage(1)
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (nextHandled) next.set('handled', 'true')
      else next.delete('handled')
      next.delete('review')
      next.delete('rev')
      return next
    })
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Title order={2}>{t('projects.approvals.title')}</Title>
          <Text size="sm" c="dimmed">
            {t('projects.approvals.subtitle')}
          </Text>
        </Stack>

        <Button
          component={Link}
          to="/projects/settings"
          variant="default"
          leftSection={<Icon path={mdiCogOutline} size={0.85} aria-hidden="true" />}
        >
          {t(metadata.isAdmin ? 'projects.approvals.settings_btn' : 'projects.approvals.settings_view_btn')}
        </Button>
      </Group>

      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <SegmentedControl
          classNames={{ root: classes.toolbarSegments, label: classes.segmentLabel }}
          value={handled ? 'handled' : 'pending'}
          onChange={(val) => switchHandled(val === 'handled')}
          data={[
            { value: 'pending', label: t('projects.approvals.tab_pending') },
            { value: 'handled', label: t('projects.approvals.tab_handled') },
          ]}
        />

        <RefreshButton
          label={t('projects.common.refresh')}
          loading={isValidating && Boolean(result)}
          onClick={() => void mutate().catch(() => {})}
        />
      </Group>

      {(error || missingRows) && (
        <RetryNotice
          loading={isValidating}
          onRetry={() => void mutate().catch(() => {})}
          retryLabel={t('projects.common.retry')}
        >
          {t('projects.common.load_error')}
        </RetryNotice>
      )}

      {phase === 'pending' ? (
        <ProjectRowsPending />
      ) : data ? (
        data.total > 0 && data.items.length > 0 ? (
          <Stack gap="sm">
            <div className={responsive.wide}>
              <Table
                className={adminTable.table}
                verticalSpacing="sm"
                horizontalSpacing="md"
                withTableBorder={false}
                withColumnBorders={false}
                withRowBorders={false}
                striped
                highlightOnHover
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('projects.approvals.col_project')}</Table.Th>
                    <Table.Th>{t('projects.approvals.col_customer')}</Table.Th>
                    <Table.Th ta="right">{t('projects.approvals.col_total')}</Table.Th>
                    <Table.Th>{t('projects.approvals.col_submitter')}</Table.Th>
                    <Table.Th>{t('projects.approvals.col_step')}</Table.Th>
                    <Table.Th>{t('projects.approvals.col_time')}</Table.Th>
                    <Table.Th ta="right">{t('projects.approvals.col_actions')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody className={classes.approvalRows}>
                  {data.items.map((row) => {
                    const myStepIdx = handled
                      ? row.quote.steps.findIndex((s) => s.userId === metadata.userId && s.decidedAt != null)
                      : row.quote.steps.findIndex((s) => s.userId === metadata.userId && s.status === 'pending')
                    const myStep = myStepIdx >= 0 ? row.quote.steps[myStepIdx] : undefined

                    return (
                      <Table.Tr key={`${row.id}-r${row.quote.revision}`}>
                        <Table.Td>
                          <Stack gap={2}>
                            <Anchor
                              component="button"
                              type="button"
                              ta="left"
                              className={responsive.primary}
                              fw={600}
                              size="sm"
                              c="inherit"
                              onClick={() => openReview(row.id, row.quote.revision)}
                            >
                              {row.name}
                            </Anchor>
                            <Text size="xs" ff="monospace" c="dimmed">
                              {row.code}-R{row.quote.revision}
                            </Text>
                          </Stack>
                        </Table.Td>
                        <Table.Td data-label={t('projects.approvals.col_customer')}>
                          <Text size="sm">{row.quote.customerName || '—'}</Text>
                        </Table.Td>
                        <Table.Td ta="right" data-label={t('projects.approvals.col_total')}>
                          <Text size="sm" fw={600} ff="monospace">
                            {formatMoney(row.quote.total)}
                          </Text>
                        </Table.Td>
                        <Table.Td data-label={t('projects.approvals.col_submitter')}>
                          <Text size="sm">{resolveUserName(metadata.users, row.quote.submittedBy)}</Text>
                        </Table.Td>
                        <Table.Td>
                          <Group gap={6} wrap="wrap">
                            {myStep && (
                              <Text size="xs" fw={500}>
                                {t('projects.approvals.step_label', { num: myStepIdx + 1, label: myStep.label })}
                              </Text>
                            )}
                            {!handled ? (
                              <PendingApprovalBadge />
                            ) : (
                              <>
                                {(myStep?.status === 'approved' || myStep?.status === 'rejected') && (
                                  <Text size="xs">{t(`projects.approvals.my_decision.${myStep.status}`)}</Text>
                                )}
                                <QuoteStatusBadge status={row.quote.status} showScope />
                              </>
                            )}
                          </Group>
                        </Table.Td>
                        <Table.Td data-label={t('projects.approvals.col_time')}>
                          <Text size="xs" ff="monospace" c="dimmed">
                            {formatDateTime(row.quote.submittedAt)}
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right" className={responsive.action}>
                          <Button
                            type="button"
                            size="xs"
                            variant={handled ? 'default' : 'filled'}
                            onClick={() => openReview(row.id, row.quote.revision)}
                          >
                            {t(handled ? 'projects.approvals.action_view' : 'projects.approvals.action_approve')}
                          </Button>
                        </Table.Td>
                      </Table.Tr>
                    )
                  })}
                </Table.Tbody>
              </Table>
            </div>

            <ListFooter
              appearance="compact"
              total={data.total}
              page={page}
              pageSize={projectsPageSize}
              onPageChange={setPage}
            >
              {t(handled ? 'projects.approvals.total_handled' : 'projects.approvals.total_pending', {
                count: data.total,
              })}
            </ListFooter>
          </Stack>
        ) : empty ? (
          <Empty
            appearance="panel"
            mdiPath={mdiClipboardCheckOutline}
            description={t(handled ? 'projects.approvals.empty_handled' : 'projects.approvals.empty_pending')}
          />
        ) : null
      ) : null}
    </Stack>
  )
}
