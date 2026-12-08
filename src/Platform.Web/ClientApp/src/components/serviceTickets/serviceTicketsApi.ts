import { loadModule } from '@Utils/ModuleApi'

export interface ProblemLevel {
  value: string
  label: string
}
export interface Ticket {
  id: string
  customerId: string
  customerName: string
  contact: { id: string; name: string; phones: string[]; salutation: string | null } | null
  type: string
  startDate: string
  createdAt: number
  withdrawnAt: number | null
  completedAt: number | null
  completionDetails: string | null
  faultHandling: { problemLevel: string; productLineId: string; productLineName: string }
}
export interface TicketList {
  items: Ticket[]
  total: number
  page: number
  requestToken: string
}
export interface TicketDetailsData {
  ticket: Ticket
  requestToken: string
}
export interface FollowUp {
  id: string
  content: string
  authorName: string
  createdAt: number
  withdrawnAt: number | null
  followUpDate: string
  timeSlots: string[]
  handlingMethod: 'remote' | 'on_site'
  travelHours: number | null
}
export interface FollowUpList {
  items: FollowUp[]
  total: number
  page: number
}
export const ticketsUrl = '/api/service-tickets'
export const loadTickets = (url: string) => loadModule<TicketList>(url)
export const loadTicketDetails = (url: string) => loadModule<TicketDetailsData>(url)
export const loadFollowUps = (url: string) => loadModule<FollowUpList>(url)
export const loadProblemLevels = (url: string) => loadModule<ProblemLevel[]>(url)
