import axios from 'axios'
import type { KeyedMutator } from 'swr'
import { loadModule, moduleMutationOptions } from '@Utils/ModuleApi'

export const projectsBaseUrl = '/api/sales-projects'
export const projectsPageSize = 20

export type ProjectResult = 'open' | 'won' | 'lost' | 'invalid'
export type QuoteStatus = 'draft' | 'pending' | 'approved' | 'rejected'
export type ApprovalStepStatus = 'waiting' | 'pending' | 'approved' | 'rejected'

export interface Choice {
  id: string
  name: string
}

export interface StageDefinition {
  number: number
  name: string
  fields: string[]
  tasks: string[]
}

export interface ProjectMetadata {
  requestToken: string
  userId: string
  isAdmin: boolean
  canApprove: boolean
  stages: StageDefinition[]
  users: Choice[]
}

export interface ProjectIdentity {
  name: string
  customerId: string
  contactId: string
  ownerId: string
  opportunityAmount?: number
}

export interface ContactChoice extends Choice {
  position: string | null
}

export interface Discovery {
  requirement: string
  budget: string
  expectedDate: string | null
}

export interface StageData {
  fields: Record<string, string>
  completedTasks: string[]
}

export interface QuoteLine {
  name: string
  specification: string
  quantity: number
  unit: string
  unitPrice: number
}

export interface ApprovalStep {
  label: string
  userId: string
  userName: string
  status: ApprovalStepStatus
  opinion: string
  decidedAt: number | string | null
}

export interface ProjectQuote {
  revision: number
  status: QuoteStatus
  note: string
  lines: QuoteLine[]
  total: number
  submittedBy: string | null
  submittedAt: number | string | null
  customerName: string
  approvalRouteId?: string | null
  approvalRouteName?: string | null
  steps: ApprovalStep[]
}

export interface ProjectFollowUp {
  id: string
  date: string
  content: string
  nextPlan: string
  userId: string
  userName: string
  createdAt: number | string
}

export interface ProjectEvent {
  time: number | string
  userId: string
  userName: string
  type: string
  description: string
}

export interface ProjectSummary {
  id: string
  code: string
  name: string
  stage: number
  result: ProjectResult
  opportunityAmount: number
  expectedDate: string | null
  contactId: string | null
  contactName: string | null
  updatedAt: number | string
  ownerId: string
  customerName: string
  ownerName: string
  source: string
}

export interface ProjectDetail extends Omit<ProjectSummary, 'source'> {
  customerId: string
  leadId: string | null
  leadCode: string | null
  completedDate: string | null
  createdAt: number | string
  version: number
  stageReady: boolean
  canComplete: boolean
  content: {
    requirement: string
    budget: string
    stages: Record<string, StageData>
    quotes: ProjectQuote[]
    followUps: ProjectFollowUp[]
    events: ProjectEvent[]
    completionNote: string
    completedBy?: string | null
  }
}

export interface ProjectListResponse {
  items: ProjectSummary[]
  stageCounts: number[]
  total: number
  page: number
}

export interface PagedResponse<T> {
  items: T[]
  total: number
}

export interface SalesLead extends Omit<ProjectIdentity, 'contactId' | 'opportunityAmount'>, Discovery {
  id: string
  code: string
  customerName: string
  ownerName: string
  projectId: string | null
}

export interface ApprovalRow {
  id: string
  name: string
  code: string
  version: number
  quote: ProjectQuote
}

export interface ApprovalStepConfig {
  label: string
  userId: string
}

export interface ApprovalRoute {
  id: string
  name: string
  steps: ApprovalStepConfig[]
}

export interface ApprovalConfiguration {
  version: number
  routes: ApprovalRoute[]
  defaultRouteId: string | null
  assignments: { userId: string; routeId: string }[]
}

// Settings contain per-user mappings. Never share an administrator's cache with a read-only account.
export const approvalSettingsPath = '/approval-settings'
export const approvalSettingsKey = (meta: Pick<ProjectMetadata, 'userId' | 'isAdmin'>) =>
  [`${projectsBaseUrl}${approvalSettingsPath}`, meta.userId, meta.isAdmin] as const

export function validApprovalSettings(data: ApprovalConfiguration): boolean {
  if (!Number.isSafeInteger(data?.version) || !Array.isArray(data.routes) || !Array.isArray(data.assignments)) return false
  const ids = new Set<string>()
  for (const route of data.routes) {
    if (typeof route?.id !== 'string' || !route.id || ids.has(route.id) || typeof route.name !== 'string' || !route.name.trim() ||
      !Array.isArray(route.steps) || route.steps.length < 2 || route.steps.length > 10 ||
      route.steps.some((step) => typeof step?.label !== 'string' || typeof step?.userId !== 'string')) return false
    ids.add(route.id)
  }
  if (ids.size ? !data.defaultRouteId || !ids.has(data.defaultRouteId) : data.defaultRouteId !== null) return false
  const assigned = new Set<string>()
  for (const entry of data.assignments) {
    if (typeof entry?.userId !== 'string' || !entry.userId || assigned.has(entry.userId) || !ids.has(entry.routeId)) return false
    assigned.add(entry.userId)
  }
  return true
}

