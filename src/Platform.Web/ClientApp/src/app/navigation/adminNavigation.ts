import {
  mdiAccountCogOutline,
  mdiAccountGroupOutline,
  mdiAccountKeyOutline,
  mdiAccountStarOutline,
  mdiCogOutline,
  mdiFileDocumentOutline,
  mdiShieldKeyOutline,
  mdiSitemapOutline,
  mdiSync,
} from '@mdi/js'

interface AdminNavPage {
  icon: string
  label: string
  link: string
}

interface AdminNavGroup {
  icon: string
  label: string
  pages: [AdminNavPage, ...AdminNavPage[]]
}

export const adminGroups: [AdminNavGroup, ...AdminNavGroup[]] = [
  {
    icon: mdiAccountGroupOutline,
    label: 'common.tab.admin_organization',
    pages: [
      { icon: mdiAccountCogOutline, label: 'admin.tab.users', link: '/admin/users' },
      { icon: mdiAccountKeyOutline, label: 'admin.tab.roles', link: '/admin/roles' },
      { icon: mdiShieldKeyOutline, label: 'admin.tab.permissions', link: '/admin/permissions' },
      { icon: mdiAccountStarOutline, label: 'admin.tab.performance_groups', link: '/admin/performance-groups' },
    ],
  },
  {
    icon: mdiCogOutline,
    label: 'common.tab.admin_system',
    pages: [
      { icon: mdiFileDocumentOutline, label: 'admin.tab.logs', link: '/admin/logs' },
      { icon: mdiSitemapOutline, label: 'admin.tab.settings', link: '/admin/settings' },
      { icon: mdiSync, label: 'directorySync.title', link: '/admin/directory-sync' },
    ],
  },
]

export const matchesNavPath = (pathname: string, link: string) => pathname === link || pathname.startsWith(`${link}/`)

export const getAdminGroup = (pathname: string) =>
  adminGroups.find((group) => group.pages.some((page) => matchesNavPath(pathname, page.link)))
