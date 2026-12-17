import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig, unstable_serialize, useSWRConfig, type State } from 'swr'
import { expect, it, vi } from 'vitest'
import { localCacheProvider } from '@Utils/Cache'
import { profileKey, sessionFor } from './sessionCache'

it('只清理旧接口快照，新建的缓存不恢复用户数据', () => {
  const removeItem = vi.fn()
  const deleteDatabase = vi.fn()
  vi.stubGlobal('localStorage', { removeItem })
  vi.stubGlobal('indexedDB', { deleteDatabase })
  try {
    const cache = localCacheProvider()
    expect(removeItem).toHaveBeenCalledExactlyOnceWith('platform-cache')
    expect(deleteDatabase).toHaveBeenCalledExactlyOnceWith('platform-cache')
    cache.set(profileKey, { data: { userId: 'one' } })
    expect(localCacheProvider().get(profileKey)).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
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
