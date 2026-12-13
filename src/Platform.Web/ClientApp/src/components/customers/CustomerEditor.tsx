import { Alert, getDefaultZIndex, Stack, Text } from '@mantine/core'
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload, useBlocker, type Blocker } from 'react-router'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'

interface CustomerEditorProps {
  title: string
  opened: boolean
  unavailable?: boolean
  onExitTransitionEnd?: () => void
  saving: boolean
  error: string
  isDirty: () => boolean
  onClose: () => void
  onSubmit: ComponentProps<'form'>['onSubmit']
  noValidate?: boolean
  children: ReactNode
}

type BlockedNavigation = Extract<Blocker, { state: 'blocked' }>

// The profile and contacts share a route. Only the open modal may register a blocker.
function CustomerLeaveGuard({ saving, isDirty, onBlock }: Pick<CustomerEditorProps, 'saving' | 'isDirty'> & {
  onBlock: (navigation: BlockedNavigation) => void
}) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const customer = (search: string) => new URLSearchParams(search).get('customer')
    const leaving = currentLocation.pathname !== nextLocation.pathname ||
      customer(currentLocation.search) !== customer(nextLocation.search)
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

/** Only the current customer form participates in this confirmation, never other saved modules. */
export function CustomerEditor({
  title, opened, unavailable, onExitTransitionEnd, saving, error, isDirty, onClose, onSubmit, noValidate, children,
}: CustomerEditorProps) {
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
      {opened && <CustomerLeaveGuard saving={saving} isDirty={isDirty} onBlock={setConfirmation} />}
      <DraggableModal
        title={title}
        opened={opened}
        onClose={requestClose}
        onExitTransitionEnd={() => {
          exit.onExitTransitionEnd()
          onExitTransitionEnd?.()
        }}
        size="lg"
        busy={saving}
        withCloseButton={!exit.display}
        trapFocus={!confirming}
        closeOnClickOutside={!saving && !confirming}
        closeOnEscape={!saving && !confirming}
        attributes={{ content: { inert: !opened || confirming || undefined } }}
      >
        <form onSubmit={onSubmit} noValidate={noValidate} aria-busy={saving}>
          <Stack>
            {error && <Alert color="red" role="alert">{error}</Alert>}
            {children}
            <FormActions
              onCancel={requestClose}
              cancelLabel={t('common.modal.cancel')}
              submitLabel={t('customers.save')}
              saving={exit.display}
            />
          </Stack>
        </form>
      </DraggableModal>
      <DraggableModal
        appearance="compact"
        size="sm"
        zIndex={getDefaultZIndex('modal') + 1}
        title={t('customers.discard_title')}
        opened={opened && confirming}
        onClose={keepEditing}
      >
        <Stack>
          <Text size="sm">{t('customers.discard_message')}</Text>
          <FormActions
            onCancel={keepEditing}
            cancelLabel={t('customers.keep_editing')}
            submitLabel={t('customers.discard')}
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
