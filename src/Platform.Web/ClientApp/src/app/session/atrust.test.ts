import { expect, it } from 'vitest'
import { Role } from '@Api'
import { sessionAccess } from './access'
import { aTrustChange, isLocalApi, readATrustView } from './atrust'

const first = '0123456789abcdef0123456789abcdef'
const next = 'a'.repeat(32)

const builtIn = { userId: 'one', role: Role.Admin, isBuiltInAdministrator: true, canManageATrustBindings: true }
const self = { id: builtIn.userId, role: Role.Admin, isBuiltInAdministrator: true }
const member = { id: 'two', role: Role.User, active: false }

it('内置管理员仅能为本人这一管理员账号管理绑定，须同时确认开关、身份、编号和目标角色', () => {
  const { aTrustBindingTarget } = sessionAccess(builtIn)
  expect(aTrustBindingTarget(self)).toBe(self.id)
  for (const target of [undefined, { ...self, id: null }, { ...self, id: 'another' },
    { ...self, role: Role.User }, { ...self, isBuiltInAdministrator: false }, { ...member, id: self.id }]) {
    expect(aTrustBindingTarget(target)).toBeUndefined()
  }
  for (const actor of [undefined, { ...builtIn, userId: '' }, { ...builtIn, role: Role.User },
    { ...builtIn, canManageATrustBindings: false }, { ...builtIn, isBuiltInAdministrator: false }]) {
    expect(sessionAccess(actor).aTrustBindingTarget(self)).toBeUndefined()
  }
})

it('内网管理员仍可预绑停用的普通用户，但不能代管内置管理员或绑定其他管理员', () => {
  const admin = { ...builtIn, userId: 'other', isBuiltInAdministrator: false }
  for (const actor of [admin, builtIn]) {
    const { aTrustBindingTarget } = sessionAccess(actor)
    expect(aTrustBindingTarget(member)).toBe(member.id)
    expect(aTrustBindingTarget({ ...member, active: true })).toBe(member.id)
    expect(aTrustBindingTarget({ ...member, isBuiltInAdministrator: true })).toBeUndefined()
    expect(aTrustBindingTarget({ id: admin.userId, role: Role.Admin })).toBeUndefined()
  }
  expect(sessionAccess(admin).aTrustBindingTarget(self)).toBeUndefined()
  const disabled = sessionAccess({ ...admin, canManageATrustBindings: false })
  expect(disabled.allowsPageRole(Role.Admin)).toBe(true)
  expect(disabled.aTrustBindingTarget(member)).toBeUndefined()
})

it('零信任资料或页面标记均关闭后台、本地账号和所有绑定入口，不降级管理员业务权限', () => {
  for (const access of [
    sessionAccess({ ...builtIn, aTrustLogin: true }), sessionAccess(builtIn, first), sessionAccess(builtIn, 'anonymous'),
  ]) {
    expect(access.role).toBe(Role.Admin)
    expect(access.allowsPageRole(Role.Admin)).toBe(false)
    expect(access.allowsPageRole(Role.User)).toBe(true)
    expect(access.allows('projects.access')).toBe(true)
    expect(access.allows('projects.approve')).toBe(true)
    expect(access.localAccount).toBe(false)
    expect(access.localAdminId).toBeUndefined()
    expect(access.aTrustBindingTarget(self)).toBeUndefined()
    expect(access.aTrustBindingTarget(member)).toBeUndefined()
  }
  const local = sessionAccess(builtIn)
  expect(local).toMatchObject({ localAccount: true, localAdminId: builtIn.userId })
  expect(local.allowsPageRole(Role.Admin)).toBe(true)
  const standard = sessionAccess({ userId: member.id, role: Role.User, aTrustLogin: true, permissions: ['projects.access'] })
  expect(standard.allowsPageRole(Role.Admin)).toBe(false)
  expect(standard.allows('projects.access')).toBe(true)
  expect(standard.allows('projects.approve')).toBe(false)
  expect(standard.localAccount).toBe(false)
})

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
