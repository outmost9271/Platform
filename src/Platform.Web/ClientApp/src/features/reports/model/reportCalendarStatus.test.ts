import { describe, expect, it } from 'vitest'
import { reportCalendarStatus } from './reportCalendarStatus'
import { chinaClock, shiftDate, type ReportCalendar } from './reportGuidance'
import type { ReportEntry } from '../api/reportsApi'

const calendar = (): ReportCalendar => ({
  serverTime: 0,
  registrationDate: '2026-12-03',
  workdays: Object.fromEntries(
    Array.from({ length: 21 }, (_, i) => {
      const day = shiftDate('2026-11-30', i)
      const weekDay = new Date(`${day}T00:00:00Z`).getUTCDay()
      return [day, weekDay !== 0 && weekDay !== 6]
    })
  ),
})
const report = (date: string, mode: 'daily' | 'weekly' = 'daily'): ReportEntry => ({
  mode,
  date,
  endDate: date,
  currentGoal: '目标',
  nextGoal: '计划',
  author: { id: 'owner', name: '', position: '', avatarUrl: null },
})

describe('日报日历状态', () => {
  it('当天未提交工作日在北京时间18:00才出现提示，已提交对勾全天显示', () => {
    const data = calendar()
    const before = chinaClock(Date.parse('2026-12-04T17:59:59+08:00'))
    const after = chinaClock(Date.parse('2026-12-04T18:00:00+08:00'))
    expect(reportCalendarStatus('daily', before.today, before.today, data, [], before.hour)).toBeUndefined()
    expect(reportCalendarStatus('daily', after.today, after.today, data, [], after.hour)).toBe('missing')
    for (const hour of [0, 8, 17, 18, 23])
      expect(reportCalendarStatus('daily', '2026-12-04', '2026-12-04', data, [report('2026-12-04')], hour)).toBe(
        'submitted'
      )
    expect(reportCalendarStatus('daily', '2026-12-03', '2026-12-04', data, [], 0)).toBe('missing')
    expect(reportCalendarStatus('daily', '2026-12-05', '2026-12-05', data, [], 18)).toBeUndefined()
    expect(reportCalendarStatus('daily', '2026-12-05', '2026-12-05', data, [report('2026-12-05')], 0)).toBe('submitted')
  })
  it('已提交工作日、休息日都显示对勾，未提交工作日显示蓝色提示', () => {
    const data = calendar()
    expect(reportCalendarStatus('daily', '2026-12-04', '2026-12-06', data, [])).toBe('missing')
    expect(reportCalendarStatus('daily', '2026-12-04', '2026-12-06', data, [report('2026-12-04')])).toBe('submitted')
    expect(reportCalendarStatus('daily', '2026-12-05', '2026-12-06', data, [report('2026-12-05')])).toBe('submitted')
    expect(reportCalendarStatus('daily', '2026-12-05', '2026-12-06', data, [])).toBeUndefined()
  })
  it('注册前、未来、缺失日历都不误标；注册当天纳入检查', () => {
    const data = calendar()
    expect(reportCalendarStatus('daily', '2026-12-02', '2026-12-06', data, [report('2026-12-02')])).toBeUndefined()
    expect(reportCalendarStatus('daily', '2026-12-07', '2026-12-06', data, [])).toBeUndefined()
    expect(reportCalendarStatus('daily', '2026-12-03', '2026-12-06', undefined, [])).toBeUndefined()
    expect(reportCalendarStatus('daily', '2026-12-03', '2026-12-06', data, [])).toBe('missing')
    delete data.workdays['2026-12-04']
    expect(reportCalendarStatus('daily', '2026-12-04', '2026-12-06', data, [])).toBeUndefined()
  })
  it('调休星期日工作，按国家日历标记；删除后立即从已提交变为未提交', () => {
    const data = calendar()
    data.workdays['2026-12-06'] = true
    expect(reportCalendarStatus('daily', '2026-12-06', '2026-12-06', data, [report('2026-12-06')])).toBe('submitted')
    expect(reportCalendarStatus('daily', '2026-12-06', '2026-12-06', data, [], 18)).toBe('missing')
  })
})

describe('周报日历状态', () => {
  it('本周以最后工作日18:00为界，之后的非工作日仍显示，已提交对勾不等截止时间', () => {
    const data = calendar()
    data.registrationDate = '2026-11-01'
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-03', data, [], 23)).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-04', data, [], 17)).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-04', data, [], 18)).toBe('missing')
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-05', data, [], 0)).toBe('missing')
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-07', data, [], 0)).toBe('missing')
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-11-30', data, [report('2026-11-30', 'weekly')], 0)).toBe(
      'submitted'
    )
  })
  it('星期日调休上班时，等到星期日18:00，不固定为星期五', () => {
    const data = calendar()
    for (const day of ['2026-12-10', '2026-12-11', '2026-12-12']) data.workdays[day] = false
    data.workdays['2026-12-13'] = true
    expect(reportCalendarStatus('weekly', '2026-12-07', '2026-12-11', data, [], 23)).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-12-07', '2026-12-13', data, [], 17)).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-12-07', '2026-12-13', data, [], 18)).toBe('missing')
    expect(reportCalendarStatus('weekly', '2026-12-07', '2026-12-08', data, [report('2026-12-07', 'weekly')], 8)).toBe(
      'submitted'
    )
  })
  it('注册当周只在周一标记，其他六天不重复；本周也纳入检查', () => {
    const data = calendar()
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-06', data, [])).toBe('missing')
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-06', data, [report('2026-11-30', 'weekly')])).toBe(
      'submitted'
    )
    for (let i = 1; i < 7; i++)
      expect(reportCalendarStatus('weekly', shiftDate('2026-11-30', i), '2026-12-06', data, [])).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-12-07', '2026-12-06', data, [])).toBeUndefined()
  })
  it('整周无工作日、注册前以及跨年日历缺失不误标', () => {
    const data = calendar()
    data.registrationDate = '2026-11-30'
    for (let i = 0; i < 7; i++) data.workdays[shiftDate('2026-11-30', i)] = false
    expect(reportCalendarStatus('weekly', '2026-11-30', '2026-12-06', data, [])).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-11-23', '2026-12-06', data, [])).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-12-28', '2027-01-01', data, [])).toBeUndefined()
    data.workdays = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [shiftDate('2026-12-28', i), true]))
    expect(reportCalendarStatus('weekly', '2026-12-28', '2027-01-01', data, [], 23)).toBeUndefined()
    expect(reportCalendarStatus('weekly', '2026-12-28', '2027-01-03', data, [], 18)).toBe('missing')
  })
})
