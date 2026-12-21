import type { ChannelOption } from '@Features/channels/public/options'
import type {
  Choice, ContactChoice, Discovery, ProjectAttributes, ProjectDetail, ProjectIdentity, ProjectMetadata, SalesLead, StageData, StageDefinition,
} from '../api/projectApi'

type IdentityDraft = Pick<ProjectIdentity, 'name' | 'customerId' | 'ownerId'> & Pick<ProjectDetail, 'contacts' | 'channels'> & {
  [K in keyof ProjectAttributes]: ProjectAttributes[K] | null
} & { opportunityAmount: string }

export function initialIdentity(meta: ProjectMetadata, source?: ProjectDetail | SalesLead): IdentityDraft {
  const project = source && 'stage' in source ? source : undefined
  return {
    name: source?.name ?? '',
    customerId: source?.customerId ?? '',
    contacts: project?.contacts ?? [],
    channels: meta.canReadChannels ? (project ? project.channels : []) : null,
    ownerId: meta.isAdmin && source ? source.ownerId : meta.userId,
    projectStatus: project ? project.projectStatus : null,
    projectType: project ? project.projectType : null,
    expectedSigningDate: project ? project.expectedSigningDate : null,
    opportunityAmount: project ? String(project.opportunityAmount) : '',
  }
}

export function projectAmount(value: string) {
  const raw = value.trim()
  if (!/^\d+$/.test(raw)) return null
  const amount = Number(raw)
  return amount >= 1 && amount <= 9_999_999_999 ? amount : null
}

/** Only IDs are editable. A hidden selection is not a request to clear the links. */
export function identityFields({ contacts, channels, ...fields }: IdentityDraft, canReadChannels: boolean) {
  return {
    ...fields,
    contactIds: contacts.map(({ id }) => id),
    ...(canReadChannels && channels && { channelIds: channels.map(({ id }) => id) }),
  }
}

export function projectInput(draft: IdentityDraft, canReadChannels: boolean): ProjectIdentity | null {
  const { projectStatus, projectType, expectedSigningDate } = draft
  const opportunityAmount = projectAmount(draft.opportunityAmount)
  const fields = identityFields(draft, canReadChannels)
  if (!draft.name.trim() || !draft.customerId || !fields.contactIds.length || !draft.ownerId ||
    !projectStatus || !projectType || !expectedSigningDate || opportunityAmount === null) return null
  return { ...fields, name: draft.name.trim(), projectStatus, projectType, expectedSigningDate, opportunityAmount }
}

export function chooseCustomer(input: IdentityDraft, customerId: string): IdentityDraft {
  return input.customerId === customerId ? input : { ...input, customerId, contacts: [], channels: input.channels ? [] : null }
}

function choiceLabel(item: Choice | ContactChoice | ChannelOption) {
  if ('fullName' in item) return item.fullName
  return 'position' in item && item.position ? `${item.name} · ${item.position}` : item.name
}

/** Keep snapshots for removable pills, never as newly selectable customer links. */
export function projectChoices<T extends Choice | ChannelOption>(
  available: T[] | undefined, selected: T[], unavailable: string,
) {
  const byId = new Map(available?.map((item) => [item.id, item]))
  const missing = selected.filter(({ id }) => !byId.has(id))
  const names = new Map<string, number>()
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

export type StageDraft = StageData & Discovery

export function stageDraft(project: ProjectDetail, stage: StageDefinition): StageDraft {
  const saved = project.content.stages[stage.number]
  return {
    fields: Object.fromEntries(stage.fields.map((key) => [key, saved?.fields[key] ?? ''])),
    completedTasks: stage.tasks.filter((task) => saved?.completedTasks.includes(task)),
    requirement: project.content.requirement,
    budget: project.content.budget,
  }
}

export function stageCommand(project: ProjectDetail, draft: StageDraft) {
  const { fields, completedTasks, requirement, budget } = draft
  return {
    version: project.version, stage: project.stage, fields, completedTasks,
    ...(project.stage === 1 && { requirement, budget }),
  }
}

export function projectSteps(project: ProjectDetail, meta: ProjectMetadata) {
  return project.stagePath.map((id) => meta.stages.find((stage) => stage.number === id)!)
}

export function stageRollback(project: ProjectDetail, meta: ProjectMetadata) {
  const position = project.stagePath.indexOf(project.stage)
  if (project.result !== 'open' || position < 1 || (!meta.isAdmin && meta.userId !== project.ownerId)) return null
  const targets = projectSteps(project, meta).slice(0, position)
  const { quotes } = project.content
  return { targets, pending: quotes.some((quote) => quote.status === 'pending'), approved: quotes.some((quote) => quote.status === 'approved') }
}

export function stageGaps(stage: StageDefinition, draft: StageDraft) {
  const required = stage.fields.map((field) => draft.fields[field])
  if (stage.number === 1) required.push(draft.requirement, draft.budget)
  return {
    fields: required.filter((value) => !value?.trim()).length,
    tasks: stage.tasks.filter((task) => !draft.completedTasks.includes(task)).length,
  }
}

export function projectQuery(page: number, search: string, mine: boolean, stage: number, result: string) {
  const params = new URLSearchParams({ page: String(page) })
  if (search) params.set('search', search)
  if (mine) params.set('mine', 'true')
  if (stage) params.set('stage', String(stage))
  if (result) params.set('result', result)
  return params.toString()
}
