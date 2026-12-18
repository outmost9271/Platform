import type { FormErrors } from '@mantine/form'
import type { TFunction } from 'i18next'
import type { ChannelOption } from '@Features/channels/public/options'
import type { PagedResponse } from '@Shared/api/moduleApi'
import { getBusinessToday } from '@Shared/utils/businessDate'
import type { Contact } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'

export const followUpTypes = ['opportunitySource', 'keyContactBreakthrough'] as const
export const followUpTextLimit = 4000
export type FollowUpContact = Pick<Contact, 'id' | 'name' | 'position'>
type FollowUpType = (typeof followUpTypes)[number]
export interface FollowUpOptions {
  contacts?: readonly FollowUpContact[] | null
  channels?: readonly ChannelOption[] | null
}

export interface FollowUpDetails {
  followUpType?: FollowUpType | null
  contacts?: Pick<FollowUpContact, 'id' | 'name'>[]
  channels?: ChannelOption[] | null
  // Legacy entries keep their original method and single contact snapshot.
  method?: string | null
  contactName?: string | null
}

export interface CustomerFollowUp extends FollowUpDetails {
  id: string
  date: string
  content: string
  nextPlan: string | null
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

export function followUpSummary(item: FollowUpDetails, t: TFunction) {
  const separator = t('customerModules.follow_up.separator')
  const type = item.followUpType ? t(`customerModules.follow_up.types.${item.followUpType}`)
    : item.method ? t(`customerModules.follow_up.methods.${item.method}`, { defaultValue: item.method }) : null
  const contacts = item.contacts?.map(({ name }) => name).join(separator) || item.contactName
  const channels = item.channels?.map(({ fullName }) => fullName).join(separator)
  const related = channels ? t('customerModules.follow_up.with_channel', { name: channels })
    : contacts ? t('customerModules.follow_up.with_contact', { name: contacts }) : null
  return { type, related }
}

interface FollowUpDraft {
  date: string | null
  followUpType: FollowUpType | null
  contactIds: string[]
  channelIds: string[]
  content: string
  nextPlan: string
}

export function followUpDraft(): FollowUpDraft {
  return { date: getBusinessToday(), followUpType: null, contactIds: [], channelIds: [], content: '', nextPlan: '' }
}

function validIds(ids: string[], options: readonly { id: string }[] | null | undefined) {
  const available = new Set(options?.map(({ id }) => id))
  return ids.every((id) => available.delete(id))
}

function selectionError(values: FollowUpDraft, options: FollowUpOptions) {
  if (values.followUpType === 'opportunitySource') {
    if (!validIds(values.channelIds, options.channels)) return ['channelIds', 'invalid_channel'] as const
  } else if (values.followUpType === 'keyContactBreakthrough') {
    if (!values.contactIds.length) return ['contactIds', 'required_contact'] as const
    if (!validIds(values.contactIds, options.contacts)) return ['contactIds', 'invalid_contact'] as const
  } else return ['followUpType', 'required_type'] as const
}

/** Project and channel follow-ups on the board only share date and text validation. */
export function followUpErrors(values: FollowUpDraft, customer: FollowUpOptions | null, t: TFunction): FormErrors {
  const errors: FormErrors = {}
  if (!values.date) errors.date = t('customerModules.follow_up.required_date')
  const issue = customer && selectionError(values, customer)
  if (issue) errors[issue[0]] = t(`customerModules.follow_up.${issue[1]}`)
  if (!values.content.trim()) errors.content = t('customerModules.follow_up.required_content')
  for (const field of ['content', 'nextPlan'] as const) {
    if (values[field].length > followUpTextLimit) {
      errors[field] = t('customerModules.follow_up.too_long', { max: followUpTextLimit })
    }
  }
  return errors
}

export function followUpPayload(values: FollowUpDraft, options: FollowUpOptions) {
  const { date, followUpType, channelIds, contactIds, content, nextPlan } = values
  if (!followUpType || selectionError(values, options)) throw new Error('Invalid customer follow-up selection')
  return {
    date: date ?? '', followUpType, content: content.trim(), nextPlan: nextPlan.trim() || null,
    ...(followUpType === 'opportunitySource' ? { channelIds } : { contactIds }),
  }
}
