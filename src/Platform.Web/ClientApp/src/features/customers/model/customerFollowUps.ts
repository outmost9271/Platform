import type { FormErrors } from '@mantine/form'
import type { TFunction } from 'i18next'
import type { PagedResponse } from '@Shared/api/moduleApi'
import { getBusinessToday } from '@Shared/utils/businessDate'
import type { Contact } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'

export const followUpMethods = ['phone', 'wechat', 'visit', 'other'] as const
export const followUpTextLimit = 4000
export type FollowUpContact = Pick<Contact, 'id' | 'name' | 'position'>

interface FollowUpInput {
  date: string
  contactId: string | null
  method: (typeof followUpMethods)[number] | null
  content: string
  nextPlan: string | null
}

export interface CustomerFollowUp extends FollowUpInput {
  id: string
  contactName: string | null
  authorName: string
  createdAt: number | string
}

export interface FollowUpPage extends PagedResponse<CustomerFollowUp> {
  page: number
}

export const followUpsUrl = (id: string) => `${customerUrl(id)}/follow-ups`
export const followUpContactsUrl = (id: string) => `${customerUrl(id)}/follow-up-contacts`

// The server can either echo an out-of-range page or clamp it. Never show its rows under the wrong page key.
export function followUpPageTarget({ page, total, items }: FollowUpPage, requested: number, pageSize: number) {
  const target = Math.min(requested, Math.max(1, Math.ceil(total / pageSize)))
  if ((page !== requested && page !== target) || (!items.length && total > (requested - 1) * pageSize)) {
    throw new Error('Invalid customer follow-up page')
  }
  return target
}

type FollowUpDraft = Omit<FollowUpInput, 'date' | 'nextPlan'> & { date: string | null; nextPlan: string }

export function followUpDraft(): FollowUpDraft {
  return { date: getBusinessToday(), contactId: null, method: null, content: '', nextPlan: '' }
}

export function followUpErrors(values: FollowUpDraft, contacts: readonly FollowUpContact[] | null | undefined, t: TFunction): FormErrors {
  const errors: FormErrors = {}
  if (!values.date) errors.date = t('customerModules.follow_up.required_date')
  if (values.contactId && !contacts?.some(({ id }) => id === values.contactId)) {
    errors.contactId = t('customerModules.follow_up.invalid_contact')
  }
  if (!values.content.trim()) errors.content = t('customerModules.follow_up.required_content')
  for (const field of ['content', 'nextPlan'] as const) {
    if (values[field].length > followUpTextLimit) {
      errors[field] = t('customerModules.follow_up.too_long', { max: followUpTextLimit })
    }
  }
  return errors
}

export function followUpPayload({ date, contactId, method, content, nextPlan }: FollowUpDraft): FollowUpInput {
  return { date: date ?? '', contactId, method, content: content.trim(), nextPlan: nextPlan.trim() || null }
}
