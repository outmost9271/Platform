import { expect, it } from 'vitest'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from './httpError'

const response = (status: number, data: unknown = {}) => ({ isAxiosError: true, response: { status, data } })

it('访问失效与冲突、临时故障分别处理', () => {
  for (const status of [401, 403, 404]) expect(isResourceUnavailable(response(status))).toBe(true)
  expect(isConflictError(response(409))).toBe(true)
  expect(isResourceUnavailable(response(409))).toBe(false)
  expect(isResourceUnavailable(response(503))).toBe(false)
  expect(isResourceUnavailable(new Error('offline'))).toBe(false)
})

it('优先使用接口消息，其次标题，空白或非接口异常使用调用方文案', () => {
  expect(getApiErrorMessage(response(400, { message: '原因', title: '标题' }), '默认')).toBe('原因')
  expect(getApiErrorMessage(response(400, { message: ' ', title: '标题' }), '默认')).toBe('标题')
  expect(getApiErrorMessage(response(400, { title: 42 }), '默认')).toBe('默认')
  expect(getApiErrorMessage(new Error('offline'), '默认')).toBe('默认')
})
