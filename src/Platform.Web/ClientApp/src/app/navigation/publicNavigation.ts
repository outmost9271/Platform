import { mdiAccountNetworkOutline, mdiBullhornOutline, mdiFileChartOutline, mdiFolderOutline, mdiHandshakeOutline } from '@mdi/js'
import { useLocation } from 'react-router'
import { matchesNavPath } from '@App/navigation/adminNavigation'
import type { PermissionCode, usePermission } from '@App/session/useUser'

export interface NavbarItem {
  icon: string
  label: string
  link: string
  permission?: PermissionCode
}

export const defaultDestination = { icon: mdiFileChartOutline, label: 'common.tab.reporting', link: '/reports' }

// Public destinations in sidebar order. Admin groups have their own navigation.
const publicItems: NavbarItem[] = [
  defaultDestination,
  { icon: mdiHandshakeOutline, label: 'common.tab.customer_management', link: '/customers' },
  { icon: mdiAccountNetworkOutline, label: 'common.tab.channels', link: '/channels', permission: 'channels.access' },
  { icon: mdiFolderOutline, label: 'common.tab.projects', link: '/projects', permission: 'projects.access' },
  { icon: mdiBullhornOutline, label: 'common.tab.marketing', link: '/marketing' },
]

// The removed plans page would otherwise match the dynamic project detail route.
export const isRetiredProjectPath = (pathname: string) => /^\/projects\/plans\/*$/i.test(pathname)

export const isPublicPage = (pathname: string) =>
  pathname === '/account/profile' || (!isRetiredProjectPath(pathname) && publicItems.some(({ link }) => matchesNavPath(pathname, link)))

export function usePublicNavigation({ allows, status }: ReturnType<typeof usePermission>) {
  const { pathname } = useLocation()
  const unresolved = status === 'pending' || status === 'unavailable'
  return publicItems
    .filter(({ permission }) => !permission || unresolved || allows(permission))
    .map((item) => ({
      ...item,
      placeholder: unresolved && Boolean(item.permission),
      isActive: !isRetiredProjectPath(pathname) && matchesNavPath(pathname, item.link),
    }))
}
