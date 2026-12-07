import axios from 'axios'

export const loadModule = async <T>(url: string): Promise<T> => (await axios.get<T>(url)).data
export const moduleMutationOptions = (token: string) => ({ headers: { 'X-CSRF-TOKEN': token } })
