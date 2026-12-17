import { expect, it } from 'vitest'
import { captureReportSave } from './reportSaveConfirmation'
import type { ReportEntry } from '../api/reportsApi'

it('确认时冻结目标内容和日期，后续表单变动不改变待保存内容', () => {
  const goals = { currentGoal: '本次目标', nextGoal: '明日计划' }
  const operation = captureReportSave({
    key: 'daily:2026-12-06:owner',
    mode: 'daily',
    period: '2026-12-06',
    goals,
    sourceDate: '2026-12-04',
  })
  goals.currentGoal = '后来的输入'
  goals.nextGoal = ''
  expect(operation.goals).toEqual({ currentGoal: '本次目标', nextGoal: '明日计划' })
  expect(operation.period).toBe('2026-12-06')
  expect(operation.sourceDate).toBe('2026-12-04')
  expect(operation.report).toBeUndefined()
})

it('更新确认保留原报告身份，后台刷新不把更新变成新增或修改其他记录', () => {
  const report: ReportEntry = {
    mode: 'weekly',
    date: '2026-11-30',
    endDate: '2026-12-06',
    currentGoal: '已保存',
    nextGoal: '',
    author: { id: 'owner', name: '作者', position: '', avatarUrl: null },
  }
  const operation = captureReportSave({
    key: 'weekly:2026-11-30:owner',
    mode: 'weekly',
    period: report.date,
    goals: { currentGoal: '本周修改', nextGoal: '下周计划' },
    report,
  })
  report.date = '2026-12-07'
  report.author.id = 'other'
  expect(operation.report?.date).toBe('2026-11-30')
  expect(operation.report?.author.id).toBe('owner')
  expect(operation.mode).toBe('weekly')
})
