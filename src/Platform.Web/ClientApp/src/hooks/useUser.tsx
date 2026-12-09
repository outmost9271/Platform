import { showNotification } from '@mantine/notifications'
import { mdiCheck, mdiClose } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useSWRConfig } from 'swr'
import { clearNavigationHistory } from '@Components/admin/navigationHistory'
import { clearTicketDrafts } from '@Components/serviceTickets/ticketDrafts'
import { clearTicketOperationReferences } from '@Components/serviceTickets/useTicketMutation'
import api, { Role } from '@Api'

export const useUser = ({ watchSession = false } = {}) => {
  const navigate = useNavigate()
  const { t } = useTranslation()

  const {
    data: user,
    error,
    mutate,
  } = api.account.useAccountProfile({
    refreshInterval: watchSession ? (profile) => (profile ? 60_000 : 0) : 0,
    shouldRetryOnError: false,
    revalidateOnFocus: true,
    onError: (err) => {
      if (err?.status === 401 || err?.status === 403) clearNavigationHistory()
    },
    onErrorRetry: async (err, _key, _config, revalidate, { retryCount }) => {
      if (err?.status === 403) {
        await api.account.accountLogOut()
        navigate('/')
        showNotification({
          color: 'red',
          message: t('account.notification.login.banned'),
          icon: <Icon path={mdiClose} size={1} />,
        })
        return
      }

      if (err?.status === 401 || retryCount >= 5) {
        mutate(undefined, false)
        return
      }

      setTimeout(() => revalidate({ retryCount: retryCount }), 10000)
    },
  })

  return { user, error, mutate }
}

export const useUserRole = () => {
  const { user, error } = useUser()
  return { role: user?.role, error }
}

export const Permission = {
  CreatePost: 'posts.create',
  UpdatePost: 'posts.update',
  DeletePost: 'posts.delete',
  ProjectsAccess: 'projects.access',
  ProjectsApprove: 'projects.approve',
} as const

export type PermissionCode = (typeof Permission)[keyof typeof Permission]

export const usePermission = () => {
  const { user, error } = useUser()
  return {
    role: user?.role,
    error,
    allows: (code: PermissionCode) =>
      user?.role === Role.Admin || (user?.role === Role.User && (user.permissions?.includes(code) ?? false)),
  }
}

export const useLogOut = () => {
  const navigate = useNavigate()
  const { mutate } = useSWRConfig()
  const { mutate: mutateProfile } = useUser()
  const { t } = useTranslation()

  return async () => {
    try {
      await api.account.accountLogOut()
      navigate('/')
      mutateProfile(undefined, { revalidate: false })
      showNotification({
        color: 'teal',
        message: t('account.notification.logout'),
        icon: <Icon path={mdiCheck} size={1} />,
      })
    } catch {
      navigate('/')
      mutateProfile(undefined, { revalidate: false })
    } finally {
      clearNavigationHistory()
      clearTicketDrafts()
      clearTicketOperationReferences()
      await mutate((key) => typeof key === 'string' && (key.startsWith('/api/passkey') || key.startsWith('/api/service-tickets')), undefined, {
        revalidate: false,
      })
    }
  }
}
