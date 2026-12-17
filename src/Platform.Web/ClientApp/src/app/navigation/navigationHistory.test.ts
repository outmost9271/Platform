import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminGroups } from './adminNavigation'
import { clearNavigationHistory, getGroupDestination, getModeDestination, rememberNavigation } from './navigationHistory'

const owner = 'admin-a'

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
})

afterEach(() => {
  clearNavigationHistory()
  vi.unstubAllGlobals()
})

describe('navigation history', () => {
  it('keeps separate destinations for the public area and each admin group', () => {
    rememberNavigation(owner, { pathname: '/projects/example', search: '?page=2', hash: '#quotes' })
    rememberNavigation(owner, { pathname: '/admin/permissions', search: '', hash: '' })
    rememberNavigation(owner, { pathname: '/admin/settings', search: '?tab=mail', hash: '' })

    expect(getModeDestination(owner, false)).toBe('/projects/example?page=2#quotes')
    expect(getModeDestination(owner, true)).toBe('/admin/settings?tab=mail')
    expect(getGroupDestination(owner, adminGroups[0])).toBe('/admin/permissions')
    expect(getGroupDestination(owner, adminGroups[1])).toBe('/admin/settings?tab=mail')
  })

  it.each(['/customers', '/channels', '/projects/leads'])('从管理模式回到业务模块 %s', (pathname) => {
    rememberNavigation(owner, { pathname, search: '?page=2', hash: '' })
    rememberNavigation(owner, { pathname: '/admin/users', search: '', hash: '' })
    expect(getModeDestination(owner, false)).toBe(`${pathname}?page=2`)
  })

  it.each([
    ['/reports', '?tab=weekly'],
    ['/marketing', '?tab=weekly-monthly'],
  ])('退出管理模式时恢复 %s 的选中标签', (pathname, search) => {
    rememberNavigation(owner, { pathname, search, hash: '' })
    rememberNavigation(owner, { pathname: '/admin/users', search: '', hash: '' })

    expect(getModeDestination(owner, false)).toBe(`${pathname}${search}`)
  })

  it.each(['/', '/about', '/posts/example/edit', '/projects/plans', '/projects/plans/'])('旧地址 %s 不再作为退出管理模式的目标', (publicPage) => {
    sessionStorage.setItem('platform-navigation-history', JSON.stringify({ userId: owner, publicPage, groups: {} }))
    expect(getModeDestination(owner, false)).toBe('/reports')
    rememberNavigation(owner, { pathname: '/customers', search: '', hash: '' })
    rememberNavigation(owner, { pathname: publicPage, search: '', hash: '' })
    expect(getModeDestination(owner, false)).toBe('/customers')
  })

  it('does not remember auth pages or reuse the history for another user', () => {
    rememberNavigation(owner, { pathname: '/admin/settings', search: '', hash: '' })
    rememberNavigation(owner, { pathname: '/account/login', search: '?from=/admin/settings', hash: '' })

    expect(getModeDestination(owner, false)).toBe('/reports')
    expect(getModeDestination('admin-b', true)).toBe('/admin/users')

    clearNavigationHistory()
    expect(getModeDestination(owner, true)).toBe('/admin/users')
    expect(getGroupDestination(owner, adminGroups[1])).toBe('/admin/logs')
  })
})
