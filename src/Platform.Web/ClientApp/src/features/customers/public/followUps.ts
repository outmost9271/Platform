import axios from 'axios'
import { loadModule } from '@Shared/api/moduleApi'
import { csrfOptions } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import {
  followUpContactsUrl, followUpPayload, followUpsUrl, type CustomerFollowUp, type FollowUpOptions,
} from '../model/customerFollowUps'

export { followUpDraft, followUpErrors, followUpSelection, hasFollowUpChoices } from '../model/customerFollowUps'
export type { FollowUpOptions }

export function affectedCustomerFollowUp(id: string, url: string) {
  const customer = customerUrl(id)
  return url === customer || url === followUpContactsUrl(id) || url.startsWith(`${followUpsUrl(id)}?`) ||
    url === `${customer}/overview` || url.startsWith(`${customer}/overview?`)
}

export async function loadFollowUpOptions(url: string) {
  const options = await loadModule<FollowUpOptions>(url)
  if (typeof options?.customerId !== 'string' || !options.customerId || followUpContactsUrl(options.customerId) !== url || !Array.isArray(options.contacts) ||
    (options.channels !== null && (!Array.isArray(options.channels) || options.channels.some(({ contacts }) => !Array.isArray(contacts))))) {
    throw new Error('Invalid customer follow-up options')
  }
  return options
}

export function readCustomerFollowUpOptions(id: string) {
  return loadFollowUpOptions(followUpContactsUrl(id))
}

export async function addCustomerFollowUp(
  id: string, draft: Parameters<typeof followUpPayload>[0], options: FollowUpOptions, requestToken: string
) {
  if (customerUrl(options.customerId) !== customerUrl(id)) throw new Error('Mismatched follow-up customer')
  await axios.post<CustomerFollowUp>(followUpsUrl(id), followUpPayload(draft, options), csrfOptions(requestToken))
}
