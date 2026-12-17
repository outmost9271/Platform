import { Icon } from '@mdi/react'
import type { FC, PropsWithChildren } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { adminGroups, getAdminGroup, matchesNavPath } from '@App/navigation/adminNavigation'
import { usePageTitle } from '@App/navigation/usePageTitle'

export const WithAdminTab: FC<PropsWithChildren> = ({ children }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const { t } = useTranslation()

  const { pages, label } = getAdminGroup(location.pathname) ?? adminGroups[0]
  const activeTab = Math.max(0, pages.findIndex((page) => matchesNavPath(location.pathname, page.link)))
  const tabs = pages.map((page) => ({
    tabKey: page.link,
    label: t(page.label),
    icon: <Icon path={page.icon} size={0.85} />,
  }))
  usePageTitle(tabs[activeTab].label)

  return (
    <WorkspacePage
      title={t(label)}
      navigation={{ tabs, active: activeTab, onTabChange: (_, link) => navigate(link) }}
    >
      {children}
    </WorkspacePage>
  )
}
