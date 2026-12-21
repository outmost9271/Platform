import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig, unstable_serialize, useSWRConfig, type State } from 'swr'
import { expect, it } from 'vitest'
import { localCacheProvider } from './Cache'
import { profileKey, sessionFor } from './sessionCache'

it('接口数据只保存在独立的内存缓存中，不在提供器之间共享身份', () => {
  const cache = localCacheProvider()
  cache.set(profileKey, { data: { userId: 'one' } })
  expect(localCacheProvider().get(profileKey)).toBeUndefined()
  expect(cache.get(profileKey)?.data).toEqual({ userId: 'one' })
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
    unstable_serialize(['/api/service-tickets', 'one'])]
  const keep = ['/api/config', '/api/captcha', 'unrelated']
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
