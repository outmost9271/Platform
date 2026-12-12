import { Alert, Anchor, Skeleton, Stack, Text } from '@mantine/core'
import { mdiAccountMultiplePlusOutline, mdiClipboardCheckOutline, mdiFolderOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import useSWR from 'swr'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { RetryNotice } from '@Components/ui/RetryNotice'
import {
  isForbiddenError,
  isUnauthorizedError,
  loadProjectsData,
  type ProjectMetadata,
  projectsBaseUrl,
} from './projectApi'

export type ProjectsTabKey = 'projects' | 'leads' | 'approvals'

export function ProjectsShell({
  activeTab,
  children,
}: {
  activeTab: ProjectsTabKey
  children: (metadata: ProjectMetadata, refreshMetadata: () => Promise<ProjectMetadata | undefined>) => ReactNode
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    `${projectsBaseUrl}/metadata`,
    loadProjectsData<ProjectMetadata>,
    {
      refreshInterval: 0,
      shouldRetryOnError: false,
    }
  )

  const tabs = [
    {
      tabKey: 'projects',
      label: t('projects.tabs.projects'),
      icon: <Icon path={mdiFolderOutline} size={1} aria-hidden="true" />,
      to: '/projects',
    },
    {
      tabKey: 'leads',
      label: t('projects.tabs.leads'),
      icon: <Icon path={mdiAccountMultiplePlusOutline} size={1} aria-hidden="true" />,
      to: '/projects/leads',
    },
    ...(data?.canApprove
      ? [
          {
            tabKey: 'approvals',
            label: t('projects.tabs.approvals'),
            icon: <Icon path={mdiClipboardCheckOutline} size={1} aria-hidden="true" />,
            to: '/projects/approvals',
          },
        ]
      : []),
  ]

  const activeIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.tabKey === activeTab)
  )

  const loginRequired = isUnauthorizedError(error)
  const forbidden = isForbiddenError(error)
  const loginFrom = encodeURIComponent(`${location.pathname}${location.search}`)

  return (
    <WithNavBar width="92%">
      <Stack pt="md" pb="xl" gap="md">
        <IconTabs
          withIcon
          active={activeIndex}
          aria-label={t('projects.title')}
          style={{ justifyContent: 'flex-end' }}
          tabs={tabs.map(({ tabKey, label, icon }) => ({ tabKey, label, icon }))}
          onTabChange={(_, key) => {
            const target = tabs.find((item) => item.tabKey === key)
            if (target) void navigate(target.to)
          }}
        >
          {isLoading && !data && (
            <Stack gap="sm" aria-busy="true" role="status">
              <Skeleton height={36} width="35%" />
              <Skeleton height={44} />
              <Skeleton height={220} />
            </Stack>
          )}

          {error &&
            !data &&
            (loginRequired ? (
              <Alert color="gray" role="alert">
                <Anchor component={Link} to={`/account/login?from=${loginFrom}`}>
                  {t('projects.common.login_required')}
                </Anchor>
              </Alert>
            ) : forbidden ? (
              <Alert color="orange" role="alert">
                <Text size="sm">{t('projects.common.no_permission')}</Text>
              </Alert>
            ) : (
              <RetryNotice
                loading={isValidating}
                onRetry={() => void mutate().catch(() => {})}
                retryLabel={t('projects.common.retry')}
              >
                {t('projects.common.load_error')}
              </RetryNotice>
            ))}

          {data && children(data, () => mutate().catch(() => undefined))}
        </IconTabs>
      </Stack>
    </WithNavBar>
  )
}
