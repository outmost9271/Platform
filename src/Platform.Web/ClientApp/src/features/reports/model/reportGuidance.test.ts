import { describe, expect, it } from 'vitest'
import zh from '../../../locales/zh-CN/reports.json'
import {
  chinaClock,
  guidanceDate,
  previousReport,
  reportReferenceDate,
  reportReferenceSource,
  reportReminders,
  shiftDate,
  type ReportCalendar,
} from './reportGuidance'
import type { ReportEntry } from '../api/reportsApi'

const report = (date: string, nextGoal = '下一步', mode: 'daily' | 'weekly' = 'daily'): ReportEntry => ({
  date,
  endDate: date,
  mode,
  currentGoal: '已保存',
  nextGoal,
  author: { id: 'owner', name: '作者', position: '', avatarUrl: null },
})
const calendar = (): ReportCalendar => ({
  serverTime: Date.parse('2026-12-07T10:00:00+08:00'),
  trackingStart: '2026-01-01',
  workdays: Object.fromEntries(
    Array.from({ length: 50 }, (_, index) => {
      const date = shiftDate('2026-11-01', index)
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
      return [date, weekday !== 0 && weekday !== 6]
    })
  ),
})
const args = () => ({
  mode: 'daily' as const,
  period: '2026-12-07',
  editing: false,
  today: '2026-12-07',
  hour: 0,
  calendar: calendar(),
  reports: [] as ReportEntry[],
  locale: 'zh-CN',
})
const keys = (input: Parameters<typeof reportReminders>[0]) => reportReminders(input).map((r) => r.key)
const text = (input: Parameters<typeof reportReminders>[0]) =>
  reportReminders(input)
    .map((reminder) =>
      (zh.guidance as Record<string, string>)[reminder.key].replace(
        /{{(\w+)}}/g,
        (_, key) => reminder.values?.[key] ?? ''
      )
    )
    .join(' ')

describe('目标承接', () => {
  it('引用日期显示月日和星期，来源合并到目标标题，不再显示说明文字', () => {
    const date = reportReferenceDate('2026-12-05')
    expect(date).toBe('12月5日 星期六')
    expect(reportReferenceDate('2027-01-03')).toBe('1月3日 星期日')
    expect(zh.guidance.referenced_goal.replace('{{goal}}', '今日目标').replace('{{date}}', date)).toBe(
      '今日目标〔引用 12月5日 星期六〕'
    )
    expect(zh.guidance.referenced_goal.replace('{{goal}}', '本周目标').replace('{{date}}', date)).toBe(
      '本周目标〔引用 12月5日 星期六〕'
    )
  })
  it('补写3日取2日，不取已经提交的4日，且不混用周报', () => {
    const reports = [report('2026-12-04'), report('2026-12-02', '2日的计划'), report('2026-12-01', '', 'weekly')]
    expect(previousReport(reports, 'daily', '2026-12-03')?.nextGoal).toBe('2日的计划')
    expect(previousReport(reports, 'daily', '2026-12-01')).toBeUndefined()
  })
  it('跨假期、跨年取最近周期；最近一份为空时不继续向前查找', () => {
    expect(
      previousReport([report('2026-12-04', ''), report('2026-11-30', '旧目标')], 'daily', '2027-01-04')?.nextGoal
    ).toBe('')
    const weekly = [report('2026-12-28', '未来周', 'weekly'), report('2026-11-30', '最近周', 'weekly')]
    expect(previousReport(weekly, 'weekly', '2026-12-14')?.nextGoal).toBe('最近周')
  })
})

