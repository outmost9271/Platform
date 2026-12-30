import {
  mdiAccountNetworkOutline, mdiBullhornOutline, mdiClipboardCheckOutline, mdiFileChartOutline, mdiFolderOutline, mdiHandshakeOutline, mdiOfficeBuildingOutline,
  mdiReceiptTextOutline, mdiTruckOutline,
} from '@mdi/js'
import { useLocation } from 'react-router'
import { isUuid } from '@Shared/utils/uuid'
import type { PermissionCode, usePermission } from '@App/session/useUser'

export interface NavbarItem {
  icon: string
  label: string
  link: string
  permission?: PermissionCode
}

export const defaultDestination = { icon: mdiFileChartOutline, label: 'common.tab.reporting', link: '/reports' }

export const partnerPages: [NavbarItem, ...NavbarItem[]] = [
  { icon: mdiHandshakeOutline, label: 'common.tab.customers', link: '/customers' },
  { icon: mdiAccountNetworkOutline, label: 'common.tab.channels', link: '/channels', permission: 'channels.access' },
  { icon: mdiTruckOutline, label: 'common.tab.suppliers', link: '/suppliers', permission: 'suppliers.access' },
]
export const partnerDestination = { icon: mdiOfficeBuildingOutline, label: 'common.tab.partners', link: partnerPages[0].link }

export function getPartnerPage(pathname: string) {
  const path = pathname.replace(/\/+$/, '')
  return partnerPages.find((page) => page.link === path)
}

// Public destinations in sidebar order. Admin groups have their own navigation.
const publicItems: NavbarItem[] = [
  { icon: mdiBullhornOutline, label: 'common.tab.marketing', link: '/marketing' },
  { icon: mdiFolderOutline, label: 'common.tab.projects', link: '/projects', permission: 'projects.access' },
  { icon: mdiReceiptTextOutline, label: 'common.tab.sales_orders', link: '/sales-orders', permission: 'salesOrders.access' },
  defaultDestination,
  { icon: mdiClipboardCheckOutline, label: 'common.tab.performance', link: '/performance', permission: 'performance.access' },
  partnerDestination,
]

// Only real workspace routes may be restored from this tab's navigation history.
function matchesPublicPage(pathname: string, link: string) {
  if (link === partnerDestination.link) return !!getPartnerPage(pathname)
  const path = pathname.replace(/\/+$/, '')
  if (path === link) return true
  if (link === '/projects' && path.startsWith('/projects/')) {
    const page = path.slice('/projects/'.length)
    return ['new', 'approvals', 'settings'].includes(page) || isUuid(page)
  }
  return link === '/reports' && path.startsWith('/reports/service-tickets/') && isUuid(path.slice('/reports/service-tickets/'.length))
}

export const isPublicPage = (pathname: string) =>
  pathname === '/account/profile' || publicItems.some(({ link }) => matchesPublicPage(pathname, link))

export function usePublicNavigation({ allows, status }: ReturnType<typeof usePermission>) {
  const { pathname } = useLocation()
  const unresolved = status === 'pending' || status === 'unavailable'
  return publicItems
    .filter(({ permission }) => !permission || unresolved || allows(permission))
    .map((item) => ({
      ...item,
      placeholder: unresolved && Boolean(item.permission),
      isActive: matchesPublicPage(pathname, item.link),
    }))
}
