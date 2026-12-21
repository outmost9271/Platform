import { useCallback, useEffect, useRef, useState } from 'react'
import { isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { changed, emptyText, readReport, saveReport, type DailyView, type ReportText, type Selection } from './report'

// The owner, selected member and business day form the component key. Never reuse edits across scopes.
export function useDailyReport({ date, userId }: Selection, owner: string) {
  const [view, setView] = useState<DailyView>()
  const [input, setInput] = useState<ReportText>(emptyText)
  const [reading, setReading] = useState(true)
  const [readError, setReadError] = useState<unknown>()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState<'draft' | 'submit'>()
  const [failure, setFailure] = useState<unknown>()
  const [validate, setValidate] = useState(false)
  const [request, setRequest] = useState({ edit: false })
  const writing = useRef(false)
  const draft = !!view?.canEdit && !view.report?.submittedAt
  const dirty = !!view && changed(input, view.report)
  const { confirmLeave } = useWorkspaceGuard(dirty, !!saving)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    readReport({ date, userId }, request.edit, signal).then((result) => {
      if (signal.aborted) return
      if (result.selfId !== owner || result.userId !== userId || result.date !== date) throw new Error('Report scope changed')
      setView(result)
      setInput(result.report ?? emptyText)
      setEditing(request.edit && result.canEdit && !!result.report?.submittedAt)
      setReading(false)
    }).catch((error: unknown) => {
      if (signal.aborted) return
      setReadError(error)
      setView(undefined)
      setReading(false)
    })
    return () => controller.abort()
  }, [date, userId, owner, request])

  function reload(edit: boolean) {
    setReading(true)
    setReadError(undefined)
    setFailure(undefined)
    setValidate(false)
    setRequest({ edit })
  }

  const save = useCallback(async (submit: boolean) => {
    if (writing.current || reading || !view?.canEdit || (!draft && !editing)) return
    if (submit) {
      setValidate(true)
      if (!input.review.trim() || !input.tomorrow.trim()) return
    }
    writing.current = true
    setSaving(submit ? 'submit' : 'draft')
    setFailure(undefined)
    try {
      const next = await saveReport(view, input, submit)
      setView(next)
      // A slow draft write must not undo typing that continued after the request started.
      setInput((latest) => latest === input ? next.report : latest)
      if (submit) {
        setEditing(false)
        setValidate(false)
      }
    } catch (error) {
      setFailure(error)
    } finally {
      writing.current = false
      setSaving(undefined)
    }
  }, [draft, editing, input, reading, view])

  useEffect(() => {
    if (!draft || !dirty || failure || saving || reading) return
    const timer = window.setTimeout(() => void save(false), 1000)
    return () => window.clearTimeout(timer)
  }, [draft, dirty, failure, saving, reading, save])

  return {
    view, reading, readError, input, draft, editing, dirty, validate, failure, saving,
    blocked: isConflictError(failure) || isResourceUnavailable(failure),
    reload: () => confirmLeave(() => reload(false)),
    edit: () => reload(true),
    change: (field: keyof ReportText, value: string) => setInput((current) => ({ ...current, [field]: value })),
    save,
  }
}
