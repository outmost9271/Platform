import { Alert } from '@mantine/core'
import { useRef, useState } from 'react'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { loadProjectsData, projectsBaseUrl, type ProjectDetail } from '../api/projectApi'

export function useProjectMutation(project?: ProjectDetail, replace?: (latest: ProjectDetail) => void, onUnavailable?: (error: unknown) => void) {
  return useVersionedMutation(project && replace ? async () => {
    const latest = await loadProjectsData<ProjectDetail>(`${projectsBaseUrl}/${project.id}`).catch((error) => {
      if (isResourceUnavailable(error)) onUnavailable?.(error)
      throw error
    })
    if (latest.id !== project.id || !Number.isSafeInteger(latest.version) || latest.version <= project.version) {
      throw new Error('Stale project')
    }
    replace(latest)
  } : undefined)
}

/** A failed write must never silently retry against a newer revision. */
export function useVersionedMutation(loadLatest?: () => Promise<void>, conflictMessage?: string) {
  const text = useBilingualText()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')

  async function run(operation: () => Promise<void>, reload = false) {
    if (lock.current || (conflict && !reload)) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await operation()
    } catch (cause) {
      if (!reload && loadLatest && isConflictError(cause)) setConflict(true)
      else setError(reload ? text('未能取得新版本，输入已保留。请重试。', 'Could not get a newer version. Your edits are safe. Try again.')
        : getApiErrorMessage(cause, text('操作失败，输入已保留，请重试。', 'Changes were not saved. Please retry.')))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function reload() {
    if (!loadLatest) return
    void run(async () => {
      await loadLatest()
      setConflict(false)
    }, true)
  }

  const feedback = conflict ? <RetryNotice onRetry={reload} loading={busy} retryLabel={text('刷新最新数据', 'Load latest version')}>
    {error || conflictMessage || text('项目已更新。刷新会替换本地修改，请核对新版本后再编辑。', 'This project changed. Reload to replace your edits with the latest version.')}
  </RetryNotice> : error ? <Alert color="red" role="alert">{error}</Alert> : null
  return { run, busy, conflict, feedback, markConflict: () => setConflict(true), clearFeedback: () => { setError(''); setConflict(false) } }
}
