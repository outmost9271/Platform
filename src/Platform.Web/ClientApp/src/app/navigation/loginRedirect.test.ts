import { expect, it } from 'vitest'
import { isShowcaseDestination, loginDestination, loginUrl } from './loginRedirect'

it('根路径进入登录页，登录后默认进入汇报', () => {
  expect(loginUrl({ pathname: '/', search: '', hash: '' })).toBe('/account/login')
  expect(loginDestination(null)).toBe('/reports')
})

it.each(['/reports', '/account/profile', '/admin/permissions', '/customers', '/ui-showcase.html',
  '/reports/service-tickets/01900000-0000-7000-8000-000000000021'])('登录后恢复站内目标 %s 的原始参数和锚点', (pathname) => {
  const search = '?section=service-tickets&query=a%26b%2Bc'
  const hash = '#detail'
  const login = new URL(loginUrl({ pathname, search, hash }), 'https://site.invalid')
  expect(login.pathname).toBe('/account/login')
  const target = loginDestination(login.searchParams.get('from'))
  expect(target).toBe(pathname + search + hash)
  expect(isShowcaseDestination(target)).toBe(pathname === '/ui-showcase.html')
})

it.each(['https://other.invalid/', '//other.invalid/', '/\\other.invalid', '/account/login?from=/projects',
  '/account/reset?token=test', '/api/config', '/ui-showcase.html/../admin', '/unknown'])('不回跳到不受信任或无效的地址 %s', (from) => {
  expect(loginDestination(from)).toBe('/reports')
})
