import { describe, expect, it } from 'vitest'
import {
  MAX_REPORT_TEXT_LENGTH,
  addBusinessDays,
  buildDayStatusMap,
  buildReportSearchParams,
  canAutoSaveDraft,
  draftFromReport,
  editDeadlineDate,
  findLatestSubmittedBefore,
  hasFieldErrors,
  isDraftDirty,
  isValidBusinessDate,
  resolveReportRoute,
  upsertDayEntry,
  validateDraftFields,
} from './dailyReportModel'

const text = (zh: string) => zh

describe('daily report model', () => {
  it('validates calendar dates and computes day offsets without timezone drift', () => {
    expect(isValidBusinessDate('2026-12-24')).toBe(true)
    expect(isValidBusinessDate('2024-02-29')).toBe(true)
    expect(isValidBusinessDate('2026-02-29')).toBe(false)
    expect(isValidBusinessDate('0001-01-01')).toBe(false)
    expect(isValidBusinessDate('0001-01-02')).toBe(true)
    expect(isValidBusinessDate('2026-12-32')).toBe(false)
    expect(isValidBusinessDate('invalid')).toBe(false)

    expect(addBusinessDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addBusinessDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addBusinessDays('2024-03-01', -1)).toBe('2024-02-29')
  })

  it('calculates the Beijing-time edit deadline from the first submission instant', () => {
    // 2026-12-24T15:59:59Z is 2026-12-24 23:59:59+08:00 -> editable until 2026-12-25
    expect(editDeadlineDate('2026-12-24T15:59:59Z')).toBe('2026-12-25')
    // 2026-12-24T16:00:00Z is 2026-12-25 00:00:00+08:00 -> editable until 2026-12-26
    expect(editDeadlineDate('2026-12-24T16:00:00Z')).toBe('2026-12-26')
  })

  it('resolves and canonicalizes report URL search parameters', () => {
    const selfId = '01900000-0000-7000-8000-000000000001'
    const otherId = '01900000-0000-7000-8000-000000000002'
    const today = '2026-12-24'

    expect(resolveReportRoute(new URLSearchParams(), today)).toEqual({
      mode: 'submit',
      date: today,
      userId: undefined,
      invalidDate: false,
      invalidUserId: false,
    })

    expect(resolveReportRoute(new URLSearchParams(`date=2026-12-20&userId=${otherId}`), today)).toEqual({
      mode: 'view',
      date: '2026-12-20',
      userId: otherId,
      invalidDate: false,
      invalidUserId: false,
    })

    expect(resolveReportRoute(new URLSearchParams('date=2026-12-25&userId=not-a-uuid'), today)).toEqual({
      mode: 'view',
      date: today,
      userId: undefined,
      invalidDate: true,
      invalidUserId: true,
    })

    expect(resolveReportRoute(new URLSearchParams(`mode=submit&userId=${otherId}`), today).mode).toBe('view')
    const date = '2026-12-21'
    const previous = new URLSearchParams('q=network')
    const colleague = buildReportSearchParams(date, today, otherId, selfId, previous, 'view')
    expect(resolveReportRoute(colleague, today)).toMatchObject({ mode: 'view', date, userId: otherId })
    const own = buildReportSearchParams(date, today, selfId, selfId, colleague, 'view')
    expect(own.toString()).toBe(`q=network&date=${date}&mode=view`)
    expect(resolveReportRoute(own, today)).toMatchObject({ mode: 'view', date, userId: undefined })
    const writing = buildReportSearchParams(date, today, otherId, selfId, colleague, 'submit')
    expect(writing.toString()).toBe(`q=network&date=${date}`)
    expect(colleague.get('userId')).toBe(otherId)
    expect(buildReportSearchParams(today, today, selfId, selfId, writing, 'submit').toString()).toBe('q=network')
  })

  it('tracks draft dirtiness and validates submission rules', () => {
    const baseline = draftFromReport({
      version: 1,
      otherWork: '整理周会纪要',
      review: '完成目标',
      tomorrow: '推进联调',
      submittedAt: null,
      updatedAt: '2026-12-24T08:00:00Z',
    })
    expect(isDraftDirty(baseline, baseline)).toBe(false)
    expect(isDraftDirty({ ...baseline, review: '完成全部目标' }, baseline)).toBe(true)

    const empty = draftFromReport(null)
    expect(canAutoSaveDraft(empty)).toBe(true)
    expect(hasFieldErrors(validateDraftFields(empty, false, text))).toBe(false)

    const submitMissing = validateDraftFields({ otherWork: '其他', review: '   ', tomorrow: '' }, true, text)
    expect(submitMissing.otherWork).toBeUndefined()
    expect(submitMissing.review).toBeTruthy()
    expect(submitMissing.tomorrow).toBeTruthy()

    const tooLong = '字'.repeat(MAX_REPORT_TEXT_LENGTH + 1)
    expect(canAutoSaveDraft({ otherWork: tooLong, review: '', tomorrow: '' })).toBe(false)
    expect(validateDraftFields({ otherWork: tooLong, review: 'ok', tomorrow: 'ok' }, true, text).otherWork).toContain(
      String(MAX_REPORT_TEXT_LENGTH),
    )

    expect(canAutoSaveDraft({ otherWork: 'a\0b', review: '', tomorrow: '' })).toBe(false)
    expect(validateDraftFields({ otherWork: 'a\0b', review: 'ok', tomorrow: 'ok' }, false, text).otherWork).toBeTruthy()
  })

  it('marks drafts only when writing and finds the previous submitted goals', () => {
    const days = [
      { date: '2026-12-20', submitted: true },
      { date: '2026-12-22', submitted: false },
      { date: '2026-12-23', submitted: true },
    ]
    const statusMap = buildDayStatusMap(days, 'submit')
    expect(statusMap.get('2026-12-20')).toBe('submitted')
    expect(statusMap.get('2026-12-22')).toBe('draft')
    expect(statusMap.get('2026-12-24')).toBeUndefined()

    const published = buildDayStatusMap(days, 'view')
    expect(published.has('2026-12-22')).toBe(false)
    expect(published.get('2026-12-23')).toBe('submitted')
    expect(findLatestSubmittedBefore(days, '2026-12-24')).toBe('2026-12-23')
    expect(findLatestSubmittedBefore(days, '2026-12-23')).toBe('2026-12-20')
    expect(findLatestSubmittedBefore(days, '2026-12-20')).toBeNull()

    const updated = upsertDayEntry(days, '2026-12-22', true)
    expect(updated.find((d) => d.date === '2026-12-22')?.submitted).toBe(true)
    const added = upsertDayEntry(updated, '2026-12-24', false)
    expect(added.map((d) => d.date)).toEqual(['2026-12-20', '2026-12-22', '2026-12-23', '2026-12-24'])
  })
})
