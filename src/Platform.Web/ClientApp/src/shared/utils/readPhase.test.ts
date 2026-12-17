import { expect, it } from 'vitest'
import { readPhase } from './readPhase'

it('未启用、未就绪及读取失败不等于已确认零条', () => {
  const missing = { hasData: false, empty: true }
  expect(readPhase({ ...missing, enabled: false })).toBe('idle')
  expect(readPhase(missing)).toBe('pending')
  expect(readPhase({ ...missing, error: new Error() })).toBe('failed')
  expect(readPhase({ ...missing, hasData: true })).toBe('empty')
})

it('有结果再验证时不回退首载，空结果也是有效快照', () => {
  const result = { hasData: true, empty: false }
  expect(readPhase(result)).toBe('ready')
  expect(readPhase({ ...result, validating: true })).toBe('refreshing')
  expect(readPhase({ ...result, validating: true, empty: true })).toBe('refreshing-empty')
  expect(readPhase({ ...result, error: new Error() })).toBe('stale')
})
