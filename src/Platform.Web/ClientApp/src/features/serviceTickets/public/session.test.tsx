import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig, type State } from 'swr'
import { afterEach, expect, it, vi } from 'vitest'
import { getModeDestination, rememberNavigation } from '@App/navigation/navigationHistory'
import { profileKey } from '@App/session/sessionCache'
import { useLogOut, useUser } from '@App/session/useUser'
import { setTicketDraftOwner } from './session'
import { getTicketDraft, putTicketDraft } from '../model/ticketDrafts'
import { readReference, storeReference } from '../model/ticketOperationReferences'

vi.mock('../hooks/useTicketMutation', () => { throw new Error('会话清理不能加载工单写入钩子') })
vi.mock('react-router', () => ({ useNavigate: () => vi.fn(), useLocation: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: vi.fn() }) }))
vi.mock('@Api', () => ({ default: { account: {
  useAccountProfile: (options: typeof profile) => { profile = options; return {} },
  accountLogOut: vi.fn(),
} } }))

let profile: {
  onSuccess: (user: { userId: string }) => void
  onError: (error: { status: number }) => void
}
const reference = { id: 'operation', ticketId: 'ticket', type: 'follow-up' }

function startSession() {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  const user = { userId: 'one' }
  const cache = new Map<string, State>([[profileKey, { data: user }]])
  let logout!: ReturnType<typeof useLogOut>
  function Session() {
    useUser()
    logout = useLogOut()
    return null
  }
  renderToStaticMarkup(<SWRConfig value={{ provider: () => cache }}><Session /></SWRConfig>)
  profile.onSuccess(user)
  rememberNavigation('one', { pathname: '/customers', search: '', hash: '' })
  setTicketDraftOwner('one')
  putTicketDraft('one', 'ticket:follow-up', '未保存正文')
  storeReference('one', 'ticket', reference)
  return logout
}

afterEach(() => vi.unstubAllGlobals())

it.each([401, 403])('资料失效 %i 后清理导航和正文，同账号重新登录仍可查询操作', (status) => {
  startSession()
  profile.onError({ status })
  expect(getModeDestination('one', false)).toBe('/reports')
  expect(getTicketDraft('one', 'ticket:follow-up')).toBeUndefined()
  profile.onSuccess({ userId: 'one' })
  expect(readReference('one', 'ticket')).toEqual(reference)
})

it.each(['换号', '退出'])('%s 时同时清除导航、正文和操作引用', async (action) => {
  const logout = startSession()
  if (action === '换号') profile.onSuccess({ userId: 'two' })
  else await logout({ notify: false })
  expect(getModeDestination('one', false)).toBe('/reports')
  expect(getTicketDraft('one', 'ticket:follow-up')).toBeUndefined()
  expect(readReference('one', 'ticket')).toBeNull()
})
