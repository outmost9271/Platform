import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiSmoke } from '../../../scripts/deployment-api-smoke'

const directories: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  directories.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
})
function setup() {
  const output = mkdtempSync(join(tmpdir(), 'project-api-smoke-'))
  directories.push(output)
  vi.stubEnv('SMOKE_BASE_URL', 'http://example.test')
  vi.stubEnv('PLATFORM_TEST_ADMIN_USERNAME', 'test-account')
  vi.stubEnv('PLATFORM_TEST_ADMIN_PASSWORD', 'test-secret')
  vi.stubEnv('VERIFY_ARTIFACT_DIR', output)
  return () => JSON.parse(readFileSync(join(output, 'smoke-summary.json'), 'utf8'))
}
describe('HTTP deployment smoke', () => {
  it('uses the actual session and labels browser verification as pending', async () => {
    const report = setup()
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).endsWith('/LogIn'))
        return new Response('{}', { headers: { 'set-cookie': 'session=fixture; HttpOnly' } })
      expect(init?.headers).toEqual({ Cookie: 'session=fixture' })
      return Response.json(String(url).endsWith('/Profile') ? { userId: 'user' } : { items: [] })
    })
    await apiSmoke()
    expect(fetch).toHaveBeenCalledTimes(9)
    expect(report()).toMatchObject({ passed: true, mode: 'api-only', browserVerified: false })
    expect(JSON.stringify(report())).not.toContain('test-secret')
    expect(JSON.stringify(report())).not.toContain('session=fixture')
  })
  it('fails for a login error rather than reporting an empty successful read', async () => {
    const report = setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }))
    await expect(apiSmoke()).rejects.toThrow('401')
    expect(report()).toMatchObject({ passed: false, checked: [] })
  })
  it('fails for a broken project response contract', async () => {
    const report = setup()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/LogIn')) return new Response('{}', { headers: { 'set-cookie': 'session=fixture' } })
      return Response.json(String(url).endsWith('/Profile') ? { userId: 'user' } : {})
    })
    await expect(apiSmoke()).rejects.toThrow('项目列表结构异常')
    expect(report().passed).toBe(false)
  })
})
