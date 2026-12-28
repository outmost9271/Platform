import axios from 'axios'
import type { ChannelOption } from '@Features/partners/public/channelOptions'
import type { Contact, ContactInput } from '../public/contracts'
import { customerUrl, type Customer } from './customersApi'

export type { Contact, ContactInput }

export interface CustomerRecordCounts {
  contacts: number
  projects: number | null
  tickets: number
  followUps: number
}
export interface CustomerDetailsData {
  customer: Customer
  counts: CustomerRecordCounts
  channels: ChannelOption[] | null
  requestToken: string
}
export interface ContactsData {
  items: Contact[]
  total: number
  page: number
}
export async function loadDetails(url: string) {
  const { data } = await axios.get<CustomerDetailsData>(url)
  if (!data?.customer?.id || customerUrl(data.customer.id) !== url) throw new Error('Unexpected customer details')
  return data
}
export const loadContacts = async (url: string) => (await axios.get<ContactsData>(url)).data
export const csrfOptions = (token: string) => ({ headers: { 'X-CSRF-TOKEN': token } })
export const saveCustomerChannels = async (customerId: string, channelIds: string[], token: string) =>
  (await axios.put<ChannelOption[]>(`${customerUrl(customerId)}/channels`, { channelIds }, csrfOptions(token))).data

export function referencedChannelNames(error: unknown): string[] {
  if (!axios.isAxiosError<{ data?: ChannelOption[] }>(error) || error.response?.status !== 409) return []
  const channels = error.response.data?.data
  return Array.isArray(channels)
    ? channels.filter(item => typeof item?.fullName === 'string' && item.fullName.trim()).map(item => item.fullName)
    : []
}

export const saveContact = (url: string, input: ContactInput, token: string, id?: string) =>
  id ? axios.put<Contact>(`${url}/${id}`, input, csrfOptions(token)) : axios.post<Contact>(url, input, csrfOptions(token))
