import { isAxiosError } from 'axios'
import type { ContactRecord } from '@Features/customers/public/contracts'
import type { PagedResponse } from '@Shared/api/moduleApi'

export type Directory = 'channels' | 'suppliers'
export const channelTypes = ['Core', 'HighValue', 'Standard', 'Unspecified', 'NoValue', 'Other'] as const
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
export interface Supplier {
  id: string
  fullName: string
  supplyScope: string | null
  phone: string | null
  email: string | null
  website: string | null
  address: string | null
  notes: string | null
}
export type Partner = Channel | Supplier
export interface PartnerPage extends PagedResponse<Partner> {
  requestToken: string
}
export type PartnerContact = ContactRecord & ({ channelId: string } | { supplierId: string })
export interface ContactPage extends PagedResponse<PartnerContact> {
  page: number
  requestToken: string
}

export const directoryUrl = (kind: Directory) => `/api/${kind}`
export const partnerUrl = (kind: Directory, id: string) => `${directoryUrl(kind)}/${encodeURIComponent(id)}`
export const contactsUrl = (kind: Directory, id: string) => `${partnerUrl(kind, id)}/contacts`
export const pageSize = 30
export const lastPage = (total: number) => Math.max(1, Math.ceil(total / pageSize))
export const responseStatus = (error: unknown) => isAxiosError(error) ? error.response?.status : undefined

export function ownsContact(kind: Directory, id: string, contact: PartnerContact) {
  return kind === 'channels' ? 'channelId' in contact && contact.channelId === id
    : 'supplierId' in contact && contact.supplierId === id
}

// Only the active page can be patched locally. A deletion can shift all later pages.
export function updateContactPage(page: ContactPage, change:
  | { action: 'add' | 'edit'; contact: PartnerContact }
  | { action: 'delete'; id: string }
): ContactPage {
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

export function partnerDraft(kind: Directory, item?: Partner) {
  const fullName = item?.fullName ?? ''
  if (kind === 'suppliers') {
    const supplier = item && !('channelType' in item) ? item : undefined
    return {
      fullName,
      supplyScope: supplier?.supplyScope ?? '',
      phone: supplier?.phone ?? '',
      email: supplier?.email ?? '',
      website: supplier?.website ?? '',
      address: supplier?.address ?? '',
      notes: supplier?.notes ?? '',
    }
  }
  const channel = item && 'channelType' in item ? item : undefined
  return {
    fullName,
    channelType: channel?.channelType ?? null,
    scale: channel?.scale ?? '',
    mainVendors: channel?.mainVendors ?? '',
    cooperationNeeds: channel?.cooperationNeeds ?? '',
    cooperationOpportunities: channel?.cooperationOpportunities ?? '',
    cooperationRecognition: channel?.cooperationRecognition ?? '',
  }
}

export function pageUrl(kind: Directory, page: number, search = '', type = '') {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (search) params.set('search', search)
  if (kind === 'channels' && type) params.set('channelType', type)
  return `${directoryUrl(kind)}?${params}`
}

// Never leave a confirmed edit in a filter it no longer matches, even if refreshing fails.
export function updatePartnerPage(current: PartnerPage, id: string, saved?: Partner, search = '', type = ''): PartnerPage {
  if (!current.items.some((item) => item.id === id)) return current
  const match = saved && (!type || ('channelType' in saved && saved.channelType === type)) &&
    [saved.fullName, 'channelType' in saved ? saved.mainVendors : saved.supplyScope]
      .some((value) => value?.toLowerCase().includes(search.toLowerCase()))
  if (!match) return { ...current, items: current.items.filter((item) => item.id !== id), total: current.total - 1 }
  return { ...current, items: current.items.map((item) => item.id === id ? saved : item) }
}
