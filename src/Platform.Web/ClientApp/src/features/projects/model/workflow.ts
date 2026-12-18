import type { Discovery, ProjectDetail, ProjectIdentity, ProjectMetadata, ProjectSelections, SalesLead, StageData, StageDefinition } from '../api/projectApi'

type IdentityDraft = Omit<ProjectIdentity, keyof ProjectSelections | 'opportunityAmount'> & ProjectSelections & { opportunityAmount: string }

export function initialIdentity(meta: ProjectMetadata, source?: ProjectDetail | SalesLead): IdentityDraft {
  const project = source && 'contactId' in source ? source : undefined
  return {
    name: source?.name ?? '',
    customerId: source?.customerId ?? '',
    contactId: project?.contactId ?? '',
    ownerId: meta.isAdmin && source ? source.ownerId : meta.userId,
    projectStatus: project?.projectStatus ?? null,
    projectType: project?.projectType ?? null,
    expectedSigningDate: project?.expectedSigningDate ?? null,
    opportunityAmount: project?.opportunityAmount.toString() ?? '',
  }
}

export function projectAmount(value: string) {
  const raw = value.trim()
  if (!/^\d+$/.test(raw)) return null
  const amount = Number(raw)
  return amount >= 1 && amount <= 9_999_999_999 ? amount : null
}

export function projectInput(draft: IdentityDraft): ProjectIdentity | null {
  const { projectStatus, projectType, expectedSigningDate } = draft
  const opportunityAmount = projectAmount(draft.opportunityAmount)
  if (!projectStatus || !projectType || !expectedSigningDate || opportunityAmount === null) return null
  return { ...draft, name: draft.name.trim(), projectStatus, projectType, expectedSigningDate, opportunityAmount }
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
  }
}

export function stageCommand(project: ProjectDetail, draft: StageDraft) {
  const { fields, completedTasks, requirement, budget } = draft
  return {
    version: project.version, stage: project.stage, fields, completedTasks,
    ...(project.stage === 1 && { requirement, budget }),
  }
}

export function stageRollback(project: ProjectDetail, meta: ProjectMetadata) {
  if (project.result !== 'open' || project.stage < 2 || project.stage > 5 ||
    (!meta.isAdmin && meta.userId !== project.ownerId)) return null
  const targets = meta.stages.filter(({ number }) => number >= 1 && number < project.stage)
  if (!targets.length) return null
  const { quotes } = project.content
  return { targets, pending: quotes.some((quote) => quote.status === 'pending'), needsApproval: quotes.at(-1)?.status === 'approved' }
}

export function stageGaps(stage: StageDefinition, draft: StageDraft) {
  const required = stage.number === 1 ? [draft.requirement, draft.budget] : stage.fields.map((field) => draft.fields[field])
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
