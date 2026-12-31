import type { ChannelOption } from '@Features/partners/public/channelOptions'
import { wanToYuan } from '@Shared/utils/currency'
import { maxLevels, minLevels } from './approvalRoutes'
import { estimatedMargin, estimatedProfitAtMargin } from './quoteMath'
import {
  projectStatuses, type Choice, type ContactChoice, type Discovery, type ProjectDetail, type ProjectIdentity, type ProjectMetadata,
  type ProjectQuote, type ProjectSalesOrder, type ProjectStatus, type ProjectType, type StageData, type StageDefinition,
} from '../api/projectApi'

type ProjectContacts = Pick<ProjectDetail, 'contacts' | 'contactsUnknown'>
type IdentityDraft = ProjectContacts & Pick<ProjectDetail, 'name' | 'customerId' | 'ownerId' | 'channels' | 'isImportant' | 'isLowRisk'> & {
  projectStatus: ProjectStatus | null
  projectType: ProjectType | null
  expectedSigningDate: string | null
  opportunityAmount: string
  /** Keep only the last edited side; the other value follows the opportunity in real time. */
  estimate: { basis: 'profit' | 'margin'; value: string }
}

export function isProjectStatus(value: string | null): value is ProjectStatus {
  return projectStatuses.some(status => status === value)
}

export function initialIdentity(meta: ProjectMetadata, project?: ProjectDetail): IdentityDraft {
  const ownerId = meta.isAdmin && project ? project.ownerId : meta.userId
  return {
    name: project?.name ?? '',
    customerId: project?.customerId ?? '',
    contacts: project?.contacts ?? [],
    contactsUnknown: project?.contactsUnknown ?? false,
    channels: meta.canReadChannels ? (project ? project.channels : []) : null,
    ownerId: meta.users.some(user => user.id === ownerId) ? ownerId : '',
    projectStatus: project && isProjectStatus(project.projectStatus) ? project.projectStatus : null,
    isImportant: project ? project.isImportant : false,
    isLowRisk: project ? project.isLowRisk : false,
    projectType: project ? project.projectType : null,
    expectedSigningDate: project ? project.expectedSigningDate : null,
    opportunityAmount: project?.opportunityAmount?.toString() ?? '',
    estimate: { basis: 'profit', value: project?.estimatedGrossProfit?.toString() ?? '' },
  }
}

export type AmountUnit = 'yuan' | 'wan'

export function projectAmount(value: string, unit: AmountUnit = 'yuan') {
  const raw = value.trim()
  // Validate before converting: a seventh decimal in 万元 is less than one fen.
  const pattern = unit === 'wan' ? /^\d+(\.\d{1,6})?$/ : /^\d+(\.\d{1,2})?$/
  if (!pattern.test(raw)) return null
  const amount = unit === 'wan' ? wanToYuan(raw) : Number(raw)
  return amount >= 0.01 && amount <= 9_999_999_999.99 ? amount : null
}

export function projectAmountError(text: (zh: string, en: string) => string, unit: AmountUnit = 'yuan') {
  return unit === 'wan'
    ? text('请输入 0.000001 至 999999.999999 万元，最多六位小数', 'Enter 0.000001–999999.999999 in 10k CNY, up to six decimals.')
    : text('请输入 0.01 至 9,999,999,999.99 元，最多两位小数', 'Enter CNY 0.01–9,999,999,999.99, up to two decimals.')
}

// Accept pasted display values in the entry form only, without relaxing the amount filters.
function entryNumber(value: string) {
  return value.trim().replace(/[０-９．，％￥]/g, char => char.normalize('NFKC'))
}

export function projectEntryAmount(value: string) {
  const raw = entryNumber(value).replace(/^¥\s*/, '').replace(/\s*元$/, '')
  // Only remove separators after validating every group: 12,50 must not become 1250.
  const grouped = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)
  return projectAmount(grouped ? raw.replaceAll(',', '') : raw)
}

export function projectEstimate(opportunity: number | null, { basis, value }: IdentityDraft['estimate']) {
  const draft = { profit: basis === 'profit' ? value : '', margin: basis === 'margin' ? value : '', estimatedGrossProfit: null }
  if (!value.trim()) return { ...draft, issue: 'missing' }
  const raw = basis === 'margin' ? projectAmount(entryNumber(value).replace(/%$/, '')) : projectEntryAmount(value)
  if (raw === null || (basis === 'margin' && raw > 100)) return { ...draft, issue: basis }
  if (opportunity === null) return { ...draft, issue: 'opportunity' }
  if (basis === 'profit') {
    if (raw > opportunity) return { ...draft, issue: 'excess' }
    return { profit: value, margin: estimatedMargin(opportunity, raw), estimatedGrossProfit: raw, issue: null }
  }
  const amount = estimatedProfitAtMargin(opportunity, raw)
  if (amount === 0) return { ...draft, issue: 'rounding' }
  return { profit: String(amount), margin: value, estimatedGrossProfit: amount, issue: null }
}

