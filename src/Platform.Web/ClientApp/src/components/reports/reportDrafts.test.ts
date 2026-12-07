import { afterEach, expect, it, vi } from 'vitest'
import { clearLegacyReportDrafts } from './reportDrafts'

afterEach(() => vi.unstubAllGlobals())

it('停用草稿保存，只清理当前用户的旧日报和周报草稿', () => {
  const daily = 'platform:daily-report-draft:2026-12-06:owner'
  const weekly = 'edit:platform:weekly-report-draft:2026-11-30:owner'
  const other = 'platform:daily-report-draft:2026-12-06:other'
  const storage: Record<string, unknown> = {
    [daily]: '旧草稿',
    [weekly]: '旧编辑',
    [other]: '他人草稿',
    language: 'zh-CN',
  }
  storage.removeItem = (key: string) => {
    delete storage[key]
  }
  vi.stubGlobal('window', { localStorage: storage, sessionStorage: storage })
  clearLegacyReportDrafts('owner')
  expect(storage[daily]).toBeUndefined()
  expect(storage[weekly]).toBeUndefined()
  expect(storage[other]).toBe('他人草稿')
  expect(storage.language).toBe('zh-CN')
})

it('浏览器存储禁用时仍可编辑', () => {
  vi.stubGlobal(
    'window',
    new Proxy(
      {},
      {
        get() {
          throw Error('blocked')
        },
      }
    )
  )
  expect(() => clearLegacyReportDrafts('owner')).not.toThrow()
})
