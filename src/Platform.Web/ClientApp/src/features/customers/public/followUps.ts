import axios from 'axios'
import { loadModule } from '@Shared/api/moduleApi'
import { csrfOptions, loadDetails } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import {
  followUpContactsUrl, followUpPayload, followUpsUrl, type FollowUpContact, type FollowUpOptions, type FollowUpPage,
} from '../model/customerFollowUps'

export { followUpDraft, followUpErrors, followUpSummary, followUpTextLimit, type FollowUpDetails } from '../model/customerFollowUps'
export { customerUrl, followUpPayload, followUpsUrl, type FollowUpOptions }

export async function readCustomerFollowUps(id: string) {
  const [details, contacts, history] = await Promise.all([
    loadDetails(customerUrl(id)),
    loadModule<FollowUpContact[]>(followUpContactsUrl(id)),
    loadModule<FollowUpPage>(`${followUpsUrl(id)}?page=1`),
  ])
  if (customerUrl(details.customer.id) !== customerUrl(id) || !Array.isArray(contacts) ||
    history.page !== 1 || (!history.items.length && history.total > 0)) {
    throw new Error('Invalid customer follow-up response')
  }
  return { contacts, channels: details.channels, items: history.items }
}

export async function addCustomerFollowUp(
  id: string, draft: Parameters<typeof followUpPayload>[0], options: FollowUpOptions, requestToken: string
) {
  await axios.post(followUpsUrl(id), followUpPayload(draft, options), csrfOptions(requestToken))
}