// A select value only, never a contact snapshot or an API identifier.
const unknownContactsValue = 'project:contacts-unknown'

export function validProjectContacts({ contacts, contactsUnknown }: ProjectContacts) {
  if (contactsUnknown) return contacts.length === 0
  return contacts.length > 0 && contacts.every(({ id }) => !!id && id !== unknownContactsValue)
}

/** A hidden selection is not a request to clear the links. */
export function identityFields({ contacts, channels, ...fields }: IdentityDraft, canReadChannels: boolean) {
  return {
    ...fields,
    contactIds: contacts.map(({ id }) => id),
    ...(canReadChannels && channels && { channelIds: channels.map(({ id }) => id) }),
  }
}

export function projectInput(draft: IdentityDraft, canReadChannels: boolean): ProjectIdentity | null {
  const { projectStatus, projectType, expectedSigningDate } = draft
  const opportunityAmount = projectEntryAmount(draft.opportunityAmount)
  const { estimate, ...fields } = identityFields(draft, canReadChannels)
  const { estimatedGrossProfit } = projectEstimate(opportunityAmount, estimate)
  if (!draft.name.trim() || !draft.customerId || !validProjectContacts(draft) || !draft.ownerId ||
    !isProjectStatus(projectStatus) || !projectType || !expectedSigningDate ||
    opportunityAmount === null || estimatedGrossProfit === null) return null
  return { ...fields, name: draft.name.trim(), projectStatus, projectType, expectedSigningDate, opportunityAmount, estimatedGrossProfit }
}

export function chooseProjectStatus(input: IdentityDraft, projectStatus: ProjectStatus | null): IdentityDraft {
  return { ...input, projectStatus, isLowRisk: projectStatus === 'sprint' && input.isLowRisk }
}

export function chooseCustomer(input: IdentityDraft, customerId: string): IdentityDraft {
  return input.customerId === customerId ? input : { ...input, customerId, contacts: [], contactsUnknown: false, channels: input.channels ? [] : null }
}

function choiceLabel(item: Choice | ContactChoice | ChannelOption) {
  if ('fullName' in item) return item.fullName
  return 'position' in item && item.position ? `${item.name} · ${item.position}` : item.name
}

/** Keep snapshots for removable pills, never as newly selectable customer links. */
export function projectChoices<T extends Choice | ChannelOption>(
  available: T[] | undefined, selected: T[], unavailable: string, reservedLabel?: string,
) {
  const byId = new Map(available?.map((item) => [item.id, item]))
  const missing = selected.filter(({ id }) => !byId.has(id))
  const names = new Map<string, number>()
  if (reservedLabel) names.set(reservedLabel, 1)
  const data = [...(available ?? []), ...missing].map((item) => {
    const name = choiceLabel(item)
    const count = (names.get(name) ?? 0) + 1
    names.set(name, count)
    const label = count > 1 ? `${name} (${count})` : name
    return { value: item.id, label: available && !byId.has(item.id) ? `${label} (${unavailable})` : label }
  })
  const value = selected.map(({ id }) => id)
  const invalid = !!available && missing.length > 0
  for (const item of missing) byId.set(item.id, item)
  return { data, value, invalid, select: (ids: string[]) => ids.map((id) => byId.get(id)!) }
}

/** Only the project identity editor offers an alternative to selecting real contacts. */
export function projectContactChoices(
  available: Choice[] | undefined, { contacts, contactsUnknown }: ProjectContacts, unavailable: string, unknown: string,
) {
  const choices = projectChoices(available, contacts, unavailable, unknown)
  if (available || contactsUnknown) choices.data.push({ value: unknownContactsValue, label: unknown })
  return {
    data: choices.data,
    value: contactsUnknown ? [unknownContactsValue] : choices.value,
    invalid: choices.invalid,
    select(ids: string[]): ProjectContacts {
      // The multiselect reports both values on a switch. The newly selected side wins.
      if (ids.includes(unknownContactsValue) && (!contactsUnknown || ids.length === 1)) {
        return { contacts: [], contactsUnknown: true }
      }
      return { contacts: choices.select(ids.filter(id => id !== unknownContactsValue)), contactsUnknown: false }
    },
  }
}

export const closingStage = 6
export const closedStage = 7
export type StageDraft = StageData & Discovery

export function stageDraft(project: ProjectDetail, stage: StageDefinition): StageDraft {
  const saved = project.content.stages[stage.number]
  const fields = Object.fromEntries(stage.fields.map((key) => [key, saved?.fields?.[key] ?? '']))
  if (stage.number === closingStage) {
    if (project.result !== 'open') fields.项目结果 = project.result
    // A win saved before rollback cannot be reused for early closing.
    else if (project.content.earlyClosingFrom != null && fields.项目结果 === 'won') fields.项目结果 = ''
  }
  return {
    fields,
    completedTasks: stage.tasks.filter((task) => saved?.completedTasks?.includes(task)),
    requirement: project.content.requirement,
    budget: project.content.budget,
    ...(stage.number === closingStage && project.result === 'open' && fields.项目结果 === 'won' && project.salesOrders !== null &&
      { salesOrderIds: saved?.salesOrderIds ?? [] }),
  }
}

