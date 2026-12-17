const businessDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export const getBusinessToday = () => businessDateFormatter.format(new Date())

export const toBusinessDate = (value: number | string): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return getBusinessToday()
  return businessDateFormatter.format(date)
}

export const formatDateTime = (value: number | string | null | undefined): string => {
  if (value == null || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return dateTimeFormatter.format(date).replaceAll('/', '-')
}
