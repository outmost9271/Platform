import { EmailConfirmation } from '@Components/AccountLink'
import api from '@Api'

export default function Verify() {
  return <EmailConfirmation action="verify" submit={api.account.accountVerify} successPath="/account/login" />
}
