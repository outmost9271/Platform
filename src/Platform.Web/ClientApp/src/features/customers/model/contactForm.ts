import type { FormErrors } from '@mantine/form'
import type { TFunction } from 'i18next'
import type { ContactRecord, ContactInput } from '../public/contracts'

export const maxPhones = 10
export const maxEmails = 10
export const maxEmailLength = 254

export function contactValues<T extends ContactRecord>(contact?: T): ContactInput {
  return {
    name: contact?.name ?? '',
    gender: contact?.gender ?? null,
    isEmployed: contact?.isEmployed ?? null,
    phones: contact?.phones.length ? [...contact.phones] : [''],
    emails: contact?.emails.length ? [...contact.emails] : [''],
    position: contact?.position ?? '',
    salutation: contact?.salutation ?? '',
    attitude: contact?.attitude ?? '',
    notes: contact?.notes ?? '',
  }
}

// Only the single empty input represents no phones. In a multi-row list every entry must be valid.
function phoneNumbers(phones: string[]) {
  const numbers = phones.map((phone) => phone.trim())
  return numbers.length === 1 && !numbers[0] ? [] : numbers
}

export function contactPayload(values: ContactInput): ContactInput {
  return {
    ...values,
    name: values.name.trim(),
    phones: phoneNumbers(values.phones),
    emails: values.emails.map((email) => email.trim()).filter(Boolean),
    salutation: values.salutation.trim(),
    position: values.position.trim(),
    attitude: values.attitude.trim(),
    notes: values.notes.trim(),
  }
}

function validEmail(value: string) {
  if (value.length > maxEmailLength) return false
  const [local, domain, extra] = value.split('@')
  if (!local || !domain || extra !== undefined || !domain.includes('.')) return false
  return local.split('.').every((part) => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(part)) &&
    domain.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(part))
}

export function contactErrors({ name, phones, emails }: ContactInput, t: TFunction): FormErrors {
  const errors: FormErrors = {}
  if (!name.trim() || name.length > 100) errors.name = t('customerModules.name_error')
  const numbers = phoneNumbers(phones)
  if (numbers.length > maxPhones) errors.phones = t('customerModules.phone_count_error', { max: maxPhones })
  numbers.forEach((phone, index) => {
    const first = numbers.indexOf(phone)
    if (phone && first !== index) {
      errors[`phones.${index}`] = t('customerModules.duplicate_phone', { number: first + 1 })
    } else if (!/[0-9]/.test(phone) || !/^\+?[0-9()][0-9 ()xX#.-]{2,39}$/.test(phone)) {
      errors[`phones.${index}`] = t('customerModules.phone_error')
    }
  })
  // Keep the original indices for errors; blank optional slots are removed only on submission.
  const addresses = emails.map((value) => value.trim().toLowerCase())
  if (addresses.filter(Boolean).length > maxEmails) errors.emails = t('customerModules.email_count_error', { max: maxEmails })
  addresses.forEach((email, index) => {
    if (!email) return
    const first = addresses.indexOf(email)
    if (first !== index) {
      errors[`emails.${index}`] = t('customerModules.duplicate_email', { number: first + 1 })
    } else if (!validEmail(email)) {
      errors[`emails.${index}`] = t('customerModules.email_error')
    }
  })
  return errors
}
