import axios from 'axios'
import { loadModule } from '@Shared/api/moduleApi'
import { csrfOptions } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import {
  followUpContactsUrl, followUpPayload, followUpsUrl, type CustomerFollowUp, type FollowUpOptions, type FollowUpPage,
} from '../model/customerFollowUps'

export { followUpDraft, followUpErrors, followUpSummary, followUpTextLimit, hasFollowUpChoices, type FollowUpDetails } from '../model/customerFollowUps'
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

export async function readCustomerFollowUps(id: string): Promise<{ options: FollowUpOptions; items: CustomerFollowUp[] }> {
  const [options, history] = await Promise.all([
    loadFollowUpOptions(followUpContactsUrl(id)),
    loadModule<FollowUpPage>(`${followUpsUrl(id)}?page=1`),
  ])
  if (history.page !== 1 || (!history.items.length && history.total > 0)) {
    throw new Error('Invalid customer follow-up response')
  }
  // Permission may have changed between the two reads. A denial from either wins.
  if (options.channels === null || history.items.some((item) => item.channels === null)) {
    return { options: { ...options, channels: null }, items: history.items.map((item) => ({ ...item, channels: null })) }
  }
  return { options, items: history.items }
}

export async function addCustomerFollowUp(
  id: string, draft: Parameters<typeof followUpPayload>[0], options: FollowUpOptions, requestToken: string
) {
  if (customerUrl(options.customerId) !== customerUrl(id)) throw new Error('Mismatched follow-up customer')
  await axios.post<CustomerFollowUp>(followUpsUrl(id), followUpPayload(draft, options), csrfOptions(requestToken))
}
