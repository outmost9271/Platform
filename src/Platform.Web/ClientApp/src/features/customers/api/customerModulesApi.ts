import axios from 'axios'
import type { ChannelOption } from '@Features/channels/public/options'
import { customerUrl, type Customer } from './customersApi'

export interface CustomerRecordCounts {
  contacts: number
  projects: number | null
  tickets: number
  followUps: number
}
export interface CustomerDetailsData {
  customer: Customer
  counts: CustomerRecordCounts
  channels?: ChannelOption[] | null
  requestToken: string
}
export interface ContactInput {
  name: string
  position: string
  phones: string[]
  emails: string[]
  gender: 'male' | 'female' | null
  isEmployed: boolean | null
  salutation: string
  attitude: string
  notes: string
}
export interface Contact extends Omit<ContactInput, 'position' | 'salutation' | 'attitude' | 'notes'> {
  id: string
  customerId: string
  position: string | null
  salutation: string | null
  attitude: string | null
  notes: string | null
}
export interface ContactsData {
  items: Contact[]
  total: number
  page: number
}
export const loadDetails = async (url: string) => (await axios.get<CustomerDetailsData>(url)).data
export const loadContacts = async (url: string) => (await axios.get<ContactsData>(url)).data
export const csrfOptions = (token: string) => ({ headers: { 'X-CSRF-TOKEN': token } })
export const saveCustomerChannels = async (customerId: string, channelIds: string[], token: string) =>
  (await axios.put<ChannelOption[]>(`${customerUrl(customerId)}/channels`, { channelIds }, csrfOptions(token))).data
export const saveContact = (url: string, input: ContactInput, token: string, id?: string) =>
  id ? axios.put<Contact>(`${url}/${id}`, input, csrfOptions(token)) : axios.post<Contact>(url, input, csrfOptions(token))
