export type { Customer } from '../api/customersApi'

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

export interface ContactRecord extends Omit<ContactInput, 'position' | 'salutation' | 'attitude' | 'notes'> {
  id: string
  position: string | null
  salutation: string | null
  attitude: string | null
  notes: string | null
}

export interface Contact extends ContactRecord {
  customerId: string
}
