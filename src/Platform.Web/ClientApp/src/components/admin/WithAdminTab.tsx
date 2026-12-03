import { Group, GroupProps, LoadingOverlay, Stack } from '@mantine/core'
import { Icon } from '@mdi/react'
import React, { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { IconTabs } from '@Components/IconTabs'
import { adminGroups, getAdminGroup, matchesNavPath } from '@Components/admin/adminNavigation'
import { DEFAULT_LOADING_OVERLAY } from '@Utils/Shared'
import { usePageTitle } from '@Hooks/usePageTitle'

export interface AdminTabProps extends React.PropsWithChildren {
  head?: React.ReactNode
  isLoading?: boolean
  headProps?: GroupProps
}

export const WithAdminTab: FC<AdminTabProps> = ({ head, headProps, isLoading, children }) => {
  const navigate = useNavigate()
  const location = useLocation()

  const { t } = useTranslation()

  const { pages } = getAdminGroup(location.pathname) ?? adminGroups[0]
  const activeTab = Math.max(0, pages.findIndex((page) => matchesNavPath(location.pathname, page.link)))

  usePageTitle(t(pages[activeTab].label))

  return (
    <Stack gap="xs" align="center" pt="md">
      <IconTabs
        withIcon
        active={activeTab}
        onTabChange={(_active, link) => navigate(link)}
        tabs={pages.map((page) => ({
          tabKey: page.link,
          label: t(page.label),
          icon: <Icon path={page.icon} size={1} />,
        }))}
      />
      {head && (
        <Group wrap="nowrap" justify="space-between" h="40px" w="100%" {...headProps}>
          {head}
        </Group>
      )}
      {children}
      <LoadingOverlay visible={isLoading ?? false} overlayProps={DEFAULT_LOADING_OVERLAY} />
    </Stack>
  )
}
