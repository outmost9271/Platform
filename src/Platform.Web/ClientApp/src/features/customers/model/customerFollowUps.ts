import type { FormErrors } from '@mantine/form'
import type { TFunction } from 'i18next'
import type { ChannelOption } from '@Features/partners/public/channelOptions'
import type { PagedResponse } from '@Shared/api/moduleApi'
import { getBusinessToday } from '@Shared/utils/businessDate'
import type { Contact } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'

export const followUpTypes = ['opportunitySource', 'keyContactBreakthrough'] as const
export const followUpTextLimit = 4000
export type FollowUpContact = Pick<Contact, 'id' | 'name' | 'position'>
type FollowUpType = (typeof followUpTypes)[number]
export interface FollowUpOptions {
  customerId: string
  contacts: FollowUpContact[]
  channels: (ChannelOption & { contacts: FollowUpContact[] })[] | null
}

type ContactSnapshot = Pick<FollowUpContact, 'id' | 'name'>
export type FollowUpDetails = {
  contacts: ContactSnapshot[]
  channels: (ChannelOption & { contacts: ContactSnapshot[] })[] | null
} & (
  | { followUpType: 'opportunitySource'; breakthroughAchieved: null }
  | { followUpType: 'keyContactBreakthrough'; breakthroughAchieved: boolean }
)

