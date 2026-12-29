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
export type Member = Person & { rows: Row[]; published: Row[] | null }
export type Cycle = {
  version: number
  leaderId: string
  planSubmitted: boolean
  resultSubmitted: boolean
  planChanged: boolean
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
  return {
    create: team && isLeader && !cycle,
    submit: leader && !!cycle,
    plan: personal && !!cycle && !cycle.resultSubmitted,
    result: personal && !!cycle?.planSubmitted,
    score: leader && !!cycle?.planSubmitted,
  }
}

export function toInput(row: Row): InputRow {
  return { ...row, weight: String(row.weight ?? ''), selfScore: String(row.selfScore ?? ''), leaderScore: String(row.leaderScore ?? '') }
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

export type Submission = { stage: Stage; label: string; overwrite: boolean }

// Only saved group-wide changes decide what the leader can publish next.
export function nextSubmission(cycle: Cycle): Submission | null {
  if (cycle.resultSubmitted) return cycle.resultChanged
    ? { stage: 'result', label: '重新提交全组结果', overwrite: true } : null
  if (!cycle.planSubmitted) return { stage: 'plan', label: '提交全组计划', overwrite: false }
  if (cycle.planChanged) return { stage: 'plan', label: '重新提交全组计划', overwrite: true }
  return { stage: 'result', label: '提交全组结果', overwrite: false }
}

export function submissionIssue(cycle: Cycle, stage: Stage) {
  if (stage === 'plan' && cycle.resultSubmitted) return '结果已提交，计划已锁定。'
  if (stage === 'result' && (!cycle.planSubmitted || cycle.planChanged)) return '请先提交全组最新计划。'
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

export const canRemove = (row: InputRow, canScore: boolean) => canScore || row.leaderScore === ''

// A plan restore may change order and membership, never the results of retained items.
// Returning null blocks removal of a newly scored item even via bulk restore.
export function restoreInputs(inputs: InputRow[], published: Row[], stage: Stage, canScore: boolean): InputRow[] | null {
  const snapshot = new Map(published.map((row) => [row.id, toInput(row)]))
  if (stage === 'result') return inputs.map((row) => {
    const saved = snapshot.get(row.id)
    return saved ? { ...row, completion: saved.completion, selfScore: saved.selfScore,
      leaderScore: canScore ? saved.leaderScore : row.leaderScore } : row
  })
  if (inputs.some((row) => !snapshot.has(row.id) && !canRemove(row, canScore))) return null
  const current = new Map(inputs.map((row) => [row.id, row]))
  return Array.from(snapshot.values(), (plan) => {
    const row = current.get(plan.id)
    return { ...plan, completion: row?.completion ?? '', selfScore: row?.selfScore ?? '', leaderScore: row?.leaderScore ?? '' }
  })
}
