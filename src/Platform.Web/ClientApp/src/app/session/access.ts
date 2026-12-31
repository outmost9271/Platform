import { type ProfileUserInfoModel, Role, type UserInfoModel } from '@Api'
import { aTrustView } from './atrust'

export type PermissionCode = 'channels.access' | 'suppliers.access' | 'projects.access' | 'projects.approve' | 'salesOrders.access' | 'performance.access'

// Zero Trust keeps the selected account's business role, not access to local accounts or the admin workspace.
export function sessionAccess(user?: ProfileUserInfoModel, view = aTrustView) {
  const role = user?.role
  const localAccount = !!user?.userId && !view && !user.aTrustLogin
  const localAdminId = localAccount && role === Role.Admin ? user.userId : undefined

  function aTrustBindingTarget(target?: UserInfoModel) {
    if (!localAdminId || user?.canManageATrustBindings !== true || !target?.id) return
    if (target.id === localAdminId) {
      return user.isBuiltInAdministrator === true && target.role === Role.Admin && target.isBuiltInAdministrator === true
        ? target.id : undefined
    }
    return target.role === Role.User && !target.isBuiltInAdministrator ? target.id : undefined
  }

  return {
    role, localAccount, localAdminId, aTrustBindingTarget,
    allowsPageRole: (required: Role | undefined) => required === Role.Admin
      ? !!localAdminId
      : required === Role.User && (role === Role.Admin || role === Role.User),
    allows: (code: PermissionCode) =>
      role === Role.Admin || (role === Role.User && (user?.permissions?.includes(code) ?? false)),
  }
}
