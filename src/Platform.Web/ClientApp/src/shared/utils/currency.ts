const currencyFormatter = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export const formatMoney = (value: number) => currencyFormatter.format(Number.isFinite(value) ? value : 0)

// The API keeps yuan. One fen is 0.000001 万元; editable values must not contain grouping separators.
const wanFormatter = new Intl.NumberFormat('zh-CN', { useGrouping: false, maximumFractionDigits: 6 })
const fixedWanFormatter = new Intl.NumberFormat('zh-CN', { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const wanNumber = (yuan: number, precision: 'full' | 'fixed2' = 'full') =>
  (precision === 'fixed2' ? fixedWanFormatter : wanFormatter).format(yuan / 10_000)
export const formatWan = (yuan: number, unit = '万元') => `${wanNumber(yuan)} ${unit}`
export const wanToYuan = (value: string) => Math.round(Number(value) * 1_000_000) / 100
