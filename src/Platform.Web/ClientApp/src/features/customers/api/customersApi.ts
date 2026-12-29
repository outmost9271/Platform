import axios from 'axios'
import { isUuid } from '@Shared/utils/uuid'

export const registrationStatuses = [
  'normal',
  'cancelled',
  'revoked',
  'revoked_not_cancelled',
  'abnormal',
  'other_abnormal',
  'unverified',
] as const
export type RegistrationStatus = (typeof registrationStatuses)[number]
export interface CustomerCompanyInfo {
  creditCode: string | null
  industry: string | null
  address: string | null
  notes: string | null
}
export interface CustomerBase extends CustomerCompanyInfo {
  fullName: string
  registrationStatus: RegistrationStatus
}
export interface Customer extends CustomerBase {
  id: string
  shortName: string | null
}
export interface CustomerList {
  items: (Omit<Customer, keyof CustomerCompanyInfo> & { contactCount: number })[]
  total: number
  page: number
  requestToken: string
}
export const customersUrl = '/api/customers'
export const customerUrl = (id: string) => `${customersUrl}/${encodeURIComponent(isUuid(id) ? id.toLowerCase() : id)}`
export const updateCustomerBase = async (id: string, input: CustomerBase, requestToken: string) =>
  (await axios.put<Customer>(`${customerUrl(id)}/base`, input, { headers: { 'X-CSRF-TOKEN': requestToken } })).data
export const deleteCustomer = async (id: string, requestToken: string) =>
  axios.delete(customerUrl(id), { headers: { 'X-CSRF-TOKEN': requestToken } })
export const loadCustomers = async (url: string) => (await axios.get<CustomerList>(url)).data
export const createCustomer = async (input: CustomerBase, requestToken: string) =>
  (await axios.post<Customer>(customersUrl, input, { headers: { 'X-CSRF-TOKEN': requestToken } })).data