describe('草稿引用有效性', () => {
  it('删除4日和5日后，未修改的自动承接改用3日；旧草稿5日来源失效', () => {
    const reports = [report('2026-12-03', '3日计划')]
    expect(previousReport(reports, 'daily', '2026-12-06')?.date).toBe('2026-12-03')
    expect(reportReferenceSource(reports, 'daily', '2026-12-06', '2026-12-05', '用户草稿')).toBeUndefined()
    expect(reportReferenceSource(reports, 'daily', '2026-12-06', '2026-12-03', '3日计划')).toBe('2026-12-03')
  })
  it('主动修改或清空目标后，真实引用来源仍保留', () => {
    expect(reportReferenceSource([report('2026-12-05')], 'daily', '2026-12-06', '2026-12-05', ' ')).toBe('2026-12-05')
  })
  it('周报来源删除同样失效，不将保留的用户输入标为其他日期来源', () => {
    const reports = [report('2026-11-23', '旧计划', 'weekly')]
    expect(reportReferenceSource(reports, 'weekly', '2026-12-07', '2026-11-30', '我的改动')).toBeUndefined()
    expect(reportReferenceSource(reports, 'weekly', '2026-12-07', '2026-11-23', '我的改动')).toBe('2026-11-23')
  })
  it('不承认其他类型、同日或未来周期的来源，日报空目标也保留引用日期', () => {
    expect(
      reportReferenceSource([report('2026-12-05', '计划', 'weekly')], 'daily', '2026-12-06', '2026-12-05', '内容')
    ).toBeUndefined()
    expect(reportReferenceSource([report('2026-12-06')], 'daily', '2026-12-06', '2026-12-06', '内容')).toBeUndefined()
    expect(reportReferenceSource([report('2026-12-07')], 'daily', '2026-12-06', '2026-12-07', '内容')).toBeUndefined()
    expect(reportReferenceSource([report('2026-12-05', '')], 'daily', '2026-12-06', '2026-12-05', '')).toBe(
      '2026-12-05'
    )
    expect(
      reportReferenceSource([report('2026-11-30', '', 'weekly')], 'weekly', '2026-12-07', '2026-11-30', '')
    ).toBeUndefined()
  })
})

describe('日报提醒', () => {
  it('情况1：工作日14:00前且上一工作日缺报，合并日期文案', () => {
    for (const hour of [0, 13]) {
      expect(keys({ ...args(), hour })).toEqual(['daily_missing'])
      expect(text({ ...args(), hour })).toBe('今天是12月7日（星期一），上一工作日（12月4日 星期五）的日报尚未填写。')
    }
    expect(keys({ ...args(), hour: 14 })).toEqual([])
    expect(chinaClock(Date.parse('2026-12-07T13:59:59+08:00'))).toEqual({ today: '2026-12-07', hour: 13 })
    expect(chinaClock(Date.parse('2026-12-07T14:00:00+08:00'))).toEqual({ today: '2026-12-07', hour: 14 })
  })
  it('情况2：工作日上一工作日已有日报，不提醒', () => {
    expect(keys({ ...args(), reports: [report('2026-12-04')] })).toEqual([])
  })
  it('情况3、6：上一工作日早于填报起始日期，无论今天是否工作日都不提醒', () => {
    const input = args()
    input.calendar.trackingStart = '2026-12-07'
    expect(keys(input)).toEqual([])
    expect(keys({ ...input, today: '2026-12-06', period: '2026-12-06' })).toEqual([])
  })
  it('情况4：非工作日且上一工作日缺报，全天显示完整文案', () => {
    const input = { ...args(), today: '2026-12-06', period: '2026-12-06', hour: 23 }
    expect(keys(input)).toEqual(['daily_rest_missing'])
    expect(text(input)).toBe('今天是12月6日（星期日），属于非工作日。上一工作日（12月4日 星期五）的日报尚未填写。')
  })
  it('情况5：非工作日且上一工作日已填写，只说明非工作日', () => {
    const input = { ...args(), today: '2026-12-06', period: '2026-12-06', reports: [report('2026-12-04')] }
    expect(text(input)).toBe('今天是12月6日（星期日），属于非工作日。')
  })
  it('跨午夜保持原日期，历史非工作日改用所选日期提醒，编辑仍不提醒', () => {
    expect(keys({ ...args(), editing: true })).toEqual([])
    expect(keys({ ...args(), period: '2026-12-04' })).toEqual([])
    expect(text({ ...args(), period: '2026-12-06' })).toBe('当前选择的是12月6日（星期日），属于非工作日。')
  })
  it('跳过连续三天非工作日，不受其有没有日报影响', () => {
    const input = args()
    input.calendar.workdays['2026-12-04'] = false
    input.reports.push(report('2026-12-05'), report('2026-12-06'))
    expect(reportReminders(input)[0].values?.previous).toBe('12月3日 星期四')
    const yesterday = { ...args(), today: '2026-12-08', period: '2026-12-08' }
    expect(reportReminders(yesterday)[0].values?.previous).toBe('12月7日 星期一')
  })
  it('历史非工作日独立提醒，所选日期日历缺失时明确说明', () => {
    const input = { ...args(), period: '2026-12-05' }
    expect(text(input)).toBe('当前选择的是12月5日（星期六），属于非工作日。')
    delete input.calendar.workdays['2026-12-05']
    expect(keys(input)).toEqual(['selected_calendar_unavailable'])
  })
  it('调休星期日按工作日处理，不直接当成休息日', () => {
    const input = { ...args(), today: '2026-12-06', period: '2026-12-06', hour: 23 }
    input.calendar.workdays['2026-12-06'] = true
    expect(keys(input)).toEqual([])
    expect(keys({ ...input, hour: 10 })).toEqual(['daily_missing'])
  })
  it('日历未加载、今天或上一工作日日历缺失均明确提示', () => {
    expect(keys({ ...args(), calendar: undefined })).toEqual(['calendar_unavailable'])
    const input = args()
    delete input.calendar.workdays['2026-12-07']
    expect(keys(input)).toEqual(['calendar_unavailable'])
    input.calendar = calendar()
    delete input.calendar.workdays['2026-12-04']
    expect(keys(input)).toEqual(['calendar_unavailable'])
  })
})