export type CustomerFollowUp = FollowUpDetails & {
  id: string
  date: string
  content: string
  nextPlan: string | null
  authorName: string
  createdAt: number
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

export function followUpSummary(item: FollowUpDetails, t: TFunction, channelsAllowed: boolean) {
  const separator = t('customerModules.follow_up.separator')
  const type = t(`customerModules.follow_up.types.${item.followUpType}`)
  const contactNames = (contacts: ContactSnapshot[]) => contacts.map(({ name }) => name).join(separator)
  const name = contactNames(item.contacts)
  if (item.followUpType === 'keyContactBreakthrough') {
    const result = t(item.breakthroughAchieved ? 'customerModules.follow_up.achieved' : 'customerModules.follow_up.not_achieved')
    return { type: `${type} · ${result}`, related: t('customerModules.follow_up.with_contact', { name }) }
  }
  const channels = channelsAllowed && item.channels?.map(({ fullName, contacts }) =>
    t('customerModules.follow_up.channel_group', { channel: fullName, contacts: contactNames(contacts) })).join(separator)
  const related = [
    name && t('customerModules.follow_up.with_customer_contact', { name }),
    channels && t('customerModules.follow_up.with_channel', { name: channels }),
  ].filter(Boolean).join(' · ')
  return { type, related: related || null }
}

interface FollowUpSelection {
  followUpType: FollowUpType | null
  breakthroughAchieved: boolean | null
  contactIds: string[]
  channelIds: string[]
  channelContacts: Record<string, string[]>
}

interface FollowUpDraft extends FollowUpSelection {
  date: string | null
  content: string
  nextPlan: string
}

export function followUpSelection(followUpType: FollowUpType | null): FollowUpSelection {
  return { followUpType, breakthroughAchieved: null, contactIds: [], channelIds: [], channelContacts: {} }
}

export function followUpDraft(): FollowUpDraft {
  return { date: getBusinessToday(), ...followUpSelection(null), content: '', nextPlan: '' }
}

/** In the customer file either resource can detect an unlink or revoked access first. */
export function linkedFollowUpOptions(customerId: string, options: FollowUpOptions, links: ChannelOption[] | null) {
  if (customerUrl(options.customerId) !== customerUrl(customerId)) return
  if (!links || !options.channels) return { ...options, channels: null }
  const linked = new Set(links.map(({ id }) => id))
  return { ...options, channels: options.channels.filter(({ id }) => linked.has(id)) }
}

export function hasFollowUpChoices(type: FollowUpType | null, options?: FollowUpOptions) {
  return !type || !!options?.contacts.length || (type === 'opportunitySource' && !!options?.channels?.some(({ contacts }) => contacts.length))
}

/** Keep a choice only while its channel remains selected; a re-added channel starts empty. */
export function selectChannels(values: FollowUpSelection, channelIds: string[]) {
  const selected = new Set(values.channelIds)
  const channelContacts = Object.fromEntries(channelIds.map((id) => [id, selected.has(id) ? values.channelContacts[id] ?? [] : []]))
  return { channelIds, channelContacts }
}

function currentContactIds(ids: string[], contacts: FollowUpContact[]) {
  const available = new Set(contacts.map(({ id }) => id))
  return ids.filter((id) => available.delete(id))
}

/** A refresh can invalidate just one contact without removing its channel or the other sources. */
export function currentSelections(values: FollowUpSelection, options: FollowUpOptions) {
  const channels = new Map(options.channels?.map((channel) => [channel.id, channel]))
  const contactIds = currentContactIds(values.contactIds, options.contacts)
  const channelIds: string[] = []
  const channelContacts: FollowUpSelection['channelContacts'] = {}
  const invalidChannelContacts: string[] = []
  for (const id of values.channelIds) {
    const channel = channels.get(id)
    if (!channel || values.followUpType !== 'opportunitySource') continue
    channels.delete(id)
    channelIds.push(id)
    const ids = values.channelContacts[id] ?? []
    channelContacts[id] = currentContactIds(ids, channel.contacts)
    if (channelContacts[id].length !== ids.length) invalidChannelContacts.push(id)
  }
  return { contactIds, channelIds, channelContacts, invalidChannelContacts }
}

function selectionErrors(values: FollowUpSelection, options?: FollowUpOptions): Record<string, string> {
  const { followUpType, contactIds, channelIds } = values
  if (!followUpType || !followUpTypes.includes(followUpType)) return { followUpType: 'required_type' }
  if (!options) return { contactIds: 'invalid_contact' }
  const current = currentSelections(values, options)
  const errors: Record<string, string> = {}
  if (contactIds.length !== current.contactIds.length) errors.contactIds = 'invalid_contact'
  if (followUpType === 'keyContactBreakthrough') {
    if (!contactIds.length) errors.contactIds = 'required_contact'
    if (typeof values.breakthroughAchieved !== 'boolean') errors.breakthroughAchieved = 'required_result'
    return errors
  }
  if (!contactIds.length && !channelIds.length) {
    if (options.channels === null) return { contactIds: 'required_contact' }
    return { [options.contacts.length ? 'contactIds' : 'channelIds']: 'required_source' }
  }
  if (channelIds.length !== current.channelIds.length) errors.channelIds = 'invalid_channel'
  for (const id of current.channelIds) {
    const ids = values.channelContacts[id]
    if (!ids?.length) errors[`channelContacts.${id}`] = 'required_channel_contact'
    else if (ids.length !== current.channelContacts[id].length) errors[`channelContacts.${id}`] = 'invalid_channel_contact'
  }
  return errors
}

/** Only project follow-ups (null) skip customer validation. Undefined means the choices aren't ready. */
export function followUpErrors(values: FollowUpDraft, customer: FollowUpOptions | null | undefined, t: TFunction): FormErrors {
  const errors: FormErrors = {}
  if (!values.date) errors.date = t('customerModules.follow_up.required_date')
  if (customer !== null) {
    for (const [field, issue] of Object.entries(selectionErrors(values, customer))) {
      errors[field] = t(`customerModules.follow_up.${issue}`)
    }
  }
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
  if (!followUpType || Object.keys(selectionErrors(values, options)).length) throw new Error('Invalid customer follow-up selection')
  return {
    date: date ?? '', followUpType, content: content.trim(), nextPlan: nextPlan.trim() || null,
    contactIds,
    ...(followUpType === 'keyContactBreakthrough'
      ? { breakthroughAchieved: values.breakthroughAchieved }
      : { channels: channelIds.map((channelId) => ({ channelId, contactIds: values.channelContacts[channelId] })) }),
  }
}
