import { expect, it } from 'vitest'
import { aTrustChange, isLocalApi, readATrustView } from './atrust'

const first = '0123456789abcdef0123456789abcdef'
const next = 'a'.repeat(32)

it('仅无标记时使用内网登录，非法标记不成为请求头也不回落到密码页', () => {
  expect(readATrustView(null)).toBeUndefined()
  expect(readATrustView({ content: first })).toBe(first)
  for (const content of ['anonymous', '', first.toUpperCase(), first + '0', 'not-a-version']) {
    expect(readATrustView({ content })).toBe('anonymous')
  }
})

it('按最终请求地址识别同源 API，不向相似前缀、外站及其他端口发送显示版本', () => {
  const origin = 'https://platform.test'
  const local = (url: string) => isLocalApi(url, `${origin}/reports`, origin)
  for (const url of ['/api', '/api/Account/LogOut', 'api/list?q=1', `${origin}/API/search`, '//platform.test/api/profile']) {
    expect(local(url)).toBe(true)
  }
  for (const url of ['/api-other', '/api/../static', '/sso/atrust/session', '//other.test/api', 'https://platform.test:8443/api', 'http://platform.test/api']) {
    expect(local(url)).toBe(false)
  }
})

it('跨页只通知失效，同版本、无效消息及旧账号迟到的退出不影响新身份', () => {
  expect(aTrustChange(first, next)).toBe('changed')
  expect(aTrustChange('anonymous', next)).toBe('changed')
  expect(aTrustChange(first, { logout: first })).toBe('logout')
  expect(aTrustChange(first, { logout: 'anonymous' })).toBe('logout')
  for (const message of [next, { logout: first }, 'anonymous', null, {}, { logout: 'invalid' }]) {
    expect(aTrustChange(next, message)).toBeUndefined()
  }
})