describe('周报提醒', () => {
  const weeklyArgs = () => ({ ...args(), mode: 'weekly' as const, period: '2026-12-07' })
  it('情况1：上周已填写，不因本周填写时间过早而提醒', () => {
    expect(keys({ ...weeklyArgs(), reports: [report('2026-11-30', '', 'weekly')] })).toEqual([])
  })
  it('情况2、3：上周缺报只显示一条缺报文案，不区分本周填写时间', () => {
    const expected = '今天是12月11日（星期五）。上周〔11月30日（星期一）至12月6日（星期日）〕周报尚未填写。'
    for (const hour of [0, 13, 14, 23]) expect(text({ ...weeklyArgs(), today: '2026-12-11', hour })).toBe(expected)
  })
  it('情况4：本周无工作日且上周缺报，明确说明本周无工作日', () => {
    const input = weeklyArgs()
    for (let day = 0; day < 7; day++) input.calendar.workdays[shiftDate('2026-12-07', day)] = false
    expect(text(input)).toBe(
      '今天是12月7日（星期一），本周无工作日。上周〔11月30日（星期一）至12月6日（星期日）〕周报尚未填写。'
    )
    expect(keys({ ...input, reports: [report('2026-11-30', '', 'weekly')] })).toEqual([])
  })
  it('上周整周无工作日或早于填报起始日期，不提示缺报', () => {
    const input = weeklyArgs()
    for (let day = 0; day < 7; day++) input.calendar.workdays[shiftDate('2026-11-30', day)] = false
    expect(keys(input)).toEqual([])
    input.calendar = calendar()
    input.calendar.trackingStart = '2026-12-07'
    expect(keys(input)).toEqual([])
  })
  it('注册当周仅考虑注册日及之后工作日，与周报日历标记口径一致', () => {
    const input = weeklyArgs()
    input.calendar.trackingStart = '2026-12-03'
    expect(keys(input)).toEqual(['weekly_missing'])
    input.calendar.workdays['2026-12-03'] = false
    input.calendar.workdays['2026-12-04'] = false
    expect(keys(input)).toEqual([])
  })
  it('本周或需要检查的上周日历不完整，均显示日历暂缺提醒', () => {
    const input = weeklyArgs()
    delete input.calendar.workdays['2026-12-13']
    expect(keys(input)).toEqual(['calendar_unavailable'])
    input.calendar = calendar()
    delete input.calendar.workdays['2026-11-30']
    expect(keys(input)).toEqual(['calendar_unavailable'])
  })
  it('编辑和新增历史周不提醒，跨年日期显示年份', () => {
    expect(keys({ ...weeklyArgs(), editing: true })).toEqual([])
    expect(keys({ ...weeklyArgs(), period: '2026-11-30' })).toEqual([])
    expect(guidanceDate('2026-12-31', '2027-01-01', 'zh-CN', false)).toBe('2026年12月31日 星期四')
    expect(guidanceDate('2026-12-31', '2027-01-01')).toBe('2026年12月31日（星期四）')
  })
})
