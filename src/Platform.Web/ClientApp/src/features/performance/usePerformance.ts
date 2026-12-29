import { notifications } from '@mantine/notifications'
import axios from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getApiErrorMessage, isConflictError, isNotFoundError, isResourceUnavailable } from '@Shared/api/httpError'
import type { Workspace } from './model'
import { readPerformance, writePerformance, type Command } from './performanceApi'

type Read = { query: string; data?: Workspace; error?: unknown; pending: boolean; bothViews?: boolean }
type Failure = { message: string; needsRefresh: boolean }

function loaded(query: string, data: Workspace): Read {
  return { query, data, pending: false, bothViews: !!data.teamGroups.length && !!data.reviewGroups.length }
}

// The member's base rows and version must stay paired until a confirmed refresh or write.
// In particular, switching windows must not silently revalidate an open editor.
export function usePerformance(month: string, query: string) {
  const [read, setRead] = useState<Read>({ query, pending: true })
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<Failure>()
  const [saving, setSaving] = useState(false)
  const writing = useRef(false)
  const data = read.query === query ? read.data : undefined
  const pending = read.query !== query || read.pending

  // Reset before painting a new scope, including a quick back navigation while the next request is pending.
  if (read.query !== query) {
    setRead({ query, bothViews: read.bothViews, pending: true })
    setFailure(undefined)
  }

  useEffect(() => {
    let current = true
    readPerformance(query).then((next) => {
      if (!current) return
      setRead(loaded(query, next))
      setFailure(undefined)
    }, (error) => {
      if (!current) return
      setRead((last) => isResourceUnavailable(error) ? { query, error, pending: false } : { ...last, error, pending: false })
    })
    return () => { current = false }
  }, [query, attempt])

  function refresh() {
    if (writing.current || pending) return
    setRead((last) => ({ ...last, pending: true }))
    setAttempt((value) => value + 1)
  }

  async function execute(command: Command) {
    if (!data || pending || writing.current || failure?.needsRefresh) return false
    writing.current = true
    setSaving(true)
    setFailure(undefined)
    try {
      const next = await writePerformance(month, data, command)
      setRead(loaded(query, next))
      const message = command.type === 'submit' ? `全组${command.stage === 'plan' ? '计划' : '结果'}已提交`
        : command.type === 'withdraw' ? command.stage === 'plan' ? '计划已撤回，全组结果已清空' : '结果已撤回，原填写内容已保留'
          : command.type === 'create' ? '已创建绩效表' : '修改已保存'
      notifications.show({ color: 'teal', message })
      return true
    } catch (error) {
      const missingPrevious = command.type === 'create' && command.copyPrevious && isNotFoundError(error)
      if (isConflictError(error) && axios.isAxiosError<{ code?: string }>(error) && error.response?.data?.code === 'stage_changed') {
        // A withdrawal invalidates drafts from the previous stage. Never offer to merge those inputs back.
        setRead({ query, pending: true })
        setAttempt((value) => value + 1)
        notifications.show({ color: 'orange', message: '考核阶段已变更，旧输入已失效，正在重新读取考核表。' })
      } else if (isResourceUnavailable(error) && !missingPrevious) {
        setRead({ query, error, pending: false })
      } else {
        const conflict = isConflictError(error)
        const unknown = !axios.isAxiosError(error) || !error.response || error.response.status >= 500
        const message = getApiErrorMessage(error, conflict ? '数据已被其他人修改。' : unknown ? '未能确认操作结果。' : '操作失败，请检查输入。')
        setFailure({ message, needsRefresh: conflict || unknown })
      }
      return false
    } finally {
      writing.current = false
      setSaving(false)
    }
  }

  const clearFailure = useCallback(() => setFailure((current) => current?.needsRefresh ? current : undefined), [])
  return {
    data, pending, error: read.query === query ? read.error : undefined, bothViews: read.bothViews,
    refresh, saving, execute, failure, clearFailure,
  }
}

export type PerformanceState = ReturnType<typeof usePerformance>
