import { describe, expect, it } from 'vitest'
import { isUuid } from '@Shared/utils/uuid'
import {
  adoptSelfScores, hasChanges, membersWithResults, newItem, permissions, submissionIssue, toInput, toRows, total,
  type Cycle, type Row, type Workspace,
} from './model'

const row: Row = {
  id: 'a', title: '销售额', weight: 100, requirement: '新增订单', standard: '按回款计分', source: '财务',
  completion: '已完成', selfScore: 112.35, leaderScore: 112.35,
}
const member = { id: 'me', name: '组员甲', position: '销售', rows: [row] }
const cycle: Cycle = {
  version: 2, leaderId: 'leader', planSubmitted: true, resultSubmitted: false, canRevisePlan: false,
  revisingPlan: false, resultChanged: false,
  members: [member],
}
const data: Workspace = {
  selfId: 'me', requestToken: '', teamGroups: [{ id: 'g', name: '一组' }], reviewGroups: [], groupId: 'g',
  isLeader: false, canEdit: true, cycle,
}

describe('月度绩效编辑边界', () => {
  it('查阅、离组历史及其他人的表只读；不能依据历史组长身份放行', () => {
    const readonly = { create: false, manage: false, plan: false, result: false, score: false }
    expect(permissions('review', { ...data, isLeader: true }, 'me')).toEqual(readonly)
    expect(permissions('team', { ...data, selfId: 'leader', canEdit: false }, 'leader')).toEqual(readonly)
    expect(permissions('team', data, 'other')).toEqual(readonly)
    expect(permissions('team', data, 'me')).toMatchObject({ plan: false, result: true, score: false, manage: false })
  })

  it('首次提交结果后只锁定计划，组长仍能给自己和组员评分', () => {
    const leader = { ...data, isLeader: true, selfId: 'leader' }
    expect(permissions('team', { ...leader, cycle: null, canEdit: false }).create).toBe(true)
    expect(permissions('team', { ...leader, cycle: { ...cycle, planSubmitted: false } }, 'me'))
      .toMatchObject({ plan: true, result: false, score: false })
    expect(permissions('team', leader, 'leader')).toMatchObject({ plan: false, result: true, score: true, manage: true })
    expect(permissions('team', { ...leader, cycle: { ...cycle, resultSubmitted: true } }, 'me'))
      .toMatchObject({ plan: false, result: true, score: true, manage: true })
  })

  it('复制仅带计划，生成独立标识；空白草稿、零分与未填分开处理', () => {
    const copied = newItem(row)
    expect(isUuid(copied.id)).toBe(true)
    expect(copied.id).not.toBe(newItem(row).id)
    expect(toRows([copied])).toEqual([{ ...row, id: copied.id, completion: '', selfScore: null, leaderScore: null }])
    expect(toRows([])).toEqual([])
    expect(toRows([{ ...newItem(), weight: '0', selfScore: '0.00' }])?.[0]).toMatchObject({ weight: 0, selfScore: 0, leaderScore: null })
    expect(toRows(Array.from({ length: 51 }, () => newItem()))).toBeNull()
    for (const patch of [{ weight: '100.01' }, { leaderScore: '-1' }, { selfScore: '0.001' },
      { title: '甲'.repeat(201) }, { standard: '乙'.repeat(4001) }]) {
      expect(toRows([{ ...copied, ...patch }])).toBeNull()
    }
  })

  it('采用自评时保留未自评项目的上级得分，零分可采用，排序也计为修改', () => {
    const original = [{ ...toInput(row), selfScore: '' }, { ...toInput(row), id: 'b', selfScore: '0' }]
    const next = adoptSelfScores(original)
    expect(next.map((input) => input.leaderScore)).toEqual(['112.35', '0'])
    expect(hasChanges(next, original)).toBe(true)
    expect(hasChanges([...original].reverse(), original)).toBe(true)
    expect(hasChanges(original.map((input) => ({ ...input })), original)).toBe(false)
  })

  it('修订计划按人计数，单独填写说明、自评零分或上级零分也属于需要清空的结果', () => {
    const blank = { ...row, completion: '', selfScore: null, leaderScore: null }
    expect(membersWithResults({ ...cycle, members: [
      { ...member, rows: [blank] }, { ...member, id: 'b', rows: [row, { ...blank, id: 'b', selfScore: 0 }] },
      { ...member, id: 'c', rows: [{ ...blank, completion: '已完成' }] },
      { ...member, id: 'd', rows: [{ ...blank, selfScore: 0 }] }, { ...member, id: 'e', rows: [{ ...blank, leaderScore: 0 }] },
    ] })).toBe(4)
  })
})

describe('全组提交条件', () => {
  it('不能跳过或直接覆盖计划，已提交结果有修改时可重提', () => {
    expect(submissionIssue({ ...cycle, planSubmitted: false }, 'result')).toBeTruthy()
    expect(submissionIssue(cycle, 'plan')).toBeTruthy()
    expect(submissionIssue({ ...cycle, resultSubmitted: true }, 'result')).toBeTruthy()
    expect(submissionIssue({ ...cycle, resultSubmitted: true, resultChanged: true }, 'result')).toBeUndefined()
  })

  it('逐人按百分之一合计，空计划、零权重和缺失的必填项不能通过', () => {
    const check = (weights: number[]) => submissionIssue({ ...cycle, planSubmitted: false, members: [member, {
      ...member, name: '组员乙', rows: weights.map((weight, index) => ({ ...row, id: String(index), weight })),
    }] }, 'plan')
    expect(check([33.33, 33.33, 33.34])).toBeUndefined()
    expect(check([99.99])).toContain('组员乙')
    expect(check([100, 0])).toContain('组员乙')
    expect(check([])).toContain('组员乙')
    const blank = { ...cycle, planSubmitted: false, members: [{ ...member, rows: [{ ...row, source: '  ' }] }] }
    expect(submissionIssue(blank, 'plan')).toContain('数据来源')
    const unfinished = { ...cycle, members: [{ ...member, rows: [{ ...row, completion: '  ' }] }] }
    expect(submissionIssue(unfinished, 'result')).toContain('完成情况')
    expect(submissionIssue({ ...cycle, resultSubmitted: true }, 'plan')).toBeTruthy()
  })

  it('允许超分，不能用相等的总分代替逐项一致，双方未填也不算一致', () => {
    expect(submissionIssue(cycle, 'result')).toBeUndefined()
    const rows = [{ ...row, weight: 50, selfScore: 60, leaderScore: 55 }, { ...row, id: 'b', weight: 50, selfScore: 55, leaderScore: 60 }]
    expect(total(rows, 'leaderScore')).toBe(total(rows, 'selfScore'))
    expect(submissionIssue({ ...cycle, members: [{ ...member, rows }] }, 'result')).toContain('第 1 项')
    expect(submissionIssue({ ...cycle, members: [{ ...member, rows: [{ ...row, selfScore: null, leaderScore: null }] }] }, 'result')).toBeTruthy()
  })
})
