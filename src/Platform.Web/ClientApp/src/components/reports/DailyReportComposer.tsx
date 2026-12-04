import { Button, Input, Stack, Text, Textarea } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { showNotification } from '@mantine/notifications'
import { mdiCalendarBlankOutline, mdiCalendarWeekOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { type FormEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useUser } from '@Hooks/useUser'
import classes from '@Styles/DailyReports.module.css'
import { ReportFollowUps } from './ReportFollowUps'
import { ReportModeSwitch } from './ReportModeSwitch'
import { dailyReportReferenceExamples } from './dailyReportExamples'
import { formatReportDate, formatReportRange, getReportWeek, reportDateFormat } from './reportDates'
import { nextReportMode, type ReportMode } from './reportModes'
import { useComposerScrollEnd } from './useComposerScrollEnd'
import { weeklyReportReferenceExamples } from './weeklyReportExamples'

interface Draft {
  todayGoal: string
  tomorrowGoal: string
}

interface DraftState {
  saved?: Draft
  pending?: Draft
  saveFailed?: boolean
}

const emptyDraft: Draft = { todayGoal: '', tomorrowGoal: '' }

function readDraft(key: string): Draft {
  try {
    const saved: Partial<Draft> | null = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (saved) {
      return {
        todayGoal: typeof saved.todayGoal === 'string' ? saved.todayGoal : '',
        tomorrowGoal: typeof saved.tomorrowGoal === 'string' ? saved.tomorrowGoal : '',
      }
    }
  } catch {
    // A blocked or unreadable draft does not prevent editing.
  }
  return emptyDraft
}

function useComposerViewport() {
  const ref = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return

    let frame = 0
    let lastTop: number | undefined
    const measure = () => {
      frame = 0
      const top = Math.ceil(panel.getBoundingClientRect().top)
      if (top === lastTop) return
      lastTop = top
      panel.style.setProperty('--report-composer-visible-top', `${top}px`)
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure)
    }

    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(panel)
    if (panel.parentElement) observer.observe(panel.parentElement)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [])

  return ref
}

export function DailyReportComposer({
  today,
  mode,
  onToggle,
}: {
  today: string
  mode: ReportMode
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const { user, error } = useUser()
  const panelRef = useComposerViewport()
  const { bodyRef, listRef } = useComposerScrollEnd()
  const [selectedDates, setSelectedDates] = useState<Partial<Record<ReportMode, string>>>({})
  const [draftStates, setDraftStates] = useState<Record<string, DraftState>>({})
  const weekly = mode === 'weekly'
  const selectedDate = selectedDates[mode]
  const date = selectedDate && selectedDate <= today ? selectedDate : today
  const week = getReportWeek(date)
  const storageKey = `yiixcrm:${mode}-report-draft:${weekly ? week.start : date}:${error ? 'preview' : (user?.userId ?? 'preview')}`
  const storedDraft = useMemo(() => readDraft(storageKey), [storageKey])
  const state = draftStates[storageKey]
  const savedDraft = state?.saved ?? storedDraft
  const draft = state?.pending ?? savedDraft
  const hasContent = Boolean(draft.todayGoal.trim() || draft.tomorrowGoal.trim())
  const hasChanges = draft.todayGoal !== savedDraft.todayGoal || draft.tomorrowGoal !== savedDraft.tomorrowGoal
  const canSave = hasChanges && Boolean(hasContent || savedDraft.todayGoal || savedDraft.tomorrowGoal)

  const updateDraftState = (patch: DraftState) => {
    setDraftStates((current) => ({ ...current, [storageKey]: { ...current[storageKey], ...patch } }))
  }

  const onGoalChange = (goal: keyof Draft, value: string) =>
    updateDraftState({ pending: { ...draft, [goal]: value }, saveFailed: false })

  const saveDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSave) return

    try {
      if (hasContent) sessionStorage.setItem(storageKey, JSON.stringify(draft))
      else sessionStorage.removeItem(storageKey)
    } catch {
      updateDraftState({ saveFailed: true })
      return
    }
    updateDraftState({ saved: hasContent ? draft : emptyDraft, pending: undefined, saveFailed: false })
    showNotification({
      color: 'teal',
      message: t(hasContent ? 'reports.create.draft_saved' : 'reports.create.draft_cleared'),
    })
  }

  return (
    <section ref={panelRef} className={classes.composer} aria-labelledby="daily-report-composer-title">
      <form onSubmit={saveDraft}>
        <header className={classes.composerHeader}>
          <div className={classes.composerHeading}>
            <h2 id="daily-report-composer-title" className={classes.composerTitle}>
              {t(weekly ? 'reports.create.weekly_title' : 'reports.create.title')}
            </h2>
            <ReportModeSwitch target={nextReportMode[mode]} onToggle={onToggle} composer />
          </div>
          <Button radius={0} type="submit" disabled={!canSave}>
            {t('reports.create.submit')}
          </Button>
        </header>
        <Stack ref={bodyRef} gap="md" className={classes.composerBody}>
          <DatePickerInput
            label={t(weekly ? 'reports.create.week' : 'reports.create.date')}
            value={date}
            onChange={(value) => {
              if (value && value <= today)
                setSelectedDates((dates) => ({ ...dates, [mode]: value === today ? undefined : value }))
            }}
            valueFormat={reportDateFormat}
            valueFormatter={weekly ? () => formatReportRange(week.start, week.end) : undefined}
            maxDate={today}
            getDayAriaLabel={formatReportDate}
            radius={0}
            classNames={{ input: classes.composerInput }}
            popoverProps={{ radius: 0, styles: { dropdown: { border: 0 } } }}
            leftSection={
              <Icon path={weekly ? mdiCalendarWeekOutline : mdiCalendarBlankOutline} size={0.72} aria-hidden="true" />
            }
            rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
            rightSectionPointerEvents="none"
          />
          <Textarea
            label={t(weekly ? 'reports.this_week_goal' : 'reports.today_goal')}
            placeholder={t(weekly ? 'reports.create.this_week_placeholder' : 'reports.create.today_placeholder')}
            value={draft.todayGoal}
            onChange={(event) => onGoalChange('todayGoal', event.currentTarget.value)}
            radius={0}
            classNames={{ input: classes.composerInput }}
          />
          <Textarea
            label={t(weekly ? 'reports.next_week_goal' : 'reports.tomorrow_goal')}
            placeholder={t(weekly ? 'reports.create.next_week_placeholder' : 'reports.create.tomorrow_placeholder')}
            value={draft.tomorrowGoal}
            onChange={(event) => onGoalChange('tomorrowGoal', event.currentTarget.value)}
            radius={0}
            classNames={{ input: classes.composerInput }}
          />
          <section className={classes.composerFollowUps} aria-labelledby="daily-report-compose-follow-ups">
            <Input.Label id="daily-report-compose-follow-ups" labelElement="div" role="heading" aria-level={3}>
              {t('reports.follow_ups')}
            </Input.Label>
            <ReportFollowUps
              listRef={listRef}
              items={weekly ? weeklyReportReferenceExamples(week.start) : dailyReportReferenceExamples(date)}
            />
          </section>
          {state?.saveFailed && (
            <Text role="alert" size="sm" c="red">
              {t('reports.create.draft_failed')}
            </Text>
          )}
        </Stack>
      </form>
    </section>
  )
}
