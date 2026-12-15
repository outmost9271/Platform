import type { Discovery, ProjectDetail, ProjectIdentity, ProjectMetadata, SalesLead, StageData, StageDefinition } from './projectApi'

type IdentityDraft = Omit<ProjectIdentity, 'opportunityAmount'> & { opportunityAmount: string }

export function initialIdentity(meta: ProjectMetadata, source?: ProjectDetail | SalesLead): IdentityDraft {
  return {
    name: source?.name ?? '',
    customerId: source?.customerId ?? '',
    contactId: source && 'contactId' in source ? source.contactId ?? '' : '',
    ownerId: meta.isAdmin && source ? source.ownerId : meta.userId,
    opportunityAmount: source && 'opportunityAmount' in source ? source.opportunityAmount.toFixed(2) : '',
  }
}

// Check the original digits before numeric conversion can hide extra decimal places.
export function validOpportunityAmount(raw: string) {
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw.trim()) && Number(raw) <= 9_999_999_999.99
}

export function projectInput(draft: IdentityDraft): ProjectIdentity | null {
  const raw = draft.opportunityAmount.trim()
  if (raw && !validOpportunityAmount(raw)) return null
  const opportunityAmount = Number(raw)
  return { ...draft, name: draft.name.trim(), opportunityAmount }
}

export function chooseCustomer(input: IdentityDraft, customerId: string) {
  return input.customerId === customerId ? input : { ...input, customerId, contactId: '' }
}

export type StageDraft = StageData & Discovery

export function stageDraft(project: ProjectDetail, stage: StageDefinition): StageDraft {
  const saved = project.content.stages[stage.number]
  return {
    fields: Object.fromEntries(stage.fields.map((key) => [key, saved?.fields[key] ?? ''])),
    completedTasks: stage.tasks.filter((task) => saved?.completedTasks.includes(task)),
    requirement: project.content.requirement,
    budget: project.content.budget,
    expectedDate: project.expectedDate,
  }
}

export function stageCommand(project: ProjectDetail, draft: StageDraft) {
  const { fields, completedTasks, requirement, budget, expectedDate } = draft
  return {
    version: project.version, stage: project.stage, fields, completedTasks,
    ...(project.stage === 1 && { requirement, budget, expectedDate }),
  }
}

export function stageGaps(stage: StageDefinition, draft: StageDraft) {
  const required = stage.number === 1 ? [draft.requirement, draft.budget, draft.expectedDate] : stage.fields.map((field) => draft.fields[field])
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
