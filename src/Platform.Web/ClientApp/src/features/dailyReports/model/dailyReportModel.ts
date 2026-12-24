import type { CalendarDayStatus } from '@Shared/ui/CalendarDay'
import { toBusinessDate } from '@Shared/utils/businessDate'
import { isUuid } from '@Shared/utils/uuid'
import type { DailyReportDay, DailyReportRecord, DailyReportUser } from '../api/dailyReportsApi'

export const MAX_REPORT_TEXT_LENGTH = 4000
export const DRAFT_AUTOSAVE_DELAY_MS = 1000

export interface DraftFields {
  otherWork: string
  review: string
  tomorrow: string
}

export interface DraftFieldErrors {
  otherWork?: string
  review?: string
  tomorrow?: string
}

export type BilingualText = (zh: string, en: string) => string

const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/

export function isValidBusinessDate(value: string | null | undefined): value is string {
  if (!value) return false
  const match = datePattern.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || (year === 1 && month === 1 && day === 1)) return false
  const check = new Date(Date.UTC(year, month - 1, day))
  check.setUTCFullYear(year)
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  )
}

export function addBusinessDays(date: string, delta: number): string {
  const match = datePattern.exec(date)
  if (!match) return date
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const next = new Date(0)
  next.setUTCFullYear(year, month - 1, day + delta)
  const y = String(next.getUTCFullYear()).padStart(4, '0')
  const m = String(next.getUTCMonth() + 1).padStart(2, '0')
  const d = String(next.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export interface ResolvedReportRoute {
  date: string
  userId?: string
  invalidDate: boolean
  invalidUserId: boolean
}

export function resolveReportRoute(params: URLSearchParams, today: string): ResolvedReportRoute {
  const rawDate = params.get('date')
  const rawUserId = params.get('userId')
  const hasDate = rawDate !== null && rawDate !== ''
  const validDate = hasDate ? isValidBusinessDate(rawDate) : false
  const invalidDate = hasDate && (!validDate || rawDate > today)
  const date = validDate && rawDate <= today ? rawDate : today

  const hasUserId = rawUserId !== null && rawUserId !== ''
  const validUserId = hasUserId ? isUuid(rawUserId) : false
  return {
    date,
    userId: validUserId ? rawUserId : undefined,
    invalidDate,
    invalidUserId: hasUserId && !validUserId,
  }
}

export function buildReportSearchParams(
  date: string,
  today: string,
  userId: string | undefined,
  selfId: string,
): URLSearchParams {
  const next = new URLSearchParams()
  if (date && date !== today) next.set('date', date)
  if (userId && userId !== selfId) next.set('userId', userId)
  return next
}

/** Editable on the Beijing calendar day of first submission and the following day. */
export function editDeadlineDate(submittedAt: string): string {
  return addBusinessDays(toBusinessDate(submittedAt), 1)
}

export function emptyDraftFields(): DraftFields {
  return { otherWork: '', review: '', tomorrow: '' }
}

export function draftFromReport(report: DailyReportRecord | null): DraftFields {
  if (!report) return emptyDraftFields()
  return {
    otherWork: report.otherWork ?? '',
    review: report.review ?? '',
    tomorrow: report.tomorrow ?? '',
  }
}

export function isDraftDirty(draft: DraftFields, baseline: DraftFields): boolean {
  return (
    draft.otherWork !== baseline.otherWork ||
    draft.review !== baseline.review ||
    draft.tomorrow !== baseline.tomorrow
  )
}

export function hasNullCharacter(value: string): boolean {
  return value.includes('\0')
}

export function canAutoSaveDraft(draft: DraftFields): boolean {
  const values = [draft.otherWork, draft.review, draft.tomorrow]
  return values.every((value) => value.length <= MAX_REPORT_TEXT_LENGTH && !hasNullCharacter(value))
}

export function validateDraftFields(
  draft: DraftFields,
  requireComplete: boolean,
  text: BilingualText,
): DraftFieldErrors {
  const errors: DraftFieldErrors = {}
  const check = (key: keyof DraftFields, requiredMessage?: string) => {
    const value = draft[key]
    if (hasNullCharacter(value)) {
      errors[key] = text('内容不能包含空字符。', 'Text cannot contain null characters.')
    } else if (value.length > MAX_REPORT_TEXT_LENGTH) {
      errors[key] = text(
        `最多填写 ${MAX_REPORT_TEXT_LENGTH} 字（当前 ${value.length} 字）。`,
        `Maximum ${MAX_REPORT_TEXT_LENGTH} characters (${value.length} entered).`,
      )
    } else if (requireComplete && requiredMessage && !value.trim()) {
      errors[key] = requiredMessage
    }
  }
  check('otherWork')
  check('review', text('请填写当日复盘。', 'Enter your daily review.'))
  check('tomorrow', text('请填写明日目标。', 'Enter tomorrow’s goals.'))
  return errors
}

export function hasFieldErrors(errors: DraftFieldErrors): boolean {
  return Boolean(errors.otherWork || errors.review || errors.tomorrow)
}

export function buildDayStatusMap(days: readonly DailyReportDay[]): Map<string, CalendarDayStatus> {
  const map = new Map<string, CalendarDayStatus>()
  for (const item of days) {
    map.set(item.date, item.submitted ? 'submitted' : 'draft')
  }
  return map
}

export function upsertDayEntry(days: readonly DailyReportDay[], date: string, submitted: boolean): DailyReportDay[] {
  const existing = days.find((item) => item.date === date)
  if (existing && existing.submitted === submitted) return [...days]
  const rest = days.filter((item) => item.date !== date)
  return [...rest, { date, submitted }].sort((a, b) => a.date.localeCompare(b.date))
}

export function sortDaysDescending(days: readonly DailyReportDay[]): DailyReportDay[] {
  return [...days].sort((a, b) => b.date.localeCompare(a.date))
}

export function findLatestSubmitted(days: readonly DailyReportDay[]): string | null {
  let latest: string | null = null
  for (const item of days) {
    if (item.submitted && (!latest || item.date > latest)) latest = item.date
  }
  return latest
}

export function findLatestSubmittedBefore(days: readonly DailyReportDay[], date: string): string | null {
  let latest: string | null = null
  for (const item of days) {
    if (item.submitted && item.date < date && (!latest || item.date > latest)) latest = item.date
  }
  return latest
}

export function displayUserName(user: Pick<DailyReportUser, 'name'> | undefined, fallback: string): string {
  const trimmed = user?.name?.trim()
  return trimmed || fallback
}

export function formatDateHeading(date: string, language: string): { full: string; weekday: string } {
  const match = datePattern.exec(date)
  if (!match) return { full: date, weekday: '' }
  const instant = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  const zh = language.toLowerCase().startsWith('zh')
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'long', timeZone: 'UTC' }).format(instant)
  const full = zh
    ? `${Number(match[1])} 年 ${Number(match[2])} 月 ${Number(match[3])} 日`
    : new Intl.DateTimeFormat(language, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(instant)
  return { full, weekday }
}

export function formatShortDate(date: string, today: string, language: string): string {
  const match = datePattern.exec(date)
  if (!match) return date
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  if (language.toLowerCase().startsWith('zh')) {
    return sameYear
      ? `${Number(match[2])} 月 ${Number(match[3])} 日`
      : `${match[1]}-${match[2]}-${match[3]}`
  }
  const instant = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return new Intl.DateTimeFormat(language, {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(instant)
}