export function stageCommand(project: ProjectDetail, draft: StageDraft) {
  const { fields, completedTasks, requirement, budget } = draft
  return {
    version: project.version, stage: project.stage, fields, completedTasks,
    ...(project.stage === 1 && { requirement, budget }),
    ...(project.stage === closingStage && project.content.earlyClosingFrom == null && fields.项目结果 === 'won' &&
      { salesOrderIds: draft.salesOrderIds ?? [] }),
  }
}

/** Align CRM decimal strings within each currency, without floating-point conversion or partial totals. */
export function orderTotals(orders: readonly Pick<ProjectSalesOrder, 'amount' | 'currency'>[]) {
  const totals = new Map<string, { units: bigint; scale: number }>()
  const unspecified = orders.every(order => !order.currency?.trim())
  for (const { amount, currency: rawCurrency } of orders) {
    const currency = rawCurrency?.trim() ?? ''
    const match = /^(-?\d+)(?:\.(\d+))?$/.exec(amount ?? '')
    if ((!currency && !unspecified) || !match) return null
    const [, integer, fraction = ''] = match
    const previous = totals.get(currency) ?? { units: 0n, scale: 2 }
    const scale = Math.max(previous.scale, fraction.length)
    const units = previous.units * 10n ** BigInt(scale - previous.scale) + BigInt(integer + fraction.padEnd(scale, '0'))
    totals.set(currency, { units, scale })
  }
  return Array.from(totals, ([currency, { units, scale }]) => {
    const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, '0')
    const total = `${units < 0n ? '-' : ''}${digits.slice(0, -scale)}.${digits.slice(-scale)}`
    return currency ? `${total} ${currency}` : total
  })
}

type Journey = Pick<ProjectDetail, 'stage' | 'stagePath' | 'result'> & {
  content: Pick<ProjectDetail['content'], 'earlyClosingFrom'>
}

/** Number the original path before hiding skipped stages. Leaving early does not complete the source. */
export function projectSteps(project: Journey, meta: Pick<ProjectMetadata, 'stages'>) {
  const { earlyClosingFrom } = project.content
  const closed = project.result !== 'open'
  const current = closed ? closingStage : project.stage
  const position = project.stagePath.indexOf(current)
  return project.stagePath.map((number, index) => ({
    stage: meta.stages.find(stage => stage.number === number)!,
    ordinal: index + 1,
    current: number === current,
    future: index > position,
    done: number !== earlyClosingFrom && (closed || index < position),
  })).filter(({ stage }) => earlyClosingFrom == null || stage.number <= earlyClosingFrom || stage.number === closingStage)
}

export function projectQuotes(quotes: readonly ProjectQuote[]) {
  // Display the most recent saved items independently of approval status.
  const latestSaved = quotes.findLast(quote => quote.lines.length > 0)
  // Match SalesProjectRules.ApprovedQuote: a second active candidate makes the result ambiguous.
  const active = quotes.filter(quote => quote.status === 'approved' || quote.status === 'pending')
  const candidate = active.length === 1 ? active[0] : undefined
  const validAmount = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1_000_000_000_000 && Number(value.toFixed(2)) === value
  const approved = candidate?.status === 'approved' && candidate.withdrawnAt === null && candidate.total > 0 &&
    (candidate.kind === 'simple' ? validAmount(candidate.total) && validAmount(candidate.costTotal) : candidate.lines.length > 0) &&
    candidate.steps.length >= minLevels && candidate.steps.length <= maxLevels &&
    candidate.steps.every(step => step.status === 'approved') ? candidate : undefined
  return { latestSaved, approved, pending: active.find(quote => quote.status === 'pending') }
}

export function stageRollback(project: ProjectDetail, meta: ProjectMetadata) {
  if (project.result !== 'open' || (!meta.isAdmin && meta.userId !== project.ownerId)) return null
  const targets = projectSteps(project, meta).filter(step => !step.current && !step.future).map(step => step.stage)
  if (!targets.length) return null
  const { pending, approved } = projectQuotes(project.content.quotes)
  return { targets, pending: !!pending, approved }
}

export function stageGaps(stage: StageDefinition, draft: StageDraft) {
  const missingFields = stage.fields.filter(key => !draft.fields[key]?.trim())
  if (stage.number === 1) {
    if (!draft.budget?.trim()) missingFields.unshift('预算或资金情况')
    if (!draft.requirement?.trim()) missingFields.unshift('客户需求')
  }
  const missingTasks = stage.tasks.filter(task => !draft.completedTasks.includes(task))
  return { fields: missingFields.length, tasks: missingTasks.length, missingFields, missingTasks }
}
