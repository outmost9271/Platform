import {
  ActionIcon,
  Alert,
  Button,
  getDefaultZIndex,
  Group,
  Input,
  Stack,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiAlertCircleOutline, mdiArrowExpand } from '@mdi/js'
import { Icon } from '@mdi/react'
import { isAxiosError } from 'axios'
import { type FormEvent, type ReactNode, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import classes from '../DailyReports.module.css'
import { DailyReportPicker } from './DailyReportPicker'
import { ReportDateLabel } from './ReportDateLabel'
import { ReportFollowUps } from './ReportFollowUps'
import { ReportModeSwitch } from './ReportModeSwitch'
import { WeeklyReportPicker } from './WeeklyReportPicker'
import { formatReportDate, formatReportRange, getReportWeek, reportPeriodStart } from '../model/reportDates'
import { clearLegacyReportDrafts } from '../model/reportDrafts'
import {
  previousReport,
  reportReferenceDate,
  reportReferenceSource,
  reportReminders,
  type ReportCalendar,
} from '../model/reportGuidance'
import { nextReportMode, type ReportMode } from '../model/reportModes'
import { captureReportSave, reportConflict, type ReportSaveConfirmation } from '../model/reportSaveConfirmation'
import {
  editReport,
  maxGoalLength,
  reportAccessDenied,
  submitReport,
  type ReportEntry,
  type ReportGoals,
  type ReportsWorkspaceData,
} from '../api/reportsApi'
import { useComposerScrollEnd } from '../hooks/useComposerScrollEnd'
import { useReportLeaveGuard } from '../hooks/useReportLeaveGuard'

interface EditorSession {
  key: string
  goals: ReportGoals
  initial: ReportGoals
  report?: ReportEntry
  sourceDate?: string
}

type ComposerTransition =
  | { type: 'date'; mode: ReportMode; date: string; focusEditor?: boolean }
  | { type: 'mode' }
  | { type: 'close' }
  | { type: 'reload' }

const emptyDraft: ReportGoals = { currentGoal: '', nextGoal: '' }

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

export function ReportComposerPlaceholder({ pending }: { pending: boolean }) {
  const { t } = useTranslation()
  const panelRef = useComposerViewport()
  return (
    <section ref={panelRef} className={classes.composer}>
      {pending && (
        <PendingRegion minHeight="min(24rem, 50vh)">
          <Text size="sm" c="dimmed" role="status">{t('reports.loading')}</Text>
        </PendingRegion>
      )}
    </section>
  )
}

export interface DailyReportComposerHandle {
  openReport: (report: ReportEntry) => void
}

export function DailyReportComposer({
  ref,
  workspace,
  writeIssue,
  retryNotice,
  refreshing,
  calendar,
  clock,
  mode,
  ownReports,
  selectedDate: date,
  onSelectDate,
  onSelectMode,
  onSubmitted,
  onDeleted,
  onDenied,
  onRefresh,
  onCalendarYearChange,
}: {
  onCalendarYearChange: (year: number) => void
  ref?: Ref<DailyReportComposerHandle>
  workspace: ReportsWorkspaceData
  writeIssue?: string
  retryNotice: ReactNode
  refreshing: boolean
  calendar?: ReportCalendar
  clock?: { today: string; hour: number }
  mode: ReportMode
  ownReports: readonly ReportEntry[]
  selectedDate: string
  onSelectDate: (mode: ReportMode, date: string) => void
  onSelectMode: (mode: ReportMode) => void
  onSubmitted: (report: ReportEntry) => Promise<unknown>
  onDeleted: (report: ReportEntry) => Promise<unknown>
  onDenied: () => void
  onRefresh: () => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const { today, requestToken, userId } = workspace
  const panelRef = useComposerViewport()
  const [session, setSession] = useState<EditorSession>()
  const [errorState, setErrorState] = useState<{
    key: string
    message: 'submit_failed' | 'edit_failed' | 'not_found' | 'already_exists'
  }>()
  const submittingRef = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [pendingTransition, setPendingTransition] = useState<ComposerTransition>()
  const [saveConfirmation, setSaveConfirmation] = useState<ReportSaveConfirmation>()
  const focusInlineAfterSwitch = useRef(false)
  const inlineGoalRef = useRef<HTMLTextAreaElement>(null)
  const expandedGoalRef = useRef<HTMLTextAreaElement>(null)
  const expandedNextGoalRef = useRef<HTMLTextAreaElement>(null)
  const [returnToNextGoal, setReturnToNextGoal] = useState(false)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const weekly = mode === 'weekly'
  const period = reportPeriodStart(mode, date)
  const editorKey = `${mode}:${period}:${userId ?? 'preview'}`
  const pendingSave = saveConfirmation?.key === editorKey ? saveConfirmation : undefined
  if (saveConfirmation && !pendingSave) setSaveConfirmation(undefined)
  const existing = ownReports.find((report) => report.mode === mode && report.date === period)
  const activeSession = session?.key === editorKey ? session : undefined
  if (session && !activeSession) setSession(undefined)
  // Absence of a report is itself the baseline of a new draft, not permission to adopt a later row.
  const baseline = pendingSave ?? activeSession
  const original = baseline ? baseline.report : existing
  const editing = Boolean(original)
  const followUp = existing?.followUp ?? workspace.followUp
  const { bodyRef, listRef } = useComposerScrollEnd(Boolean(followUp?.trim()))
  const previous = previousReport(ownReports, mode, period)
  const inherited = previous ? { currentGoal: previous.nextGoal, nextGoal: '' } : emptyDraft
  const initial = existing ?? inherited
  const draft = baseline?.goals ?? initial
  const candidateSource = baseline ? baseline.sourceDate : existing ? existing.sourceDate : previous?.date
  const sourceDate = reportReferenceSource(ownReports, mode, period, candidateSource)
  const failure = errorState?.key === editorKey ? errorState.message : undefined
  if (errorState && !failure) setErrorState(undefined)
  const conflict = reportConflict(original, existing) ??
    (failure === 'not_found' || failure === 'already_exists' ? failure : undefined)
  const conflictMessage = conflict === 'not_found'
    ? t(weekly ? 'reports.weekly.not_found' : 'reports.actions.not_found')
    : conflict && t(`reports.${conflict}`)
  const dirty = Boolean(activeSession)
  const { blocker, bypass, settleSave } = useReportLeaveGuard(dirty, submitting)
  useEffect(() => {
    if (userId) clearLegacyReportDrafts(userId)
  }, [userId])
  const goalLabel = t(weekly ? 'reports.this_week_goal' : 'reports.today_goal')
  const currentGoalLabel =
    !editing && sourceDate
      ? t('reports.guidance.referenced_goal', { goal: goalLabel, date: reportReferenceDate(sourceDate, i18n.language) })
      : goalLabel
  const nextGoalLabel = weekly
    ? t('reports.next_week_goal')
    : t('reports.create.required_goal', { goal: t('reports.tomorrow_goal') })
  const reminders =
    period && today && requestToken
      ? reportReminders({
          mode,
          period,
          editing,
          today,
          hour: clock?.hour ?? 0,
          calendar,
          reports: ownReports,
          locale: i18n.language,
        })
      : []
  const goalsReady = Boolean(draft.nextGoal.trim() || (weekly && draft.currentGoal.trim()))
  const editChanged =
    original && (draft.currentGoal.trim() !== original.currentGoal.trim() || draft.nextGoal.trim() !== original.nextGoal.trim())
  const canSave = Boolean(
    requestToken && writeIssue === undefined && !conflict && goalsReady && !submitting && (!editing || editChanged)
  )

  const applyTransition = (transition: ComposerTransition) => {
    setSaveConfirmation(undefined)
    setSession(undefined)
    setErrorState(undefined)
    if (transition.type === 'reload') return
    if (transition.type === 'close') {
      setExpanded(false)
      return
    }
    if (transition.type === 'mode') {
      setExpanded(false)
      bypass(() => onSelectMode(nextReportMode[mode]))
      return
    }
    if (transition.focusEditor) focusInlineAfterSwitch.current = true
    onSelectDate(transition.mode, transition.date)
    if (transition.mode !== mode) bypass(() => onSelectMode(transition.mode))
  }

  const requestTransition = (transition: ComposerTransition) => {
    if (submittingRef.current || pendingTransition || pendingSave) return
    if (transition.type === 'date' && transition.mode === mode && reportPeriodStart(mode, transition.date) === period) {
      if (transition.date !== date) onSelectDate(transition.mode, transition.date)
      return
    }
    if (dirty) setPendingTransition(transition)
    else applyTransition(transition)
  }

  useImperativeHandle(ref, () => ({
    openReport: (report) => {
      if (requestToken && report.author.id === userId)
        requestTransition({ type: 'date', mode: report.mode, date: report.date, focusEditor: true })
    },
  }))
  useLayoutEffect(() => {
    if (submitting) return
    if (pendingTransition || blocker.state === 'blocked') keepEditingRef.current?.focus()
    else if (pendingSave) return
    else if (expanded) (returnToNextGoal ? expandedNextGoalRef : expandedGoalRef).current?.focus()
    else if (focusInlineAfterSwitch.current) {
      focusInlineAfterSwitch.current = false
      inlineGoalRef.current?.focus()
    }
  }, [pendingTransition, blocker.state, expanded, date, weekly, pendingSave, submitting])

  const confirmDiscard = () => {
    if (submittingRef.current) return
    setSaveConfirmation(undefined)
    setSession(undefined)
    setErrorState(undefined)
    if (blocker.state === 'blocked') {
      blocker.proceed()
      return
    }
    if (!pendingTransition) return
    if (!expanded) focusInlineAfterSwitch.current = true
    applyTransition(pendingTransition)
    setPendingTransition(undefined)
  }

  const onGoalChange = (goal: keyof ReportGoals, value: string) => {
    const start = activeSession?.initial ?? initial
    const goals = { currentGoal: draft.currentGoal, nextGoal: draft.nextGoal, [goal]: value }
    const restored = goals.currentGoal === start.currentGoal && goals.nextGoal === start.nextGoal
    setSession(restored ? undefined : { key: editorKey, initial: start, goals, sourceDate, report: original })
    if (restored || !conflict) setErrorState(undefined)
  }

  const requestSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (
      !canSave ||
      !period ||
      !requestToken ||
      submittingRef.current ||
      pendingSave ||
      pendingTransition ||
      blocker.state === 'blocked'
    )
      return
    setSaveConfirmation(captureReportSave({ key: editorKey, mode, period, goals: draft, report: original, sourceDate }))
  }

  const save = async () => {
    const operation = pendingSave
    if (!canSave || !operation || !requestToken || submittingRef.current || blocker.state === 'blocked' || pendingTransition) return
    const updating = Boolean(operation.report)
    const isWeekly = operation.mode === 'weekly'
    let saved = false
    submittingRef.current = true
    setSubmitting(true)
    setErrorState(undefined)
    try {
      const report = operation.report
        ? await editReport(operation.report, operation.goals, requestToken)
        : await submitReport(operation.mode, operation.period, operation.goals, requestToken, operation.sourceDate)
      await onSubmitted(report)
      saved = true
      setSession(undefined)
      setExpanded(false)
      showNotification({
        color: 'teal',
        message: t(
          isWeekly
            ? `reports.weekly.${updating ? 'saved' : 'submitted'}`
            : updating
              ? 'reports.actions.saved'
              : 'reports.create.submitted'
        ),
      })
    } catch (error) {
      if (reportAccessDenied(error)) return onDenied()
      const status = isAxiosError(error) ? error.response?.status : undefined
      if ((!updating && status === 409) || (updating && status === 404)) {
        setErrorState({ key: operation.key, message: updating ? 'not_found' : 'already_exists' })
        if (operation.report) await onDeleted(operation.report)
        // SWR exposes refresh failure independently of the rejected write, including when cached rows exist.
        void onRefresh()
      } else {
        setErrorState({ key: operation.key, message: updating ? 'edit_failed' : 'submit_failed' })
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
      setSaveConfirmation(undefined)
      settleSave(saved)
    }
  }

  const renderFields = (inDialog: boolean) => {
    const prefix = inDialog ? 'daily-report-dialog' : 'daily-report-compose'
    const followUpsId = `${prefix}-follow-ups`
    const weeklyHintId = `${prefix}-weekly-hint`
    const inlineInput = inDialog ? undefined : { radius: 0, classNames: { input: classes.composerInput } }

    return (
      <Stack ref={inDialog ? undefined : bodyRef} gap="md" className={inDialog ? undefined : classes.composerBody}>
        {weekly ? (
          <WeeklyReportPicker
            date={date}
            label={<ReportDateLabel label={t('reports.create.week')} reminders={reminders} />}
            today={today}
            calendar={calendar}
            hour={clock?.hour ?? 0}
            reports={ownReports}
            onCalendarYearChange={onCalendarYearChange}
            disabled={submitting}
            inDialog={inDialog}
            onChange={(start) => requestTransition({ type: 'date', mode, date: start })}
          />
        ) : (
          <DailyReportPicker
            label={<ReportDateLabel label={t('reports.create.date')} reminders={reminders} />}
            date={date}
            today={today}
            calendar={calendar}
            reports={ownReports}
            hour={clock?.hour ?? 0}
            disabled={submitting}
            inDialog={inDialog}
            onCalendarYearChange={onCalendarYearChange}
            onChange={(value) => requestTransition({ type: 'date', mode, date: value })}
          />
        )}
        <Stack gap="md" role={weekly ? 'group' : undefined} aria-labelledby={weekly ? weeklyHintId : undefined}>
          {weekly && (
            <Text id={weeklyHintId} size="sm" c="dimmed">
              {t('reports.create.weekly_required')}
            </Text>
          )}
          <Textarea
            ref={inDialog ? expandedGoalRef : inlineGoalRef}
            label={currentGoalLabel}
            placeholder={t(weekly ? 'reports.create.this_week_placeholder' : 'reports.create.today_placeholder')}
            value={draft.currentGoal}
            readOnly={!date || submitting}
            maxLength={maxGoalLength}
            onChange={(event) => onGoalChange('currentGoal', event.currentTarget.value)}
            rows={inDialog ? 6 : undefined}
            data-autofocus={(inDialog && !returnToNextGoal) || undefined}
            {...inlineInput}
          />
          <Textarea
            ref={inDialog ? expandedNextGoalRef : undefined}
            data-autofocus={(inDialog && returnToNextGoal) || undefined}
            label={nextGoalLabel}
            required={!weekly}
            withAsterisk={false}
            placeholder={t(weekly ? 'reports.create.next_week_placeholder' : 'reports.create.tomorrow_placeholder')}
            value={draft.nextGoal}
            readOnly={!date || submitting}
            maxLength={maxGoalLength}
            onChange={(event) => onGoalChange('nextGoal', event.currentTarget.value)}
            rows={inDialog ? 6 : undefined}
            {...inlineInput}
          />
        </Stack>
        {conflictMessage && !submitting && (
          <Group gap="xs">
            <Text role="alert" size="sm" c="red">{conflictMessage}</Text>
            <Button type="button" variant="default" size="xs" disabled={refreshing || Boolean(writeIssue)}
              onClick={() => requestTransition({ type: 'reload' })}>{t('reports.reload')}</Button>
          </Group>
        )}
        {editing && !conflict && goalsReady && !editChanged && (
          <Text size="sm" c="dimmed">
            {t('reports.actions.unchanged')}
          </Text>
        )}
        {followUp?.trim() && (
          <section className={classes.composerFollowUps} aria-labelledby={followUpsId}>
            <Input.Label id={followUpsId} labelElement="div" role="heading" aria-level={3}>
              {t('reports.follow_ups')}
            </Input.Label>
            <ReportFollowUps listRef={inDialog ? undefined : listRef} content={followUp} />
          </section>
        )}
        {inDialog && retryNotice}
        {!conflict && failure && (
          <Text role="alert" size="sm" c="red">
            {t(weekly ? `reports.weekly.${failure}` : failure === 'submit_failed'
              ? 'reports.create.submit_failed' : 'reports.actions.edit_failed')}
          </Text>
        )}
      </Stack>
    )
  }

  const keepEditing = () => {
    setSaveConfirmation(undefined)
    if (!expanded) focusInlineAfterSwitch.current = true
    setPendingTransition(undefined)
    if (blocker.state === 'blocked') blocker.reset()
  }
  const closeEditor = () => {
    // Re-enabling the editor's focus trap must return Escape to the goal being edited.
    setReturnToNextGoal(document.activeElement === expandedNextGoalRef.current)
    requestTransition({ type: 'close' })
  }
  const confirming = !submitting && (Boolean(pendingTransition) || (dirty && blocker.state === 'blocked'))
  const overlayConfirming = confirming || Boolean(pendingSave)
  const confirmationType = t(pendingSave?.mode === 'weekly' ? 'common.tab.weekly_report' : 'common.tab.daily_report')
  const confirmationTitle = t(
    pendingSave?.report ? 'reports.save_confirmation.update_title' : 'reports.save_confirmation.create_title',
    { type: confirmationType }
  )
  const confirmationDate = pendingSave
    ? pendingSave.mode === 'weekly'
      ? formatReportRange(pendingSave.period, getReportWeek(pendingSave.period).end)
      : formatReportDate(pendingSave.period)
    : ''
  const saveOpen = Boolean(pendingSave) && !confirming
  const { display: confirmation, onExitTransitionEnd } = useExitSnapshot(saveOpen, {
    title: confirmationTitle,
    message: t('reports.save_confirmation.message', { type: confirmationType, date: confirmationDate }),
    action: t(pendingSave?.report ? 'reports.save_confirmation.update_action' : 'reports.save_confirmation.create_action'),
    warning: reminders.map((item) => t(`reports.guidance.${item.key}`, item.values ?? {})).join(' '),
    issue: !submitting && (conflictMessage || writeIssue),
    submitting,
    disabled: !canSave,
  })
  const cancelSave = () => {
    if (!submittingRef.current) setSaveConfirmation(undefined)
  }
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
  const saveLabel = t(editing ? 'reports.actions.update' : 'reports.create.submit')
  const { display: dialog, onExitTransitionEnd: onEditorExit } = useExitSnapshot(expanded, {
    title, editing, saveLabel, submitting, canSave,
  })

  return (
    <>
      <section ref={panelRef} className={classes.composer} aria-labelledby="daily-report-composer-title">
        <form onSubmit={requestSave} aria-busy={submitting} inert={overlayConfirming || undefined}>
          <header className={classes.composerHeader}>
            <div className={classes.composerHeading}>
              <Tooltip label={expandLabel} events={{ hover: true, focus: true, touch: false }}>
                <ActionIcon
                  type="button"
                  variant="light"
                  color="gray"
                  className={classes.modeSwitch}
                  size="input-sm"
                  radius={0}
                  aria-label={expandLabel}
                  aria-haspopup="dialog"
                  disabled={submitting}
                  onClick={() => {
                    setReturnToNextGoal(false)
                    setExpanded(true)
                  }}
                >
                  <Icon path={mdiArrowExpand} size={0.9} aria-hidden="true" />
                </ActionIcon>
              </Tooltip>
              <h2
                id="daily-report-composer-title"
                className={classes.composerTitle}
                data-editing={editing || undefined}
              >
                {title}
              </h2>
            </div>
            <Group flex="auto" gap={4} justify="space-between">
              <ReportModeSwitch
                target={nextReportMode[mode]}
                onToggle={() => requestTransition({ type: 'mode' })}
                disabled={submitting}
              />
              <Button px="xs" radius={0} type="submit" disabled={!canSave} loading={submitting}>
                {saveLabel}
              </Button>
            </Group>
          </header>
          {renderFields(false)}
        </form>
      </section>
      <DraggableModal
        centered
        size="lg"
        title={
          <span className={classes.composerTitle} data-editing={dialog.editing || undefined}>
            {dialog.title}
          </span>
        }
        opened={expanded}
        onClose={closeEditor}
        onExitTransitionEnd={onEditorExit}
        closeButtonProps={dialog.editing ? { 'aria-label': `${t('common.modal.close', { defaultValue: '关闭窗口' })}：${dialog.title}` } : undefined}
        trapFocus={!overlayConfirming}
        closeOnEscape={!overlayConfirming}
        closeOnClickOutside={!overlayConfirming}
        attributes={{ content: { inert: overlayConfirming || undefined } }}
        busy={dialog.submitting}
        withCloseButton={!dialog.submitting}
      >
        <form onSubmit={requestSave}>
          <Stack gap="md">
            {renderFields(true)}
            <FormActions onCancel={closeEditor} cancelLabel={t(dialog.editing ? 'reports.actions.close_editor' : 'common.modal.cancel')}
              submitLabel={dialog.saveLabel} submitDisabled={!dialog.canSave} saving={dialog.submitting} />
          </Stack>
        </form>
      </DraggableModal>
      <DraggableModal
        appearance="compact"
        centered
        size="sm"
        zIndex={getDefaultZIndex('modal') + 1}
        title={confirmation.title}
        opened={saveOpen}
        onClose={cancelSave}
        onExitTransitionEnd={onExitTransitionEnd}
        busy={confirmation.submitting}
        withCloseButton={!confirmation.submitting}
        closeOnEscape={!confirmation.submitting}
        closeOnClickOutside={!confirmation.submitting}
      >
        <Stack gap="md">
          <Text size="sm">{confirmation.message}</Text>
          {confirmation.issue && <Text role="alert" size="sm" c="red">{confirmation.issue}</Text>}
          {confirmation.warning && (
            <Alert
              color="red"
              title={t('reports.guidance.label')}
              icon={<Icon path={mdiAlertCircleOutline} size={0.9} />}
            >
              {confirmation.warning}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button type="button" variant="default" onClick={cancelSave} disabled={confirmation.submitting} data-autofocus>
              {t('reports.save_confirmation.back')}
            </Button>
            <Button
              type="button"
              onClick={() => void save()}
              loading={confirmation.submitting}
              disabled={confirmation.disabled}
            >
              {confirmation.action}
            </Button>
          </Group>
        </Stack>
      </DraggableModal>
      <DraggableModal
        appearance="compact"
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
            <Button type="button" color="red" onClick={confirmDiscard} disabled={submitting}>
              {t('reports.actions.discard')}
            </Button>
          </Group>
        </Stack>
      </DraggableModal>
    </>
  )
}
