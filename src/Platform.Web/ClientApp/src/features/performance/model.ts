import { newUuid } from '@Shared/utils/uuid'

export type View = 'team' | 'review'
export type Stage = 'plan' | 'result'
export type Choice = { id: string; name: string }
export type Person = Choice & { position: string }
export type Row = {
  id: string
  title: string
  weight: number | null
  requirement: string
  standard: string
  source: string
  completion: string
  selfScore: number | null
  leaderScore: number | null
}
export type Member = Person & { rows: Row[]; lastSubmittedRows: Row[] | null }
export type Cycle = {
  version: number
  leaderId: string
  planSubmitted: boolean
  resultSubmitted: boolean
  canRevisePlan: boolean
  revisingPlan: boolean
  resultChanged: boolean
  members: Member[]
}
export type Workspace = {
  selfId: string
  requestToken: string
  teamGroups: Choice[]
  reviewGroups: Choice[]
  groupId: string | null
  isLeader: boolean
  canEdit: boolean
  cycle: Cycle | null
}

export const itemLimit = 50
export const titleLimit = 200
export const textLimit = 4000
export type Amount = 'weight' | 'selfScore' | 'leaderScore'
// Keep typed decimal text (including incomplete or invalid input) until an explicit save.
export type InputRow = Record<keyof Row, string>
export type UpdateInputs = (update: (rows: InputRow[]) => InputRow[]) => void

export function hasChanges(inputs: InputRow[], original: InputRow[]) {
  return inputs.length !== original.length || inputs.some((row, index) => row !== original[index] &&
    (Object.keys(row) as (keyof Row)[]).some((key) => row[key] !== original[index][key]))
}

export function permissions(view: View, data: Workspace, memberId?: string) {
  const { cycle, canEdit, isLeader, selfId } = data
  const team = view === 'team' && !!data.groupId
  const leader = team && canEdit && isLeader
  const personal = team && canEdit && (leader || selfId === memberId)
  const fillingResults = !!cycle?.planSubmitted
  return {
    create: team && isLeader && !cycle,
    manage: leader && !!cycle,
    plan: personal && !!cycle && !cycle.planSubmitted,
    result: personal && fillingResults,
    score: leader && fillingResults,
  }
}

export function toInput(row: Row): InputRow {
  return { ...row, weight: String(row.weight ?? ''), selfScore: String(row.selfScore ?? ''), leaderScore: String(row.leaderScore ?? '') }
}

// Compare raw editor values, not validated rows: even an unfinished number must be recoverable.
export function restoreTarget(cycle: Cycle, member: Member, inputs: InputRow[], rights: ReturnType<typeof permissions>) {
  const submitted = member.lastSubmittedRows
  if (!submitted) return null
  if (cycle.revisingPlan && rights.plan) return submitted.map(toInput)
  if (!cycle.resultSubmitted || !rights.result) return null

  const byId = new Map(submitted.map((row) => [row.id, toInput(row)]))
  return inputs.map((current) => {
    const previous = byId.get(current.id)
    return previous ? { ...current, completion: previous.completion, selfScore: previous.selfScore,
      leaderScore: rights.score ? previous.leaderScore : current.leaderScore } : current
  })
}

export function newItem(plan?: Row): InputRow {
  return {
    id: newUuid(), title: plan?.title ?? '', weight: String(plan?.weight ?? ''),
    requirement: plan?.requirement ?? '', standard: plan?.standard ?? '', source: plan?.source ?? '',
    completion: '', selfScore: '', leaderScore: '',
  }
}

export function amountError(value: string, field: Amount) {
  if (value === '') return
  if (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(Number(value))) return '请填非负数，最多两位小数'
  if (field === 'weight' && Number(value) > 100) return '权重不能超过 100%'
  if (field !== 'weight' && Number(value) > 999999999.99) return '分值整数部分最多九位'
}

const numberOrNull = (value: string) => value === '' ? null : Number(value)

export function toRows(inputs: InputRow[]): Row[] | null {
  if (inputs.length > itemLimit || inputs.some((row) => amountError(row.weight, 'weight') || amountError(row.selfScore, 'selfScore') ||
    amountError(row.leaderScore, 'leaderScore') || row.title.length > titleLimit ||
    [row.requirement, row.standard, row.source, row.completion].some((value) => value.length > textLimit))) return null
  return inputs.map((row) => ({
    ...row, weight: numberOrNull(row.weight), selfScore: numberOrNull(row.selfScore), leaderScore: numberOrNull(row.leaderScore),
  }))
}

// Only sum filled cells. Zero is an actual score, unlike an empty column.
export function total(rows: Row[], field: Amount) {
  const values = rows.map((row) => row[field]).filter((value) => value !== null)
  return values.length ? values.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100 : null
}

function incompletePlan(row: Row) {
  return !row.title.trim() || !row.requirement.trim() || !row.standard.trim() || !row.source.trim()
}

function incompleteResult(row: Row) {
  return !row.completion.trim() || row.selfScore === null || row.selfScore !== row.leaderScore
}

export function membersWithResults(cycle: Cycle) {
  return cycle.members.filter((member) => member.rows.some((row) =>
    row.completion !== '' || row.selfScore !== null || row.leaderScore !== null)).length
}

export function submissionLabel(cycle: Cycle) {
  if (!cycle.planSubmitted) return cycle.revisingPlan ? '重新提交全组计划' : '提交全组计划'
  return cycle.resultSubmitted ? '重新提交全组结果' : '提交全组结果'
}

export function submissionIssue(cycle: Cycle, stage: Stage) {
  if (cycle.resultSubmitted && !cycle.resultChanged) return '考核结果没有变化，无需重新提交。'
  if (stage === 'plan' && cycle.planSubmitted) return '计划已提交，不能直接覆盖。'
  if (stage === 'result' && !cycle.planSubmitted) return '请先提交全组计划。'
  if (!cycle.members.length) return '当前绩效表没有考核成员。'
  for (const member of cycle.members) {
    const { rows, name } = member
    if (!rows.length || rows.length > itemLimit) return `${name}：请填写 1 至 ${itemLimit} 项考核项目。`
    if (rows.some((row) => row.weight === null || row.weight <= 0) || total(rows, 'weight') !== 100) {
      return `${name}：各项权重须大于 0，合计为 100%。`
    }
    const missing = rows.findIndex(incompletePlan)
    if (missing >= 0) return `${name}：请补全第 ${missing + 1} 项的考核项目、指标要求、评分标准和数据来源。`
    if (stage === 'plan') continue
    const index = rows.findIndex(incompleteResult)
    if (index >= 0) return rows[index].completion.trim()
      ? `${name}：第 ${index + 1} 项的自评得分和上级得分须填写且一致。`
      : `${name}：请填写第 ${index + 1} 项的完成情况。`
  }
}

export function adoptSelfScores(rows: InputRow[]) {
  return rows.map((row) => row.selfScore === '' ? row : { ...row, leaderScore: row.selfScore })
}
