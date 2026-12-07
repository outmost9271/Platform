import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchContributors } from '../../plugins/vite-fetch-contributors'

const contributor = { login: 'tester', html_url: 'https://github.com/tester', avatar_url: 'avatar', contributions: 1 }

const start = async (plugin: ReturnType<typeof fetchContributors>) => {
  const hook = plugin.buildStart
  if (typeof hook !== 'function') throw new Error('Expected buildStart hook')
  await hook.call({} as never, {} as never)
}

const load = async (plugin: ReturnType<typeof fetchContributors>) => {
  const hook = plugin.load
  if (typeof hook !== 'function') throw new Error('Expected load hook')
  return hook.call({} as never, 'virtual:contributors', {} as never)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('contributor build plugin', () => {
  it('uses the renamed repository and keeps credentials out of generated data', async () => {
    vi.stubEnv('GH_TOKEN', 'build-only-token')
    const request = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => [contributor, { ...contributor, login: 'a-bot' }] })
    vi.stubGlobal('fetch', request)
    const plugin = fetchContributors()
    await start(plugin)
    expect(request).toHaveBeenCalledWith(
      'https://api.github.com/repos/outmost9271/Platform/contributors',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer build-only-token' }),
        signal: expect.any(AbortSignal),
      })
    )
    const module = await load(plugin)
    expect(module).toContain('tester')
    expect(module).not.toContain('a-bot')
    expect(module).not.toContain('build-only-token')
  })

  it('supports GITHUB_TOKEN and isolates data between plugin instances', async () => {
    vi.stubEnv('GH_TOKEN', '')
    vi.stubEnv('GITHUB_TOKEN', 'fallback-token')
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => [contributor] })
    vi.stubGlobal('fetch', request)
    const plugin = fetchContributors()
    await start(plugin)
    expect(request.mock.calls[0][1].headers.Authorization).toBe('Bearer fallback-token')
    expect(await load(fetchContributors())).toBe('export default []')
  })

  it('supports anonymous requests and clears stale data after an HTTP failure', async () => {
    vi.stubEnv('GH_TOKEN', '')
    vi.stubEnv('GITHUB_TOKEN', '')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [contributor] })
      .mockResolvedValueOnce({ ok: false, status: 404 })
    vi.stubGlobal('fetch', request)
    const plugin = fetchContributors()
    await start(plugin)
    expect(request.mock.calls[0][1].headers).not.toHaveProperty('Authorization')
    await start(plugin)
    expect(await load(plugin)).toBe('export default []')
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP 404'))
  })

  it('continues after network errors without logging credentials', async () => {
    vi.stubEnv('GH_TOKEN', 'private-token')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private-token')))
    const plugin = fetchContributors()
    await start(plugin)
    expect(await load(plugin)).toBe('export default []')
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('private-token')
  })
})
