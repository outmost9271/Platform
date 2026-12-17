import type { FC } from 'react'
import { WithNavBar } from '@App/layout/WithNavbar'
import { WithRole } from '@App/session/WithRole'
import { Role } from '@Api'

/** Mount the page (including its data hooks and live connections) only inside the admin boundary. */
export function withAdminPage(Content: FC) {
  return function AdminPage() {
    return (
      <WithNavBar width="90%">
        <WithRole requiredRole={Role.Admin}>
          <Content />
        </WithRole>
      </WithNavBar>
    )
  }
}
