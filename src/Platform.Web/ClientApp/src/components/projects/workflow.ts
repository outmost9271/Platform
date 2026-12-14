import type { Discovery, ProjectDetail, ProjectIdentity, ProjectMetadata, SalesLead, StageData, StageDefinition } from './projectApi'

export function initialIdentity(meta: ProjectMetadata, source?: ProjectDetail | SalesLead): ProjectIdentity {
  return {
    name: source?.name ?? '',
    customerId: source?.customerId ?? '',
    contactId: source && 'contactId' in source ? source.contactId ?? '' : '',
    ownerId: meta.isAdmin && source ? source.ownerId : meta.userId,
  }
}

export function chooseCustomer(input: ProjectIdentity, customerId: string) {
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
