import { Stack, Text } from '@mantine/core'
import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload, useBlocker } from 'react-router'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'

export interface DraftStatus {
  dirty: boolean
  busy: boolean
}

export const cleanDraft: DraftStatus = { dirty: false, busy: false }

// Only the active detail editor is mounted. Keep one router blocker for the whole workspace.
export const ProjectDraftContext = createContext<{
  setStatus: (status: DraftStatus) => void
  bypass: (navigate: () => void) => void
} | null>(null)

export function useProjectDraftStatus(dirty: boolean, busy: boolean) {
  const guard = useContext(ProjectDraftContext)
  if (!guard) throw new Error('Missing project draft context')
  const { setStatus, bypass } = guard
  useLayoutEffect(() => {
    setStatus(dirty || busy ? { dirty, busy } : cleanDraft)
    return () => setStatus(cleanDraft)
  }, [setStatus, dirty, busy])
  return bypass
}

export function useProjectLeaveGuard({ dirty, busy }: DraftStatus) {
  const { t } = useTranslation()
  const bypassing = useRef(false)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (bypassing.current || !dirty) return false
    if (currentLocation.pathname !== nextLocation.pathname) return true
    const current = new URLSearchParams(currentLocation.search)
    const next = new URLSearchParams(nextLocation.search)
    return (
      current.get('project') !== next.get('project') ||
      current.get('mode') !== next.get('mode') ||
      (current.get('tab') ?? 'stage') !== (next.get('tab') ?? 'stage') ||
      (current.get('tab') === 'quote' && current.get('edit') !== next.get('edit'))
    )
  })
  useBeforeUnload((event) => {
    if (!dirty) return
    event.preventDefault()
    event.returnValue = ''
  })

  // Dismiss a navigation prompt opened while a save or reload was still in flight.
  useEffect(() => {
    if (!dirty && blocker.state === 'blocked') blocker.reset()
  }, [blocker, dirty])

  // Successful writes may navigate before React has committed the new clean snapshot.
  const bypass = (navigate: () => void) => {
    bypassing.current = true
    try {
      navigate()
    } finally {
      bypassing.current = false
    }
  }

  const dialog = dirty && blocker.state === 'blocked' && (
    <DraggableModal opened appearance="compact" title={t('projects.common.unsaved_hint')} onClose={blocker.reset}>
      <Stack>
        <Text size="sm">{t(busy ? 'projects.common.wait_for_save' : 'projects.common.discard_hint')}</Text>
        <FormActions
          onCancel={blocker.reset}
          cancelLabel={t('projects.common.continue_editing')}
          submitLabel={t('projects.common.discard')}
          submitColor="red"
          submitDisabled={busy}
          onSubmitClick={blocker.proceed}
        />
      </Stack>
    </DraggableModal>
  )
  return { dialog, bypass }
}
