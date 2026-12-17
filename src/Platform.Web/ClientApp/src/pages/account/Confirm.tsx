import { EmailConfirmation } from '@Features/account'
import { defaultDestination } from '@App/navigation/publicNavigation'
import api from '@Api'

export default function Confirm() {
  return <EmailConfirmation action="confirm" submit={api.account.accountMailChangeConfirm} successPath={defaultDestination.link} />
}
