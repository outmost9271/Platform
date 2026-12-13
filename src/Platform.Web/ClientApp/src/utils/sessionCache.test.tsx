import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig, unstable_serialize, useSWRConfig, type State } from 'swr'
import { expect, it } from 'vitest'
import { publicPostEntries } from './Cache'
import { profileKey, sessionFor } from './sessionCache'

it('旧快照和新落盘都只允许公共文章数据，不包含请求错误或验证码', () => {
  const entries: [string, State][] = [
    ['/api/posts/latest', { data: [], error: { request: 'private' } }],
    ['/api/posts/abcd1234', { data: { title: '公开' } }],
    [profileKey, { data: { userId: 'one' } }],
    ['/api/config', { data: {} }],
    ['/api/captcha', { data: {} }],
    ['/api/captcha/powchallenge', { data: {} }],
    ['/api/customers?page=1', { data: {} }],
    [unstable_serialize(['/api/reports', 'one']), { data: {} }],
  ]
  expect(publicPostEntries(entries)).toEqual([
    ['/api/posts/latest', { data: [] }],
    ['/api/posts/abcd1234', { data: { title: '公开' } }],
  ])
})

it('在真实自定义提供器上退出工作区，拒绝旧写回且保留公共数据和其他缓存', async () => {
  const cache = new Map<string, State>()
  let root!: ReturnType<typeof useSWRConfig>
  let workspace!: typeof root
  function ReadConfig({ nested = false }) {
    const config = useSWRConfig()
    if (nested) {
      workspace = config
      return null
    }
    root = config
    const session = sessionFor(config.cache, config.mutate)
    return <SWRConfig value={session.workspace(session.generation)}><ReadConfig nested /></SWRConfig>
  }
  renderToStaticMarkup(<SWRConfig value={{ provider: () => cache }}><ReadConfig /></SWRConfig>)
  expect(workspace.cache).toBe(cache)
  const keys = ['/api/customers?page=1', '/api/passkey#one', '/api/product-lines', '/api/service-tickets',
    '/api/sales-projects/metadata', unstable_serialize(['/api/admin/users', { skip: 0 }]),
    unstable_serialize(['/api/reports', 'one'])]
  const keep = ['/api/config', '/api/captcha', '/api/posts/latest', 'unrelated']
  for (const key of [...keys, ...keep, profileKey]) await workspace.mutate(key, 'one', false)
  const old = Promise.withResolvers<string>()
  const late = workspace.mutate(keys[0], old.promise, false)
  const session = sessionFor(workspace.cache, workspace.mutate)
  session.retire()
  await session.clearProfile()
  expect(workspace.isPaused()).toBe(true)
  for (const key of [...keys, profileKey]) expect(cache.get(key)?.data).toBeUndefined()
  for (const key of keep) expect(cache.get(key)?.data).toBe('one')
  await root.mutate(keys[0], 'two', false)
  old.resolve('old')
  await late
  await workspace.mutate(keys[0], 'old', false)
  expect(cache.get(keys[0])?.data).toBe('two')
})
