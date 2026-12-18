import { Alert, getDefaultZIndex, Stack, Text } from '@mantine/core'
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload, useBlocker, type Blocker } from 'react-router'
import { DraggableModal } from './DraggableModal'
import { FormActions } from './FormActions'
import { useExitSnapshot } from '@Shared/hooks/useExitSnapshot'

interface RecordEditorProps {
  title: string
  /** A detail and its editing panels can share a path but differ in record or tab. */
  recordParam?: string | readonly string[]
  opened: boolean
  unavailable?: boolean
  size?: 'md' | 'lg'
  saving: boolean
  submitDisabled?: boolean
  error: string
  isDirty: () => boolean
  onClose: () => void
  onSubmit: ComponentProps<'form'>['onSubmit']
  children: ReactNode
}

type BlockedNavigation = Extract<Blocker, { state: 'blocked' }>

// Only the open modal may register a blocker.
function RecordLeaveGuard({ saving, isDirty, recordParam, onBlock }: Pick<RecordEditorProps, 'saving' | 'isDirty' | 'recordParam'> & {
  onBlock: (navigation: BlockedNavigation) => void
}) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const params = typeof recordParam === 'string' ? [recordParam] : recordParam
    const current = new URLSearchParams(currentLocation.search)
    const next = new URLSearchParams(nextLocation.search)
    const leaving = currentLocation.pathname !== nextLocation.pathname ||
      params?.some((name) => current.get(name) !== next.get(name)) === true
    return leaving && (saving || isDirty())
  })
  useBeforeUnload((event) => {
    if (saving || isDirty()) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (saving) blocker.reset()
    else onBlock(blocker)
  }, [blocker, saving, onBlock])
  return null
}

/** The caller owns the draft, validation, and persistence. */
export function RecordEditor({
  title, opened, unavailable, recordParam, size = 'lg', saving, submitDisabled, error, isDirty, onClose, onSubmit, children,
}: RecordEditorProps) {
  const { t } = useTranslation()
  const exit = useExitSnapshot(opened, saving)
  const [confirmation, setConfirmation] = useState<'close' | BlockedNavigation | null>(null)
  const confirming = confirmation !== null
  const navigation = confirmation === 'close' ? null : confirmation
  if ((!opened || unavailable) && confirming) setConfirmation(null)
  if (unavailable) return null
  const keepEditing = () => {
    navigation?.reset()
    setConfirmation(null)
  }
  const requestClose = () => {
    if (!opened || saving || confirming) return
    if (isDirty()) setConfirmation('close')
    else onClose()
  }

  return (
    <>
      {opened && <RecordLeaveGuard recordParam={recordParam} saving={saving} isDirty={isDirty} onBlock={setConfirmation} />}
      <DraggableModal
        title={title}
        opened={opened}
        onClose={requestClose}
        onExitTransitionEnd={exit.onExitTransitionEnd}
        size={size}
        busy={saving}
        withCloseButton={!exit.display}
        trapFocus={!confirming}
        closeOnClickOutside={!saving && !confirming}
        closeOnEscape={!saving && !confirming}
        attributes={{ content: { inert: !opened || confirming || undefined } }}
      >
        <form onSubmit={onSubmit} noValidate aria-busy={saving}>
          <Stack>
            {error && <Alert color="red" role="alert">{error}</Alert>}
            {children}
            <FormActions
              onCancel={requestClose}
              cancelLabel={t('common.modal.cancel')}
              submitLabel={t('common.modal.save')}
              saving={exit.display}
              submitDisabled={submitDisabled}
            />
          </Stack>
        </form>
      </DraggableModal>
      <DraggableModal
        appearance="compact"
        size="sm"
        zIndex={getDefaultZIndex('modal') + 1}
        title={t('common.modal.discard_title')}
        opened={opened && confirming}
        onClose={keepEditing}
      >
        <Stack>
          <Text size="sm">{t('common.modal.discard_message')}</Text>
          <FormActions
            onCancel={keepEditing}
            cancelLabel={t('common.modal.keep_editing')}
            submitLabel={t('common.modal.discard')}
            submitColor="red"
            onSubmitClick={() => {
              setConfirmation(null)
              onClose()
              navigation?.proceed()
            }}
          />
        </Stack>
      </DraggableModal>
    </>
  )
}