export function loadProjectsData<T>(url: string): Promise<T> {
  return loadModule<T>(url)
}

export function createConflictReload<T extends ProjectDetail | ApprovalConfiguration>(
  url: string,
  current: T,
  mutate: KeyedMutator<T>,
  isCurrent: (version: number) => boolean = () => true
) {
  return async (baseVersion: number): Promise<T | undefined> => {
    try {
      // SWR revalidation can return cached data on failure. Validate a direct read before updating the cache.
      const latest = await loadProjectsData<T>(url)
      if (!Number.isSafeInteger(latest.version) || latest.version <= baseVersion || latest.version < current.version) {
        return undefined
      }
      if ('id' in current) {
        if (!('id' in latest) || latest.id !== current.id) return undefined
      } else if (!('routes' in latest) || !validApprovalSettings(latest)) {
        return undefined
      }
      if (!isCurrent(latest.version)) return undefined
      await mutate(latest, { revalidate: false })
      return latest
    } catch {
      return undefined
    }
  }
}

export async function writeProjects<T>(
  path: string,
  data: unknown,
  token: string,
  method: 'post' | 'put' = 'post'
): Promise<T> {
  return (await axios[method]<T>(`${projectsBaseUrl}${path}`, data, moduleMutationOptions(token))).data
}

export const isHttpStatus = (error: unknown, status: number) =>
  axios.isAxiosError(error) && error.response?.status === status

export const isApprovalSettingsChanged = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.data?.code === 'approval_settings_changed'
export const isConflictError = (error: unknown) => isHttpStatus(error, 409)
export const isUnauthorizedError = (error: unknown) => isHttpStatus(error, 401)
export const isForbiddenError = (error: unknown) => isHttpStatus(error, 403)
export const isNotFoundError = (error: unknown) => isHttpStatus(error, 404)
export const isProjectUnavailable = (error: unknown) =>
  isUnauthorizedError(error) || isForbiddenError(error) || isNotFoundError(error)

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: unknown; title?: unknown } | undefined
    if (typeof data?.message === 'string' && data.message.trim()) return data.message
    if (typeof data?.title === 'string' && data.title.trim()) return data.title
  }
  return fallback
}

const currencyFormatter = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export const formatMoney = (value: number) => currencyFormatter.format(Number.isFinite(value) ? value : 0)

const businessDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export const getBusinessToday = () => businessDateFormatter.format(new Date())

export const toBusinessDate = (value: number | string): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return getBusinessToday()
  return businessDateFormatter.format(date)
}

export const formatDateTime = (value: number | string | null | undefined): string => {
  if (value == null || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return dateTimeFormatter.format(date).replaceAll('/', '-')
}

/** Converts a finite decimal number to an exact scaled BigInt without float rounding drift. */
function toScaledBigInt(value: number, decimals: number): bigint {
  if (!Number.isFinite(value)) return 0n
  const fixed = value.toFixed(decimals)
  const negative = fixed.startsWith('-')
  const unsigned = negative ? fixed.slice(1) : fixed
  const [whole, frac = ''] = unsigned.split('.')
  const digits = whole + frac.padEnd(decimals, '0').slice(0, decimals)
  const result = BigInt(digits)
  return negative ? -result : result
}

/** Matches backend decimal.Round(qty * unitPrice, 2, MidpointRounding.AwayFromZero) in exact integer cents. */
export function computeQuoteLineCents(quantity: number, unitPrice: number): bigint {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0n
  const qtyMilli = toScaledBigInt(quantity, 3)
  const priceCents = toScaledBigInt(unitPrice, 2)
  const raw = qtyMilli * priceCents
  const absRaw = raw < 0n ? -raw : raw
  const cents = (absRaw + 500n) / 1000n
  return raw < 0n ? -cents : cents
}

export const computeQuoteLineAmount = (quantity: number, unitPrice: number): number =>
  Number(computeQuoteLineCents(quantity, unitPrice)) / 100

export const computeQuoteTotal = (lines: readonly QuoteLine[]): number => {
  let totalCents = 0n
  for (const line of lines) {
    totalCents += computeQuoteLineCents(line.quantity, line.unitPrice)
  }
  return Number(totalCents) / 100
}

export const hasAtMostDecimals = (value: number, maxDecimals: number): boolean => {
  if (!Number.isFinite(value)) return false
  const factor = 10 ** maxDecimals
  return Math.abs(Math.round(value * factor) - value * factor) < 1e-6
}

export const resolveUserName = (users: readonly Choice[], userId: string | null | undefined, fallback = '—'): string => {
  if (!userId) return fallback
  return users.find((user) => user.id === userId)?.name ?? fallback
}

export const getStageName = (stages: readonly StageDefinition[], stage: number, completedLabel: string): string => {
  if (stage === 6) return completedLabel
  return stages.find((item) => item.number === stage)?.name ?? `阶段 ${stage}`
}
