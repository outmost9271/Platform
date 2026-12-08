import axios from 'axios'
import { loadModule } from '@Utils/ModuleApi'

export interface ProblemLevel {
  value: string
  label: string
  priority: string
  groupLabel: string
}
export interface Ticket {
  id: string
  number: string
  displayNumber: string
  version: string
  customerId: string
  customerName: string
  customerFullName: string
  contact: { id: string; name: string; phones: string[]; salutation: string | null } | null
  type: string
  startDate: string
  createdAt: string
  creatorName: string
  modifiedAt: string
  modifiedByName: string | null
  completedAt: string | null
  completionDetails: string | null
  faultHandling: { problemLevel: string; productLineId: string; productLineName: string }
}
export interface TicketList {
  items: Ticket[]
  total: number
  page: number
  pageSize: number
  businessToday: string
  requestToken: string
}
export interface TicketDetailsData {
  ticket: Ticket
  requestToken: string
  etag: string
  businessToday: string
  followUpCount: number
  earliestFollowUpDate: string | null
  todayFollowUpId: string | null
  completedByName: string | null
}
export interface FollowUp {
  id: string
  content: string
  authorName: string
  createdAt: string
  followUpDate: string
  timeSlots: string[]
  handlingMethod: 'remote' | 'on_site'
  travelHours: number | null
  modifiedByName: string | null
  modifiedAt: string | null
}
export interface FollowUpList {
  items: FollowUp[]
  total: number
  page: number
  pageSize: number
  ticketVersion: string
}
export interface FollowUpDates {
  items: { date: string; followUpId: string }[]
  ticketVersion: string
  businessToday: string
}
export interface FollowUpLocation {
  item: FollowUp
  page: number
  ticketVersion: string
  businessToday: string
}
export interface LifecycleHistory {
  items: { id: string; type: 'completed' | 'reopened'; occurredAt: string; actorName: string; details: string; ticketVersion: string }[]
  total: number
  page: number
  ticketVersion: string
}
export interface OperationReceipt {
  operationId: string
  operationType: string | null
  outcome: 'applied' | 'not_applied'
  ticketId: string | null
  followUpId: string | null
  resultingVersion: string | null
  replayed: boolean
}
export interface TicketError {
  code?: string
  fieldErrors?: Record<string, string[]>
  context?: { followUpId?: string; date?: string; currentVersion?: string; currentStatus?: string }
  status?: number
  retryAfter?: string
}
export const ticketsUrl = '/api/service-tickets'
export const productLinesUrl = '/api/product-lines'
export const productLineOptionsUrl = `${productLinesUrl}/options`
export const ticketListPath = '/reports?section=service-tickets'
export const ticketPath = (id: string) => `/reports/service-tickets/${id}`
export const loadTickets = (url: string, signal?: AbortSignal) => axios.get<TicketList>(url, { signal }).then(({ data }) => data)
export const loadTicketDetails = (url: string) => loadModule<TicketDetailsData>(url)
export const loadFollowUps = (url: string) => loadModule<FollowUpList>(url)
export const loadProblemLevels = (url: string) => loadModule<ProblemLevel[]>(url)
