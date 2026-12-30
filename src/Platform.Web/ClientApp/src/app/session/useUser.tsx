import { notifications, showNotification } from '@mantine/notifications'
import { mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useSWRConfig } from 'swr'
import { clearNavigationHistory } from '@App/navigation/navigationHistory'
import { profileKey, sessionFor } from '@App/session/sessionCache'
import { aTrustView, confirmATrustLogout, leaveATrust, watchATrustExpiry } from '@App/session/atrust'
import { clearTicketDrafts, clearTicketOperationReferences } from '@Features/serviceTickets/public/session'
import api, { type ProfileUserInfoModel, Role } from '@Api'

type Session = ReturnType<typeof sessionFor>

function retireWorkspace(session: Session) {
  session.retire()
  notifications.clean()
  clearNavigationHistory()
  clearTicketDrafts()
}

const denied = (error?: { status?: number }) => error?.status === 401 || error?.status === 403

async function readProfile(session: Session) {
  const request = ++session.profileRequest
  try {
    const { data } = await api.account.accountProfile()
    if (typeof data?.userId !== 'string' || !data.userId.trim()) throw new Error('Invalid account profile')
    return data
  } catch (error) {
    // SWR discards superseded successes, but its rejection path can still publish an old 401.
    if (request !== session.profileRequest) return undefined
    throw error
  }
}

export const useUser = ({ watchSession = false } = {}) => {
  const swr = useSWRConfig()
  const session = sessionFor(swr.cache, swr.mutate)
  const { data, error, mutate, isValidating } = api.account.useAccountProfile({
    fetcher: () => readProfile(session),
    keepPreviousData: false,
    isPaused: () => session.exiting,
    refreshInterval: watchSession && !aTrustView ? (profile) => (profile ? 60_000 : 0) : 0,
    revalidateOnFocus: !aTrustView,
    shouldRetryOnError: (err) => !denied(err),
    errorRetryCount: 4,
    onSuccess: (profile: ProfileUserInfoModel) => {
      const changed = session.owner && session.owner !== profile.userId
      if (aTrustView && changed) return leaveATrust('changed')
      if ((changed && swr.cache.get(profileKey)?.data) || session.signedOut) retireWorkspace(session)
      if (changed) clearTicketOperationReferences()
      session.owner = profile.userId
      session.signedOut = false
      watchATrustExpiry(profile.aTrustExpiresAt)
    },
    onError: (err) => {
      if (!denied(err)) return
      // Expiry is not an explicit logout. Keep the account-bound, body-free operation references.
      if (session.owner && !session.signedOut) {
        retireWorkspace(session)
        void session.clearProfile()
      } else clearNavigationHistory()
      session.signedOut = true
    },
  })

  const verifySession = useCallback(async (): Promise<ProfileUserInfoModel | undefined> => {
    // Login has changed the cookie. Don't let a failed verification fall back to the prior owner.
    if (session.exiting) return
    retireWorkspace(session)
    const expected = session.beginVerification()
    const fresh = await mutate()
    // SWR's bound mutate resolves with cached data even if the request failed. Read the active
    // provider after the commit, not the error captured by the render that started login.
    const current = swr.cache.get(profileKey)
    if (session.profileRequest !== expected || !fresh?.userId || current?.error || current?.data !== fresh) return
    return fresh
  }, [mutate, session, swr.cache])

  const user = denied(error) || session.signedOut ? undefined : data
  const status = denied(error) || (session.signedOut && !error) ? 'anonymous'
    : error ? 'unavailable' : user ? 'authenticated' : 'pending'
  return { user, error, mutate, verifySession, status, isValidating, exiting: session.exiting }
}

export const useUserRole = () => {
  const { user, error } = useUser()
  return { role: error ? undefined : user?.role, error }
}

export type PermissionCode = 'channels.access' | 'suppliers.access' | 'projects.access' | 'projects.approve' | 'salesOrders.access' | 'performance.access'

export const usePermission = () => {
  const session = useUser()
  const user = session.status === 'authenticated' ? session.user : undefined
  return {
    ...session,
    role: user?.role,
    allows: (code: PermissionCode) =>
      user?.role === Role.Admin || (user?.role === Role.User && (user.permissions?.includes(code) ?? false)),
  }
}

export const useLogOut = () => {
  const navigate = useNavigate()
  const { cache, mutate } = useSWRConfig()
  const session = sessionFor(cache, mutate)
  const { t } = useTranslation()

  return async ({ notify = true } = {}) => {
    if (!session.beginLogout()) return
    let success = false
    try {
      await api.account.accountLogOut(aTrustView ? { timeout: 15_000 } : undefined)
      success = true
    } catch {
      if (aTrustView) {
        session.endLogout()
        showNotification({ color: 'red', message: t('account.atrust.logout_failed') })
        return
      }
      // Local login keeps its existing contract: even a failed request retires private state.
    }
    try {
      session.forgetOwner()
      if (aTrustView) {
        session.retire()
        await session.clearProfile()
        return confirmATrustLogout('menu')
      }
      retireWorkspace(session)
      clearTicketOperationReferences()
      await session.clearProfile()
      await navigate('/account/login', { replace: true })
    } finally {
      session.endLogout()
    }
    if (success && notify) {
      showNotification({
        color: 'teal',
        message: t('account.notification.logout'),
        icon: <Icon path={mdiCheck} size={1} />,
      })
    }
  }
}
