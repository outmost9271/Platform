import {
  mdiFileChartOutline,
  mdiFolderOutline,
  mdiHandshakeOutline,
  mdiHomeVariantOutline,
  mdiInformationOutline,
  mdiNoteTextOutline,
} from '@mdi/js'
import { useLocation } from 'react-router'
import { matchesNavPath } from '@Components/admin/adminNavigation'
import { Permission, type PermissionCode, usePermission } from '@Hooks/useUser'

export interface NavbarItem {
  icon: string
  label: string
  link: string
  permission?: PermissionCode
}

// Public destinations in sidebar order. Admin groups have their own navigation.
const publicItems: NavbarItem[] = [
  { icon: mdiHomeVariantOutline, label: 'common.tab.home', link: '/' },
  { icon: mdiNoteTextOutline, label: 'common.tab.post', link: '/posts' },
  { icon: mdiFileChartOutline, label: 'common.tab.reporting', link: '/reports' },
  { icon: mdiHandshakeOutline, label: 'common.tab.customer_management', link: '/customers' },
  { icon: mdiFolderOutline, label: 'common.tab.projects', link: '/projects', permission: Permission.ProjectsAccess },
  { icon: mdiInformationOutline, label: 'common.tab.about', link: '/about' },
]

export function usePublicNavigation() {
  const { pathname } = useLocation()
  const { allows, error } = usePermission()
  return publicItems
    .filter(({ permission }) => !permission || (!error && allows(permission)))
    .map((item) => ({ ...item, isActive: matchesNavPath(pathname, item.link) }))
}
