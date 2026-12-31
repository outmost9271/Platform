import axios from 'axios'
import type { KeyedMutator } from 'swr'
import type { ChannelOption } from '@Features/partners/public/channelOptions'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { maxLevels, minLevels } from '../model/approvalRoutes'

export const projectsBaseUrl = '/api/sales-projects'
export const projectsPageSize = 20

export type ProjectResult = 'open' | 'won' | 'lost' | 'invalid'
export type QuoteStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'withdrawn'
export type ApprovalStepStatus = 'waiting' | 'pending' | 'approved' | 'rejected' | 'skipped'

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

export type StageLayout = 'horizontal' | 'vertical'

export interface ProjectMetadata {
  stageLayout: StageLayout
  requestToken: string
  userId: string
  isAdmin: boolean
  canApprove: boolean
  canReadChannels: boolean
  stages: StageDefinition[]
  users: Choice[]
  /** Includes inactive owners for filtering, not for new assignments. */
  filterUsers?: Choice[]
}

export const projectStatuses = ['committed', 'sprint', 'highRisk'] as const
export type ProjectStatus = typeof projectStatuses[number]
export type ProjectType = 'initialContact' | 'other' | 'under100k' | 'renewal'

interface ProjectAttributes {
  contactsUnknown: boolean
  opportunityAmount: number
  estimatedGrossProfit: number
  projectStatus: ProjectStatus
  isImportant: boolean
  isLowRisk: boolean
  projectType: ProjectType
  expectedSigningDate: string
}

export interface ProjectIdentity extends ProjectAttributes {
  name: string
  customerId: string
  contactIds: string[]
  channelIds?: string[]
  ownerId: string
}

export interface ContactChoice extends Choice {
  position: string | null
}

export interface Discovery {
  requirement: string
  budget: string
}

export interface StageData {
  fields: Record<string, string>
  completedTasks: string[]
  /** A saved win can still reference orders that are no longer selectable. */
  salesOrderIds?: string[]
}

export interface ProjectSalesOrder {
  id: string
  number: string | null
  name: string | null
  projectName: string | null
  orderDate: string | null
  amount: string | null
  currency: string | null
  status: string | null
}

export type QuoteCategory = 'gateway' | 'cloud' | 'service'
export type PricingMode = 'discount' | 'categoryTotal' | 'total'
export type QuotePricing = {
  mode: PricingMode
  /** Required vendor discounts, recorded independently of purchase and sales amounts. */
  rates: Record<QuoteCategory, number>
} & Record<QuoteCategory | 'total', number>

export interface QuoteLine {
  groupKey: number
  category: QuoteCategory
  /** Allocated sales amount, not reconstructed from rounded unit prices in total modes. */
  amount: number
  product: string
  name: string
  specification: string
  quantity: number
  unit: string
  /** Actual tax-inclusive purchase price. */
  costPrice: number
  /** Our sale, not the vendor's unit price. */
  unitPrice: number
  taxRate: string
  remark: string
}

/** Plain non-price cells from the nine-column contract. No original file or executable content. */
export interface ContractRow {
  kind: 'group' | 'item' | 'note' | 'blank'
  number: string
  name: string
  specification: string
  quantity: string
  unit: string
  taxRate: string
  remark: string
  height: number | null
  merged: boolean
}

export interface QuotePartnerInput {
  /** Null preserves a masked reference at its existing position. */
  channelId: string | null
  amount: number
  roles: string[]
}

export interface QuotePartner extends QuotePartnerInput {
  /** Snapshot resolved by the server, never accepted as part of a write. */
  name: string | null
}

export interface ApprovalStep {
  label: string
  userId: string
  userName: string
  status: ApprovalStepStatus
  opinion: string
  decidedAt: number | null
}

export interface ProjectQuote {
  kind?: 'standard' | 'simple'
  allowSelfApproval?: boolean
  note: string
  lines: QuoteLine[]
  contractRows?: ContractRow[] | null
  partners: QuotePartner[]
  companyRoles: string[]
  /** Zero is our company; downstream companies are numbered in signing order. */
  winningTier: number
  pricing: QuotePricing
  costTotal: number
  total: number
  id: string
  code: string
  projectName: string
  status: QuoteStatus
  submittedBy: string | null
  submittedByName: string
  submittedAt: number | null
  withdrawnBy: string | null
  withdrawnByName: string
  withdrawnAt: number | null
  customerName: string
  approvalRouteId: string | null
  approvalRouteName: string | null
  steps: ApprovalStep[]
}

export interface ProjectFollowUpOptions {
  version: number
  contacts: ContactChoice[]
  channels: (ChannelOption & { contacts: ContactChoice[] })[] | null
}

export interface ProjectFollowUpPeople {
  contacts: Choice[]
  channels: (ChannelOption & { contacts: Choice[] })[] | null
}

export interface ProjectFollowUp extends ProjectFollowUpPeople {
  id: string
  date: string
  content: string
  nextPlan: string
  userId: string
  userName: string
  createdAt: number
}

export interface ProjectEvent {
  time: number
  userId: string
  userName: string
  type: string
  description: string
}

export interface ProjectSummary extends ProjectAttributes {
  id: string
  code: string
  name: string
  stage: number
  /** Editable stages including the closing form, excluding the final read-only state. */
  stagePath: number[]
  result: ProjectResult
  contacts: Choice[]
  channels: ChannelOption[] | null
  updatedAt: number
  ownerId: string
  customerName: string
  ownerName: string
}

export interface ProjectDetail extends ProjectSummary {
  customerId: string
  completedDate: string | null
  createdAt: number
  version: number
  allowedProjectTypes: ProjectType[]
  stageReady: boolean
  canComplete: boolean
  /** Valid draft or linked orders; null when the viewer lacks sales-order access. */
  salesOrders: ProjectSalesOrder[] | null
  content: {
    /** Stage ID before early closing, not its display position; cleared on rollback. */
    earlyClosingFrom?: number
    requirement: string
    budget: string
    stages: Record<string, StageData>
    quotes: ProjectQuote[]
    followUps: ProjectFollowUp[]
    events: ProjectEvent[]
    completedBy: string | null
  }
}

export interface ProjectListResponse {
  items: (ProjectSummary & { analysisCount: number })[]
  stageCounts: number[]
  total: number
  /** Across all matching pages, only when isLowRisk is specified. */
  totalOpportunityAmount?: number
  page: number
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
  allowSelfApproval?: boolean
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
      (route.allowSelfApproval !== undefined && typeof route.allowSelfApproval !== 'boolean') ||
      !Array.isArray(route.steps) || route.steps.length < minLevels || route.steps.length > maxLevels) return false
    const reviewers = new Set<string>()
    for (const step of route.steps) {
      if (typeof step?.label !== 'string' || typeof step.userId !== 'string' || !step.userId.trim() || reviewers.has(step.userId)) return false
      reviewers.add(step.userId)
    }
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
  method: 'post' | 'put' | 'delete' = 'post'
): Promise<T> {
  const url = `${projectsBaseUrl}${path}`
  const options = moduleMutationOptions(token)
  if (method === 'delete') return (await axios.delete<T>(url, { ...options, data })).data
  return (await axios[method]<T>(url, data, options)).data
}

export const isApprovalSettingsChanged = (error: unknown) =>
  axios.isAxiosError(error) && error.response?.data?.code === 'approval_settings_changed'
