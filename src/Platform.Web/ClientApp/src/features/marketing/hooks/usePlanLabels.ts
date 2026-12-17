import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { Period, PlanKind } from '../model/plans'

export function usePlanLabels() {
  const text = useBilingualText()
  const names = {
    year: text('年计划', 'Annual plan'), quarter: text('季度计划', 'Quarterly plan'),
    month: text('月计划', 'Monthly plan'), week: text('周计划', 'Weekly plan'),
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
  function action(kind: PlanKind, zh: string, en: string) {
    return text(`${zh}${names[kind]}`, `${en} ${names[kind].toLowerCase()}`)
  }
  return { names, current, periodLabel, action }
}
