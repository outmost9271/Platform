import { Center, Loader } from '@mantine/core'
import React, { FC, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { PermissionCode, usePermission } from '@Hooks/useUser'
import { Role } from '@Api'

type WithRoleProps = { children?: React.ReactNode } & (
  | { requiredRole: Role; requiredPermission?: never }
  | { requiredRole?: never; requiredPermission: PermissionCode | readonly PermissionCode[] }
)

const RequireRole = (requiredRole: Role | undefined, role?: Role | null) =>
  role === Role.Admin || (requiredRole === Role.User && role === Role.User)

export const WithRole: FC<WithRoleProps> = ({ requiredRole, requiredPermission, children }) => {
  const { role, error, allows } = usePermission()
  const navigate = useNavigate()
  const location = useLocation()

  const allowed =
    requiredPermission === undefined
      ? RequireRole(requiredRole, role)
      : typeof requiredPermission === 'string'
        ? allows(requiredPermission)
        : requiredPermission.some(allows)

  useEffect(() => {
    if (error?.status === 401) {
      navigate(`/account/login?from=${location.pathname}`, { replace: true })
    } else if (role && !allowed) {
      navigate('/404', { replace: true })
    }
  }, [role, error, allowed, location.pathname, navigate])

  if (!allowed) {
    return (
      <Center h="calc(100vh - 32px)">
        <Loader />
      </Center>
    )
  }

  return <>{children}</>
}
