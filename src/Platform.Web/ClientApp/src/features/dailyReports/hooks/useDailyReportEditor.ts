import { useCallback, useEffect, useRef, useState } from 'react'
import { getApiErrorMessage, isConflictError, isUnauthorizedError } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import {
  type DailyReportResponse,
  type DailyReportSaveResponse,
  saveDailyReport,
} from '../api/dailyReportsApi'
import {
  DRAFT_AUTOSAVE_DELAY_MS,
  type DraftFieldErrors,
  type DraftFields,
  type ReportMode,
  canAutoSaveDraft,
  draftFromReport,
  hasFieldErrors,
  isDraftDirty,
  validateDraftFields,
} from '../model/dailyReportModel'

export type AutoSaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

interface UseDailyReportEditorOptions {
  workspaceMode: ReportMode
  data: DailyReportResponse | undefined
  editing: boolean
  reloading: boolean
  onDraftSaved: (response: DailyReportSaveResponse, date: string) => void
  onSubmitted: (response: DailyReportSaveResponse, date: string, wasRevision: boolean) => void
}

export function useDailyReportEditor({
  workspaceMode,
  data,
  editing,
  reloading,
  onDraftSaved,
  onSubmitted,
}: UseDailyReportEditorOptions) {
  const text = useBilingualText()
  const isSelf = Boolean(data && data.userId === data.selfId)
  const isSubmitted = Boolean(data?.report?.submittedAt)
  const mode: 'read' | 'draft' | 'edit' =
    workspaceMode !== 'submit' || !isSelf
      ? 'read'
      : !isSubmitted
        ? 'draft'
        : editing && data?.canEdit
          ? 'edit'
          : 'read'

  const contextKey = data ? `${data.userId}:${data.date}` : ''
  const serverVersion = data?.report?.version ?? 0

  const [draft, setDraft] = useState<DraftFields>(() => draftFromReport(data?.report ?? null))
  const [baseline, setBaseline] = useState<DraftFields>(() => draftFromReport(data?.report ?? null))
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(data?.report?.updatedAt ?? null)
  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>('idle')
  const [submitting, setSubmitting] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [authExpired, setAuthExpired] = useState(false)
  const [conflict, setConflict] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<DraftFieldErrors>({})

  const syncedKeyRef = useRef<string>(contextKey)
  const syncedVersionRef = useRef<number>(serverVersion)
  const syncedModeRef = useRef<typeof mode>(mode)
  const draftRef = useRef<DraftFields>(draft)
  const baselineRef = useRef<DraftFields>(baseline)
  const versionRef = useRef(serverVersion)
  const inFlightDraftRef = useRef<Promise<boolean> | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const conflictRef = useRef<string | null>(conflict)

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }, [])

  const resetFromResponse = useCallback(
    (next: DailyReportResponse | undefined) => {
      clearDebounce()
      const fields = draftFromReport(next?.report ?? null)
      const nextVersion = next?.report?.version ?? 0
      draftRef.current = fields
      baselineRef.current = fields
      versionRef.current = nextVersion
      conflictRef.current = null
      setDraft(fields)
      setBaseline(fields)
      setLastSavedAt(next?.report?.updatedAt ?? null)
      setAutoSaveStatus('idle')
      setSaveError(null)
      setAuthExpired(false)
      setConflict(null)
      setFieldErrors({})
    },
    [clearDebounce],
  )

  // Sync editor state when switching date/person, entering/exiting edit mode, or when clean server data updates.
  useEffect(() => {
    if (!data) return
    const keyChanged = syncedKeyRef.current !== contextKey
    const modeChanged = syncedModeRef.current !== mode
    const versionChanged = syncedVersionRef.current !== serverVersion
    const clean = !isDraftDirty(draftRef.current, baselineRef.current) && !conflictRef.current && !submitting

    if (keyChanged || (modeChanged && mode !== 'read') || (versionChanged && clean && !inFlightDraftRef.current)) {
      syncedKeyRef.current = contextKey
      syncedVersionRef.current = serverVersion
      syncedModeRef.current = mode
      resetFromResponse(data)
    } else if (modeChanged) {
      syncedModeRef.current = mode
      clearDebounce()
    }
  }, [data, contextKey, mode, serverVersion, submitting, resetFromResponse, clearDebounce])

  const dirty = isDraftDirty(draft, baseline)
  const activeWriting = mode === 'draft' || mode === 'edit'
  const guardDirty = activeWriting && (dirty || Boolean(conflict))
  const guardBusy = submitting || autoSaveStatus === 'saving' || (activeWriting && reloading)
  const { confirmLeave, commit } = useWorkspaceGuard(guardDirty, guardBusy)

  const runDraftSave = useCallback(async (): Promise<boolean> => {
    if (inFlightDraftRef.current) return inFlightDraftRef.current
    if (workspaceMode !== 'submit' || !data || data.userId !== data.selfId || data.report?.submittedAt) return true
    const current = draftRef.current
    if (!isDraftDirty(current, baselineRef.current)) {
      setAutoSaveStatus('idle')
      return true
    }
    if (!canAutoSaveDraft(current)) {
      setFieldErrors(validateDraftFields(current, false, text))
      setAutoSaveStatus('idle')
      return false
    }
    if (!data.requestToken) return false

    const targetKey = `${data.userId}:${data.date}`
    const targetDate = data.date
    const snapshot: DraftFields = { ...current }
    setAutoSaveStatus('saving')
    setSaveError(null)
    setAuthExpired(false)

    const task = (async () => {
      try {
        const res = await saveDailyReport(
          {
            userId: data.selfId,
            date: targetDate,
            version: versionRef.current,
            otherWork: snapshot.otherWork,
            review: snapshot.review,
            tomorrow: snapshot.tomorrow,
            submit: false,
          },
          data.requestToken,
        )
        if (syncedKeyRef.current !== targetKey) return false
        versionRef.current = res.report.version
        syncedVersionRef.current = res.report.version
        baselineRef.current = snapshot
        setBaseline(snapshot)
        setLastSavedAt(res.report.updatedAt)
        setAutoSaveStatus('saved')
        setSaveError(null)
        onDraftSaved(res, targetDate)
        return true
      } catch (error) {
        if (syncedKeyRef.current !== targetKey) return false
        if (isConflictError(error)) {
          const message = getApiErrorMessage(
            error,
            text('日报已更新，请刷新后重试。', 'This report has changed. Refresh to load the latest version.'),
          )
          conflictRef.current = message
          setConflict(message)
          setAutoSaveStatus('error')
        } else if (isUnauthorizedError(error)) {
          setAuthExpired(true)
          setSaveError(text('登录已失效，请重新登录后保存。', 'Your session expired. Sign in again to save.'))
          setAutoSaveStatus('error')
        } else {
          setSaveError(
            getApiErrorMessage(
              error,
              text('草稿自动保存失败，您的输入已保留。', 'Failed to auto-save draft. Your input is preserved.'),
            ),
          )
          setAutoSaveStatus('error')
        }
        return false
      }
    })()

    inFlightDraftRef.current = task
    try {
      return await task
    } finally {
      inFlightDraftRef.current = null
    }
  }, [workspaceMode, data, onDraftSaved, text])

  const pending = mode === 'draft' && dirty && canAutoSaveDraft(draft) && !guardBusy && !conflict && !saveError && !authExpired
  const displayStatus: AutoSaveStatus = pending ? 'pending' : dirty && autoSaveStatus === 'saved' ? 'idle' : autoSaveStatus

  useEffect(() => {
    if (!pending) return
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null
      void runDraftSave()
    }, DRAFT_AUTOSAVE_DELAY_MS)
    return clearDebounce
  }, [pending, draft, clearDebounce, runDraftSave])

  const updateField = useCallback((field: keyof DraftFields, value: string) => {
    const next = { ...draftRef.current, [field]: value }
    draftRef.current = next
    setDraft(next)
    const error = validateDraftFields(next, false, text)[field]
    setFieldErrors((prev) => prev[field] === error ? prev : { ...prev, [field]: error })
    if (!authExpired) setSaveError(null)
  }, [text, authExpired])

  const retryDraftSave = useCallback(() => {
    clearDebounce()
    void runDraftSave()
  }, [clearDebounce, runDraftSave])

  const submitReport = useCallback(async (): Promise<{ ok: boolean; firstErrorField?: keyof DraftFields }> => {
    if (workspaceMode !== 'submit' || submitting || !data || data.userId !== data.selfId || mode === 'read') return { ok: false }
    const errors = validateDraftFields(draftRef.current, true, text)
    setFieldErrors(errors)
    if (hasFieldErrors(errors)) {
      const firstErrorField: keyof DraftFields = errors.otherWork
        ? 'otherWork'
        : errors.review
          ? 'review'
          : 'tomorrow'
      return { ok: false, firstErrorField }
    }
    if (conflictRef.current || !data.requestToken) return { ok: false }

    clearDebounce()
    setSubmitting(true)
    setSaveError(null)
    setAuthExpired(false)

    const targetKey = `${data.userId}:${data.date}`
    const targetDate = data.date
    const wasRevision = Boolean(data.report?.submittedAt)

    try {
      // Never overlap with an in-flight draft auto-save that would advance the version.
      if (inFlightDraftRef.current) {
        const draftOk = await inFlightDraftRef.current
        if (!draftOk || syncedKeyRef.current !== targetKey || conflictRef.current) {
          return { ok: false }
        }
      }

      const current = draftRef.current
      const res = await saveDailyReport(
        {
          userId: data.selfId,
          date: targetDate,
          version: versionRef.current,
          otherWork: current.otherWork,
          review: current.review,
          tomorrow: current.tomorrow,
          submit: true,
        },
        data.requestToken,
      )
      if (syncedKeyRef.current !== targetKey) return { ok: false }
      const savedFields = draftFromReport(res.report)
      versionRef.current = res.report.version
      syncedVersionRef.current = res.report.version
      draftRef.current = savedFields
      baselineRef.current = savedFields
      conflictRef.current = null
      setDraft(savedFields)
      setBaseline(savedFields)
      setLastSavedAt(res.report.updatedAt)
      setAutoSaveStatus('idle')
      setSaveError(null)
      setConflict(null)
      setFieldErrors({})
      commit(() => onSubmitted(res, targetDate, wasRevision))
      return { ok: true }
    } catch (error) {
      if (syncedKeyRef.current !== targetKey) return { ok: false }
      if (isConflictError(error)) {
        const message = getApiErrorMessage(
          error,
          text('日报已更新或已超过修改期限，请刷新后查看最新状态。', 'This report changed or passed its edit window. Refresh to load the latest state.'),
        )
        conflictRef.current = message
        setConflict(message)
      } else if (isUnauthorizedError(error)) {
        setAuthExpired(true)
        setSaveError(text('登录已失效，请重新登录后提交。', 'Your session expired. Sign in again to submit.'))
      } else {
        setSaveError(
          getApiErrorMessage(
            error,
            text('提交失败，您的输入已保留，请重试。', 'Submission failed. Your input is preserved; please try again.'),
          ),
        )
      }
      return { ok: false }
    } finally {
      setSubmitting(false)
    }
  }, [workspaceMode, submitting, mode, data, text, clearDebounce, commit, onSubmitted])

  return {
    mode,
    draft,
    dirty,
    lastSavedAt,
    autoSaveStatus: displayStatus,
    submitting,
    saveError,
    authExpired,
    conflict,
    fieldErrors,
    updateField,
    retryDraftSave,
    submitReport,
    resetFromResponse,
    confirmLeave,
  }
}
