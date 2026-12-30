import { Center, Loader } from '@mantine/core'
import React, { FC, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { type PermissionCode, usePermission } from '@App/session/useUser'
import { Role } from '@Api'

type WithRoleProps = { children?: React.ReactNode } & (
  | { requiredRole: Role; requiredPermission?: never }
  | { requiredRole?: never; requiredPermission: PermissionCode | readonly PermissionCode[] }
)

const RequireRole = (requiredRole: Role | undefined, role?: Role | null) =>
  role === Role.Admin || (requiredRole === Role.User && role === Role.User)

export const WithRole: FC<WithRoleProps> = ({ requiredRole, requiredPermission, children }) => {
  const { role, allows, status, mutate, isValidating } = usePermission()
  const { t } = useTranslation()
  const navigate = useNavigate()

  const allowed =
    requiredPermission === undefined
      ? RequireRole(requiredRole, role)
      : typeof requiredPermission === 'string'
        ? allows(requiredPermission)
        : requiredPermission.some(allows)

  useEffect(() => {
    if (status === 'authenticated' && role && !allowed) navigate('/404', { replace: true })
  }, [status, role, allowed, navigate])

  if (!allowed) {
    return (
      <Center h="calc(100vh - 32px)">
        {status === 'unavailable' || (status === 'authenticated' && !role) ? (
          <RetryNotice loading={isValidating} retryLabel={t('common.button.retry')} onRetry={() => void mutate()}>
            {t('common.error.encountered')}
          </RetryNotice>
        ) : (
          <Loader />
        )}
      </Center>
    )
  }

  return <>{children}</>
}
