import type { Location } from 'react-router'
import { clearListReturns } from '@Hooks/useListReturn'
import { adminGroups, getAdminGroup, matchesNavPath } from './adminNavigation'

const storageKey = 'platform-navigation-history'

interface NavigationHistory {
  userId: string
  publicPage?: string
  adminPage?: string
  groups: Record<string, string>
}

let inMemory: NavigationHistory | undefined

const pathnameOf = (page: string) => page.split(/[?#]/, 1)[0]
const isPublicPage = (pathname: string) =>
  pathname === '/' ||
  ['/posts', '/reports', '/customers', '/projects', '/marketing', '/about', '/account/profile'].some((path) =>
    matchesNavPath(pathname, path)
  )

function getHistory(userId: string): NavigationHistory {
  let history = inMemory
  try {
    history = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
  } catch {
    // Keep navigation working in browsers that block storage.
  }
  return history?.userId === userId ? history : { userId, groups: {} }
}

export function clearNavigationHistory() {
  clearListReturns()
  inMemory = undefined
  try {
    sessionStorage.removeItem(storageKey)
  } catch {
    // The in-memory fallback is already cleared.
  }
}

export function rememberNavigation(userId: string, { pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  const group = getAdminGroup(pathname)
  if (!group && !isPublicPage(pathname)) return

  const history = getHistory(userId)
  const page = `${pathname}${search}${hash}`
  if (group) {
    history.adminPage = page
    history.groups = { ...history.groups, [group.label]: page }
  } else {
    history.publicPage = page
  }
  inMemory = history
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(history))
  } catch {
    // The in-memory fallback still covers this tab until reload.
  }
}

export function getModeDestination(userId: string, enteringAdmin: boolean) {
  const history = getHistory(userId)
  if (enteringAdmin) {
    const page = history.adminPage
    return typeof page === 'string' && getAdminGroup(pathnameOf(page)) ? page : adminGroups[0].pages[0].link
  }
  const page = history.publicPage
  return typeof page === 'string' && isPublicPage(pathnameOf(page)) ? page : '/'
}

export function getGroupDestination(userId: string, group: (typeof adminGroups)[number]) {
  const page = getHistory(userId).groups?.[group.label]
  return typeof page === 'string' && getAdminGroup(pathnameOf(page)) === group ? page : group.pages[0].link
}
