import axios from 'axios'
import { loadModule } from '@Shared/api/moduleApi'
import { csrfOptions } from '../api/customerModulesApi'
import {
  followUpContactsUrl, followUpPayload, followUpsUrl, type FollowUpContact, type FollowUpPage,
} from '../model/customerFollowUps'

export { followUpDraft, followUpErrors, followUpMethods, followUpTextLimit } from '../model/customerFollowUps'
export { customerUrl } from '../api/customersApi'
export { followUpPayload, followUpsUrl, type FollowUpContact }

export async function readCustomerFollowUps(id: string) {
  const [contacts, history] = await Promise.all([
    loadModule<FollowUpContact[]>(followUpContactsUrl(id)),
    loadModule<FollowUpPage>(`${followUpsUrl(id)}?page=1`),
  ])
  if (!Array.isArray(contacts) || history.page !== 1 || (!history.items.length && history.total > 0)) {
    throw new Error('Invalid customer follow-up response')
  }
  return { contacts, items: history.items }
}

export async function addCustomerFollowUp(
  id: string, draft: Parameters<typeof followUpPayload>[0], contacts: readonly FollowUpContact[], requestToken: string
) {
  if (draft.contactId !== null && !contacts.some((contact) => contact.id === draft.contactId)) {
    throw new Error('Invalid follow-up contact for this customer')
  }
  await axios.post(followUpsUrl(id), followUpPayload(draft), csrfOptions(requestToken))
}
