import { adminGroups } from './adminNavigation'
import { defaultDestination, isPublicPage } from './publicNavigation'

const showcase = '/ui-showcase.html'

// Only restore known site pages. Never forward credentials, arbitrary URLs or another login page.
export function loginDestination(from: string | null) {
  if (!from) return defaultDestination.link
  const path = from.split(/[?#]/, 1)[0]
  if (path === showcase) return from
  const route = path.toLowerCase().replace(/\/+$/, '')
  return isPublicPage(route) || adminGroups.some(({ pages }) => pages.some(({ link }) => link === route))
    ? from : defaultDestination.link
}

export function loginUrl({ pathname, search, hash }: Pick<Location, 'pathname' | 'search' | 'hash'>) {
  const target = loginDestination(pathname + search + hash)
  return target === defaultDestination.link ? '/account/login' : `/account/login?from=${encodeURIComponent(target)}`
}

export function isShowcaseDestination(target: string) {
  return target.split(/[?#]/, 1)[0] === showcase
}
