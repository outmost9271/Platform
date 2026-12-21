import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ancestorsOf, percentageOf, type Period, type PlanKind } from '../model/plans'
import { planMoney } from '../model/planTree'

const boardNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 })

export function usePlanLabels() {
  const text = useBilingualText()
  const names = {
    year: text('年计划', 'Annual plan'), quarter: text('季度计划', 'Quarterly plan'),
    month: text('月计划', 'Monthly plan'), week: text('周计划', 'Weekly plan'),
  }
  const targets = {
    year: text('年度目标', 'Annual target'), quarter: text('季度目标', 'Quarterly target'),
    month: text('月度目标', 'Monthly target'), week: text('周度目标', 'Weekly target'),
  }
  const current = {
    year: text('今年', 'This year'), quarter: text('本季度', 'This quarter'),
    month: text('本月', 'This month'), week: text('本周', 'This week'),
  }
  function periodLabel({ kind, start, end }: Period) {
    const year = start.slice(0, 4)
    const month = Number(start.slice(5, 7))
    const quarter = Math.ceil(month / 3)
    switch (kind) {
      case 'year': return text(`${year} 年`, year)
      case 'quarter': return text(`${year} 年第 ${quarter} 季度`, `Q${quarter} ${year}`)
      case 'month': return text(`${year} 年 ${month} 月`, start.slice(0, 7))
      case 'week': return `${start} – ${end}`
    }
  }
  function treeLabel(period: Period) {
    const { kind, start, end } = period
    const month = Number(start.slice(5, 7))
    switch (kind) {
      case 'year': return periodLabel(period)
      case 'quarter': return text(['第一季度', '第二季度', '第三季度', '第四季度'][Math.floor((month - 1) / 3)], `Q${Math.ceil(month / 3)}`)
      case 'month': return text(`${month} 月`, start.slice(0, 7))
      case 'week': return `${start.slice(5).replace('-', '.')} – ${end.slice(5).replace('-', '.')}`
    }
  }
  const money = (amount: number) => text(planMoney(amount, true), planMoney(amount, false))
  function boardAmounts(actual: number, goal: number | null) {
    // One unit per pair. Use 元 for both sides if either side would lose cents in 万.
    const wan = [actual, goal].every((amount) => amount === null || amount === 0 || (amount >= 10000 && Number.isInteger(amount)))
    const format = (amount: number) => text(boardNumber.format(wan ? amount / 10000 : amount), planMoney(amount, false))
    const unit = text(wan ? ' 万' : ' 元', '')
    return { actual: format(actual), goal: goal === null ? null : format(goal), unit }
  }
  function breakdown(period: Period, amount: number, parentAmount: number | null) {
    const parent = ancestorsOf(period).at(-1)
    if (!parent || parentAmount === null) return '—'
    const name = treeLabel(parent)
    const base = `${name} ${money(parentAmount)}`
    if (!parentAmount) return base
    const share = percentageOf(String(amount), parentAmount)
    return `${base} × ${amount > 0 && share === '0' ? '<0.0001' : share}%`
  }
  function action(kind: PlanKind, zh: string, en: string) {
    return text(`${zh}${names[kind]}`, `${en} ${names[kind].toLowerCase()}`)
  }
  return { names, targets, current, periodLabel, treeLabel, money, boardAmounts, breakdown, action }
}
