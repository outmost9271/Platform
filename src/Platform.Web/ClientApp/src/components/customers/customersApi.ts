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
export interface CustomerInput {
  fullName: string
  shortName: string | null
  registrationStatus: RegistrationStatus
}
export interface Customer extends CustomerInput {
  id: string
}
export interface CustomerList {
  items: Customer[]
  total: number
  page: number
  requestToken: string
}
export const updateCustomer = async (id: string, input: CustomerInput, requestToken: string) =>
  (await axios.put<Customer>(`${customersUrl}/${id}`, input, { headers: { 'X-CSRF-TOKEN': requestToken } })).data
export const deleteCustomer = async (id: string, requestToken: string) =>
  axios.delete(`${customersUrl}/${id}`, { headers: { 'X-CSRF-TOKEN': requestToken } })
export const customersUrl = '/api/customers'
export const loadCustomers = async (url: string) => (await axios.get<CustomerList>(url)).data
export const createCustomer = async (input: CustomerInput, requestToken: string) =>
  (await axios.post<Customer>(customersUrl, input, { headers: { 'X-CSRF-TOKEN': requestToken } })).data
