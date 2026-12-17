import type { FC } from 'react'
import { WithRole } from '@App/session/WithRole'
import { Role } from '@Api'

/** Mount the page (including its data hooks and live connections) only inside the admin boundary. */
export function withAdminPage(Content: FC) {
  return function AdminPage() {
    return (
      <WithRole requiredRole={Role.Admin}>
        <Content />
      </WithRole>
    )
  }
}
