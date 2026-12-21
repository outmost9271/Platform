import axios from 'axios'
import { describe, expect, it, vi } from 'vitest'
import { changed, emptyText, reportLocation, saveReport, selectedReport, type DailyView } from './report'

const owner = '01900000-0000-7000-8000-000000000001'
const other = '01900000-0000-7000-8000-000000000002'
const today = '2026-02-02'

describe('日报工作区', () => {
  it('保留工单筛选，跨月切换填报人后仍能回到本人', () => {
    const params = new URLSearchParams('q=客户')
    const selected = { date: '2024-02-29', userId: other }
    const next = reportLocation(params, selected, owner)
    expect(selectedReport(next, today, owner)).toEqual(selected)
    expect(next.get('q')).toBe('客户')
    expect(reportLocation(next, { ...selected, userId: owner }, owner).has('userId')).toBe(false)
    expect(params.has('date')).toBe(false)
  })

  it('非法日期和未来日期不进入补写表单', () => {
    for (const date of ['2025-02-29', '2026-02-03', '2026-1-1']) {
      expect(selectedReport(new URLSearchParams({ date, userId: 'unknown' }), today, owner)).toEqual({ date: today, userId: owner })
    }
  })

  it('自动保存只提交本人文本和版本，不清空正在预览的跟进；提交后以服务端快照为准', async () => {
    const view: DailyView = {
      date: '2025-01-01', today, selfId: owner, userId: owner, users: [], report: null, days: [],
      canEdit: true, requestToken: 'csrf', followUps: [{
        id: 'entry', type: 'opportunitySource', customerId: 'customer', customerName: '客户', projectId: null,
        projectName: null, contacts: ['采购'], channels: [], content: '回访', nextPlan: null, breakthroughAchieved: null, createdAt: 1,
      }],
    }
    const input = { ...emptyText, review: '第一行\n第二行' }
    const report = { ...input, version: 1, submittedAt: null, updatedAt: '2026-02-02T00:00:00Z' }
    const put = vi.spyOn(axios, 'put').mockResolvedValueOnce({ data: { report, today, canEdit: true, followUps: [] } })
      .mockResolvedValueOnce({ data: { report: { ...report, version: 2, submittedAt: report.updatedAt, tomorrow: '拜访' }, today, canEdit: true, followUps: [] } })
    try {
      expect(changed(emptyText, null)).toBe(false)
      const draft = await saveReport(view, input, false)
      expect(put.mock.calls[0][1]).toEqual({ ...input, version: 0, date: view.date, userId: owner, submit: false })
      expect(draft.followUps).toEqual(view.followUps)
      expect(draft.days).toEqual([{ date: view.date, submitted: false }])
      expect(changed(input, draft.report)).toBe(false)
      const ready = { ...input, tomorrow: '拜访' }
      expect(changed(ready, draft.report)).toBe(true)
      const submitted = await saveReport(draft, ready, true)
      expect(put.mock.calls[1][1]).toEqual({ ...ready, version: 1, date: view.date, userId: owner, submit: true })
      expect(submitted.days).toEqual([{ date: view.date, submitted: true }])
      expect(submitted.followUps).toEqual([])
    } finally {
      put.mockRestore()
    }
  })
})
