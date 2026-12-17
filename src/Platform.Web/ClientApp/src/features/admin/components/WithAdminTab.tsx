import { Group, GroupProps, Stack } from '@mantine/core'
import { Icon } from '@mdi/react'
import React, { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { IconTabs } from '@App/layout/IconTabs'
import { adminGroups, getAdminGroup, matchesNavPath } from '@App/navigation/adminNavigation'
import { usePageTitle } from '@App/navigation/usePageTitle'

export interface AdminTabProps extends React.PropsWithChildren {
  head?: React.ReactNode
  headProps?: GroupProps
}

export const WithAdminTab: FC<AdminTabProps> = ({ head, headProps, children }) => {
  const navigate = useNavigate()
  const location = useLocation()

  const { t } = useTranslation()

  const { pages, label } = getAdminGroup(location.pathname) ?? adminGroups[0]
  const activeTab = Math.max(0, pages.findIndex((page) => matchesNavPath(location.pathname, page.link)))

  usePageTitle(t(pages[activeTab].label))

  return (
    <Stack gap="xs" align="center" pt="md">
      <IconTabs
        withIcon
        active={activeTab}
        aria-label={t(label)}
        onTabChange={(_active, link) => navigate(link)}
        tabs={pages.map((page) => ({
          tabKey: page.link,
          label: t(page.label),
          icon: <Icon path={page.icon} size={1} />,
        }))}
      >
        {head && (
          <Group wrap="nowrap" justify="space-between" h="40px" w="100%" {...headProps}>
            {head}
          </Group>
        )}
        {children}
      </IconTabs>
    </Stack>
  )
}
