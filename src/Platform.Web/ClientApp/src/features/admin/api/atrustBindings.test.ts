import { afterEach, expect, it, vi } from 'vitest'
import { bindingsUrl, readBindings, validBindingName, writeBinding } from './atrustBindings'

const request = vi.hoisted(() => vi.fn())
vi.mock('@Api', () => ({
  ContentType: { Json: 'application/json' },
  default: { request, passkey: { passkeyToken: async () => ({ data: { token: 'test-token' } }) } },
}))
afterEach(() => { request.mockReset() })

it('按去除首尾空格后的长度校验，控制字符即使在首尾也不接受', () => {
  expect(validBindingName(` ${'A'.repeat(128)} `)).toBe(true)
  for (const value of ['', '  ', 'A'.repeat(129), '\tAdmin', 'A\nB', 'A\u007f', 'A\u0085B']) {
    expect(validBindingName(value)).toBe(false)
  }
})

it('区分未启用、空列表和无权访问', async () => {
  const url = bindingsUrl('one')
  request.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } })
  await expect(readBindings(url)).resolves.toBeNull()
  request.mockResolvedValueOnce({ data: [] })
  await expect(readBindings(url)).resolves.toEqual([])
  const denied = { isAxiosError: true, response: { status: 403 } }
  request.mockRejectedValueOnce(denied)
  await expect(readBindings(url)).rejects.toBe(denied)
})

it('同一外部身份可分别绑定到不同用户，保留大小写且不覆盖默认启用状态', async () => {
  for (const id of ['one', 'two']) {
    await writeBinding(bindingsUrl(id), { action: 'add', directoryName: ' Main ', loginName: ' Amy ' }, new AbortController().signal)
    expect(request).toHaveBeenLastCalledWith(expect.objectContaining({
      method: 'POST', path: `/api/admin/users/${id}/atrust-bindings`, headers: { 'X-CSRF-TOKEN': 'test-token' },
      body: { directoryName: 'Main', loginName: 'Amy' },
    }))
  }
})

it('等待防伪令牌期间退出当前用户，不再发送写请求', async () => {
  const controller = new AbortController()
  const pending = writeBinding(bindingsUrl('one'), { action: 'add', directoryName: 'Main', loginName: 'Amy' }, controller.signal)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(request).not.toHaveBeenCalled()
})

it('启停通过请求体、解绑通过查询参数传递当前版本，均携带防伪头', async () => {
  const url = bindingsUrl('one')
  const binding = { id: 'link', directoryName: 'Main', loginName: 'Amy', enabled: true, revision: 'v7' }
  const { signal } = new AbortController()
  const options = { path: `${url}/link`, headers: { 'X-CSRF-TOKEN': 'test-token' } }
  await writeBinding(url, { action: 'toggle', binding }, signal)
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ ...options, method: 'PUT', body: { enabled: false, revision: 'v7' } }))
  await writeBinding(url, { action: 'remove', binding: { ...binding, revision: 'v8' } }, signal)
  expect(request).toHaveBeenLastCalledWith(expect.objectContaining({ ...options, method: 'DELETE', query: { revision: 'v8' } }))
})
