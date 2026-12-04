import { ActionIcon, Button, getDefaultZIndex, Group, Input, Stack, Text, Textarea, Tooltip } from '@mantine/core'
import { DatePickerInput } from '@mantine/dates'
import { showNotification } from '@mantine/notifications'
import { mdiArrowExpand, mdiCalendarBlankOutline, mdiChevronDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { isAxiosError } from 'axios'
import { type FormEvent, type Ref, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import classes from '@Styles/DailyReports.module.css'
import { ReportFollowUps } from './ReportFollowUps'
import { ReportModeSwitch } from './ReportModeSwitch'
import { WeeklyReportPicker } from './WeeklyReportPicker'
import { formatReportDate, reportDateFormat, reportPeriodStart } from './reportDates'
import { nextReportMode, type ReportMode } from './reportModes'
import {
  editReport,
  maxGoalLength,
  submitReport,
  type ReportEntry,
  type ReportGoals,
  type ReportsWorkspaceData,
} from './reportsApi'
import { useComposerScrollEnd } from './useComposerScrollEnd'

interface DraftState {
  pending?: ReportGoals
  error?: 'submit_failed' | 'edit_failed' | 'not_found'
}

type ComposerTransition =
  { type: 'date'; mode: ReportMode; date: string; focusEditor?: boolean } | { type: 'mode' } | { type: 'close' }

const emptyDraft: ReportGoals = { currentGoal: '', nextGoal: '' }

function readLegacyWeeklyDraft(key: string): ReportGoals {
  try {
    const saved: { todayGoal?: unknown; tomorrowGoal?: unknown } | null = JSON.parse(
      sessionStorage.getItem(key) ?? 'null'
    )
    if (saved) {
      return {
        currentGoal: typeof saved.todayGoal === 'string' ? saved.todayGoal : '',
        nextGoal: typeof saved.tomorrowGoal === 'string' ? saved.tomorrowGoal : '',
      }
    }
  } catch {
    // A blocked or unreadable draft does not prevent editing.
  }
  return emptyDraft
}

function clearLegacyWeeklyDraft(key: string) {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Publishing does not depend on local storage.
  }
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

export interface DailyReportComposerHandle {
  openReport: (report: ReportEntry) => void
}

export function DailyReportComposer({
  ref,
  workspace,
  mode,
  ownReports,
  selectedDate: date,
  onSelectDate,
  onSelectMode,
  onSubmitted,
  onRefresh,
}: {
  ref?: Ref<DailyReportComposerHandle>
  workspace?: ReportsWorkspaceData
  mode: ReportMode
  ownReports: readonly ReportEntry[]
  selectedDate?: string
  onSelectDate: (mode: ReportMode, date: string) => void
  onSelectMode: (mode: ReportMode) => void
  onSubmitted: (report: ReportEntry) => Promise<unknown>
  onRefresh: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const { today, requestToken, userId, followUp } = workspace ?? {}
  const panelRef = useComposerViewport()
  const { bodyRef, listRef } = useComposerScrollEnd()
  const [draftStates, setDraftStates] = useState<Record<string, DraftState>>({})
  const submittingRef = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [pendingTransition, setPendingTransition] = useState<ComposerTransition>()
  const focusInlineAfterSwitch = useRef(false)
  const inlineGoalRef = useRef<HTMLTextAreaElement>(null)
  const expandedGoalRef = useRef<HTMLTextAreaElement>(null)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const weekly = mode === 'weekly'
  const period = date && reportPeriodStart(mode, date)
  const storageKey = `yiixcrm:${mode}-report-draft:${period}:${userId ?? 'preview'}`
  const existing = ownReports.find((report) => report.mode === mode && report.date === period)
  const editing = Boolean(existing)
  const legacyDraft = useMemo(
    () => (weekly && period && !editing ? readLegacyWeeklyDraft(storageKey) : emptyDraft),
    [weekly, period, editing, storageKey]
  )
  const draftKey = editing ? `edit:${storageKey}` : storageKey
  const state = draftStates[draftKey]
  const draft = state?.pending ?? existing ?? legacyDraft
  const hasContent = Boolean(draft.currentGoal.trim() || draft.nextGoal.trim())
  const editChanged =
    existing && (draft.currentGoal.trim() !== existing.currentGoal || draft.nextGoal.trim() !== existing.nextGoal)
  const canSave = Boolean(period && requestToken && hasContent && !submitting && (!editing || editChanged))

  const applyTransition = (transition: ComposerTransition) => {
    if (transition.type === 'close') {
      setExpanded(false)
      return
    }
    if (transition.type === 'mode') {
      setExpanded(false)
      onSelectMode(nextReportMode[mode])
      return
    }
    if (transition.focusEditor) focusInlineAfterSwitch.current = true
    onSelectDate(transition.mode, transition.date)
    if (transition.mode !== mode) onSelectMode(transition.mode)
  }

  const requestTransition = (transition: ComposerTransition) => {
    if (submittingRef.current || pendingTransition) return
    if (transition.type === 'date' && transition.mode === mode && reportPeriodStart(mode, transition.date) === period) {
      if (transition.date !== date) applyTransition(transition)
      return
    }
    if (editChanged) setPendingTransition(transition)
    else applyTransition(transition)
  }

  useImperativeHandle(ref, () => ({
    openReport: (report) => {
      if (requestToken && report.author.id === userId)
        requestTransition({ type: 'date', mode: report.mode, date: report.date, focusEditor: true })
    },
  }))
  useLayoutEffect(() => {
    if (pendingTransition) keepEditingRef.current?.focus()
    else if (expanded) expandedGoalRef.current?.focus()
    else if (focusInlineAfterSwitch.current) {
      focusInlineAfterSwitch.current = false
      inlineGoalRef.current?.focus()
    }
  }, [pendingTransition, expanded, date, weekly])

  const updateDraftState = (patch: DraftState) => {
    setDraftStates((current) => ({ ...current, [draftKey]: { ...current[draftKey], ...patch } }))
  }

  const confirmDiscard = () => {
    if (!pendingTransition) return
    updateDraftState({ pending: undefined, error: undefined })
    if (!expanded) focusInlineAfterSwitch.current = true
    applyTransition(pendingTransition)
    setPendingTransition(undefined)
  }

  const onGoalChange = (goal: keyof ReportGoals, value: string) =>
    updateDraftState({
      pending: { currentGoal: draft.currentGoal, nextGoal: draft.nextGoal, [goal]: value },
      error: undefined,
    })

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSave || !period || !requestToken || submittingRef.current) return

    submittingRef.current = true
    setSubmitting(true)
    updateDraftState({ error: undefined })
    try {
      const report = existing
        ? await editReport(existing, draft, requestToken)
        : await submitReport(mode, period, draft, requestToken)
      if (weekly) clearLegacyWeeklyDraft(storageKey)
      await onSubmitted(report)
      setDraftStates((current) => ({ ...current, [storageKey]: {}, [`edit:${storageKey}`]: {} }))
      setExpanded(false)
      showNotification({
        color: 'teal',
        message: t(
          weekly
            ? `reports.weekly.${existing ? 'saved' : 'submitted'}`
            : existing
              ? 'reports.actions.saved'
              : 'reports.create.submitted'
        ),
      })
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined
      if (!existing && status === 409) {
        await onRefresh().catch(() => undefined)
      } else {
        updateDraftState({ error: existing ? (status === 404 ? 'not_found' : 'edit_failed') : 'submit_failed' })
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const renderFields = (inDialog: boolean) => {
    const followUpsId = inDialog ? 'daily-report-dialog-follow-ups' : 'daily-report-compose-follow-ups'
    const inlineInput = inDialog ? undefined : { radius: 0, classNames: { input: classes.composerInput } }

    return (
      <Stack ref={inDialog ? undefined : bodyRef} gap="md" className={inDialog ? undefined : classes.composerBody}>
        {weekly ? (
          <WeeklyReportPicker
            date={date}
            today={today}
            disabled={submitting}
            inDialog={inDialog}
            onChange={(start) => requestTransition({ type: 'date', mode, date: start })}
          />
        ) : (
          <DatePickerInput
            label={t('reports.create.date')}
            weekendDays={[]}
            value={date ?? null}
            disabled={!today || submitting}
            onChange={(value) => {
              if (!today || !value || value > today) return
              requestTransition({ type: 'date', mode, date: value })
            }}
            valueFormat={reportDateFormat}
            maxDate={today}
            getDayAriaLabel={formatReportDate}
            {...inlineInput}
            popoverProps={inDialog ? { withinPortal: false } : { radius: 0, styles: { dropdown: { border: 0 } } }}
            leftSection={<Icon path={mdiCalendarBlankOutline} size={0.72} aria-hidden="true" />}
            rightSection={<Icon path={mdiChevronDown} size={0.72} aria-hidden="true" />}
            rightSectionPointerEvents="none"
          />
        )}
        <Textarea
          ref={inDialog ? expandedGoalRef : inlineGoalRef}
          label={t(weekly ? 'reports.this_week_goal' : 'reports.today_goal')}
          placeholder={t(weekly ? 'reports.create.this_week_placeholder' : 'reports.create.today_placeholder')}
          value={draft.currentGoal}
          readOnly={!date || submitting}
          maxLength={maxGoalLength}
          onChange={(event) => onGoalChange('currentGoal', event.currentTarget.value)}
          rows={inDialog ? 6 : undefined}
          data-autofocus={inDialog || undefined}
          {...inlineInput}
        />
        <Textarea
          label={t(weekly ? 'reports.next_week_goal' : 'reports.tomorrow_goal')}
          placeholder={t(weekly ? 'reports.create.next_week_placeholder' : 'reports.create.tomorrow_placeholder')}
          value={draft.nextGoal}
          readOnly={!date || submitting}
          maxLength={maxGoalLength}
          onChange={(event) => onGoalChange('nextGoal', event.currentTarget.value)}
          rows={inDialog ? 6 : undefined}
          {...inlineInput}
        />
        <section className={classes.composerFollowUps} aria-labelledby={followUpsId}>
          <Input.Label id={followUpsId} labelElement="div" role="heading" aria-level={3}>
            {t('reports.follow_ups')}
          </Input.Label>
          <ReportFollowUps listRef={inDialog ? undefined : listRef} content={followUp} />
        </section>
        {state?.error ? (
          <Text role="alert" size="sm" c="red">
            {t(
              weekly
                ? `reports.weekly.${state.error}`
                : state.error === 'submit_failed'
                  ? 'reports.create.submit_failed'
                  : `reports.actions.${state.error}`
            )}
          </Text>
        ) : null}
      </Stack>
    )
  }

  const keepEditing = () => {
    if (!expanded) focusInlineAfterSwitch.current = true
    setPendingTransition(undefined)
  }
  const closeEditor = () => requestTransition({ type: 'close' })
  const confirming = Boolean(pendingTransition)
  const expandLabel = t(
    weekly
      ? `reports.weekly.${editing ? 'expand_edit' : 'expand_create'}`
      : editing
        ? 'reports.create.expand_edit_daily'
        : 'reports.create.expand_daily'
  )
  const title = t(
    weekly
      ? editing
        ? 'reports.weekly.edit'
        : 'reports.create.weekly_title'
      : editing
        ? 'reports.actions.edit'
        : 'reports.create.title'
  )

  return (
    <>
      <section ref={panelRef} className={classes.composer} aria-labelledby="daily-report-composer-title">
        <form onSubmit={save} aria-busy={submitting}>
          <header className={classes.composerHeader}>
            <div className={classes.composerHeading}>
              <Tooltip label={expandLabel} events={{ hover: true, focus: true, touch: false }}>
                <ActionIcon
                  type="button"
                  variant="light"
                  color="gray"
                  className={classes.modeSwitch}
                  radius={0}
                  aria-label={expandLabel}
                  aria-haspopup="dialog"
                  disabled={submitting}
                  onClick={() => setExpanded(true)}
                >
                  <Icon path={mdiArrowExpand} size={0.9} aria-hidden="true" />
                </ActionIcon>
              </Tooltip>
              <h2 id="daily-report-composer-title" className={classes.composerTitle}>
                {title}
              </h2>
              <ReportModeSwitch
                target={nextReportMode[mode]}
                onToggle={() => requestTransition({ type: 'mode' })}
                composer
                disabled={submitting}
              />
            </div>
            <Button
              className={classes.composerActions}
              radius={0}
              type="submit"
              disabled={!canSave}
              loading={submitting}
            >
              {t('reports.create.submit')}
            </Button>
          </header>
          {renderFields(false)}
        </form>
      </section>
      <DraggableModal
        centered
        size="lg"
        title={title}
        opened={expanded}
        onClose={closeEditor}
        trapFocus={!confirming}
        closeOnEscape={!confirming}
        closeOnClickOutside={!confirming}
        attributes={{ content: { inert: confirming || undefined } }}
        busy={submitting}
        withCloseButton={!submitting}
      >
        <form onSubmit={save}>
          <Stack gap="md">
            {renderFields(true)}
            <Group justify="flex-end">
              <Button type="button" variant="default" onClick={closeEditor}>
                {t(editing ? 'reports.actions.close_editor' : 'common.modal.cancel')}
              </Button>
              <Button type="submit" disabled={!canSave} loading={submitting}>
                {t('reports.create.submit')}
              </Button>
            </Group>
          </Stack>
        </form>
      </DraggableModal>
      <DraggableModal
        centered
        size="sm"
        zIndex={getDefaultZIndex('modal') + 1}
        title={t('reports.actions.confirm_discard_title')}
        opened={confirming}
        onClose={keepEditing}
        returnFocus={false}
      >
        <Stack gap="md">
          <Text size="sm">{t('reports.actions.confirm_discard')}</Text>
          <Group justify="flex-end">
            <Button ref={keepEditingRef} type="button" variant="default" data-autofocus onClick={keepEditing}>
              {t('reports.actions.keep_editing')}
            </Button>
            <Button type="button" color="red" onClick={confirmDiscard}>
              {t('reports.actions.discard')}
            </Button>
          </Group>
        </Stack>
      </DraggableModal>
    </>
  )
}
