import axios from 'axios'

export const registrationStatuses = [
  'normal',
  'cancelled',
  'revoked',
  'revoked_not_cancelled',
  'abnormal',
  'other_abnormal',
] as const
export type RegistrationStatus = (typeof registrationStatuses)[number]
export interface CustomerBase {
  fullName: string
  registrationStatus: RegistrationStatus
}
export interface Customer extends CustomerBase {
  id: string
  shortName: string | null
}
export interface CustomerList {
  items: (Customer & { contactCount: number })[]
  total: number
  page: number
  requestToken: string
}
export const customersUrl = '/api/customers'
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export const customerUrl = (id: string) => `${customersUrl}/${encodeURIComponent(guid.test(id) ? id.toLowerCase() : id)}`
export const updateCustomerBase = async (id: string, input: CustomerBase, requestToken: string) =>
  (await axios.put<Customer>(`${customerUrl(id)}/base`, input, { headers: { 'X-CSRF-TOKEN': requestToken } })).data
export const deleteCustomer = async (id: string, requestToken: string) =>
  axios.delete(customerUrl(id), { headers: { 'X-CSRF-TOKEN': requestToken } })
export const loadCustomers = async (url: string) => (await axios.get<CustomerList>(url)).data
export const createCustomer = async (input: CustomerBase, requestToken: string) =>
  (await axios.post<Customer>(customersUrl, input, { headers: { 'X-CSRF-TOKEN': requestToken } })).data
