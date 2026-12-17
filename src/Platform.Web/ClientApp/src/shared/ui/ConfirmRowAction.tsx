import { Text } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { RowAction, type RowActionProps } from './RowAction'

type ConfirmAction = Extract<RowActionProps['action'], 'delete' | 'reset'>

interface Confirmation {
  action: ConfirmAction
  title: string
  message: string
  onConfirm: () => void | Promise<void>
}

/** For confirmations that close on consent; use a dedicated dialog for recoverable failures. */
export function useActionConfirmation() {
  const modals = useModals()
  const { t } = useTranslation()
  return ({ action, title, message, onConfirm }: Confirmation) => modals.openConfirmModal({
    title,
    children: <Text size="sm">{message}</Text>,
    labels: { cancel: t('common.modal.cancel'), confirm: t('common.modal.confirm') },
    confirmProps: { color: action === 'delete' ? 'red' : 'orange' },
    onConfirm,
  })
}

export function ConfirmRowAction({ action, label, message, onConfirm, ...props }:
  Omit<RowActionProps, 'onClick' | 'action'> & Omit<Confirmation, 'title'>) {
  const confirm = useActionConfirmation()
  const { closeModal } = useModals()
  const confirmation = useRef<string>(undefined)
  // A global confirmation must not outlive a record removed by refresh or lost access.
  useEffect(() => () => {
    if (confirmation.current) closeModal(confirmation.current)
  }, [closeModal])
  return <RowAction {...props} action={action} label={label}
    onClick={() => { confirmation.current = confirm({ action, title: label, message, onConfirm }) }} />
}
