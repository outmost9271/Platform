import type { PropsWithChildren } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { getPartnerPage, partnerDestination, partnerPages } from '@App/navigation/publicNavigation'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePermission } from '@App/session/useUser'
import { WorkspacePage } from './WorkspacePage'

export function PartnerWorkspace({ children, denied = false }: PropsWithChildren<{ denied?: boolean }>) {
  const { t } = useTranslation()
  const { allows } = usePermission()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const current = getPartnerPage(pathname)
  usePageTitle(t(current?.label ?? partnerDestination.label))

  const pages = partnerPages.filter((page) => {
    if (denied && page === current) return false
    return !page.permission || allows(page.permission)
  })
  const active = pages.findIndex((page) => page === current)

  return (
    <WorkspacePage
      title={t(partnerDestination.label)}
      navigation={pages.length > 1 ? {
        tabs: pages.map(({ link, label, icon }) => ({ tabKey: link, label: t(label), icon })),
        active: active < 0 ? null : active,
        onTabChange: (_, link) => { if (link !== current?.link) void navigate(link) },
      } : undefined}
    >
      {children}
    </WorkspacePage>
  )
}
