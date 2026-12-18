import { isAxiosError } from 'axios'
import type { ContactRecord } from '@Features/customers/public/contracts'

export const channelTypes = ['Core', 'HighValue', 'Standard'] as const
export const cooperationFields = ['cooperationNeeds', 'cooperationOpportunities', 'cooperationRecognition'] as const
export type ChannelType = (typeof channelTypes)[number]
export interface Channel {
  id: string
  fullName: string
  channelType: ChannelType
  scale: string | null
  mainVendors: string | null
  cooperationNeeds: string | null
  cooperationOpportunities: string | null
  cooperationRecognition: string | null
}
export interface ChannelPage {
  items: Channel[]
  total: number
  requestToken: string
}

export interface ChannelContact extends ContactRecord {
  channelId: string
}
export interface ChannelContactPage {
  page: number
  items: ChannelContact[]
  total: number
  requestToken: string
}

export interface ChannelFollowUp {
  id: string
  date: string
  userId: string
  userName: string
  content: string
  createdAt: number
}
export interface ChannelHistory {
  channelId: string
  fullName: string
  items: ChannelFollowUp[]
  requestToken: string
}

export const channelsUrl = '/api/channels'
export const channelUrl = (id: string) => `${channelsUrl}/${encodeURIComponent(id)}`
export const channelContactsUrl = (id: string) => `${channelUrl(id)}/contacts`
export const channelFollowUpsUrl = (id: string) => `${channelUrl(id)}/follow-ups`
export const isChannelId = (id: string) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)
export const pageSize = 30
export const lastPage = (total: number) => Math.max(1, Math.ceil(total / pageSize))
export const responseStatus = (error: unknown) => isAxiosError(error) ? error.response?.status : undefined

// Only the active page can be patched locally. A deletion can shift all later pages.
export function updateContactPage(page: ChannelContactPage, change:
  | { action: 'add' | 'edit'; contact: ChannelContact }
  | { action: 'delete'; id: string }
): ChannelContactPage {
  const id = change.action === 'delete' ? change.id : change.contact.id
  const exists = page.items.some((item) => item.id === id)
  if (change.action === 'add') {
    if (exists) return page
    const items = page.items.length < pageSize ? [...page.items, change.contact] : page.items
    return { ...page, items, total: page.total + 1 }
  }
  if (!exists) return page
  if (change.action === 'delete') {
    return { ...page, items: page.items.filter((item) => item.id !== id), total: page.total - 1 }
  }
  return { ...page, items: page.items.map((item) => item.id === id ? change.contact : item) }
}

// Keep a confirmed append visible even when the subsequent revalidation fails.
export function withFollowUp(history: ChannelHistory, entry: ChannelFollowUp): ChannelHistory {
  if (history.items.some(({ id }) => id === entry.id)) return history
  const items = [...history.items]
  const index = items.findIndex((item) => item.date < entry.date ||
    (item.date === entry.date && item.createdAt <= entry.createdAt))
  items.splice(index < 0 ? items.length : index, 0, entry)
  return { ...history, items }
}

export function channelDraft(channel?: Channel) {
  return {
    fullName: channel?.fullName ?? '',
    channelType: channel?.channelType ?? null,
    scale: channel?.scale ?? '',
    mainVendors: channel?.mainVendors ?? '',
    cooperationNeeds: channel?.cooperationNeeds ?? '',
    cooperationOpportunities: channel?.cooperationOpportunities ?? '',
    cooperationRecognition: channel?.cooperationRecognition ?? '',
  }
}

export function channelPageUrl(page: number, search = '', type = '') {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (search) params.set('search', search)
  if (type) params.set('channelType', type)
  return `${channelsUrl}?${params}`
}

// Never leave a confirmed edit in a filter it no longer matches, even if refreshing fails.
export function updateChannelPage(current: ChannelPage, id: string, saved?: Channel, search = '', type = ''): ChannelPage {
  if (!current.items.some((item) => item.id === id)) return current
  const match = saved && (!type || saved.channelType === type) &&
    [saved.fullName, saved.mainVendors].some((value) => value?.toLowerCase().includes(search.toLowerCase()))
  if (!match) return { ...current, items: current.items.filter((item) => item.id !== id), total: current.total - 1 }
  return { ...current, items: current.items.map((item) => item.id === id ? saved : item) }
}
