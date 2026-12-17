import { ActionIcon, Menu, Text } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { mdiDeleteOutline, mdiDotsHorizontal } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useElementSize } from '@mantine/hooks'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmRowAction, useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { customerPageSize } from '../hooks/useCustomerPage'

export function CustomerDeleteAction({ contact = false, name, disabled, onDelete }: {
  contact?: boolean
  name: string
  disabled: boolean
  onDelete: () => Promise<void>
}) {
  const { t } = useTranslation()
  const remove = useRef<() => Promise<void>>(null)
  const confirm = useActionConfirmation()
  const { closeModal } = useModals()
  const modal = useRef<string>(undefined)
  useLayoutEffect(() => () => {
    if (modal.current) closeModal(modal.current)
  }, [name, closeModal])
  // A provider confirmation can outlive this record. Never write with a revoked token or a stale callback.
  useLayoutEffect(() => {
    remove.current = disabled ? null : onDelete
    return () => { remove.current = null }
  }, [disabled, onDelete])
  const onConfirm = () => remove.current?.()
  if (contact) return (
    <ConfirmRowAction key={name} action="delete" label={t('customerModules.delete_contact')}
      message={t('customerModules.delete_confirm', { name })} disabled={disabled} onConfirm={onConfirm} />
  )
  return (
    <Menu position="bottom-end" width="max-content">
      <Menu.Target>
        <ActionIcon variant="default" size="var(--app-toolbar-field-size)" disabled={disabled}
          aria-label={t('customers.more_actions')}>
          <Icon path={mdiDotsHorizontal} size={1} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item color="red" disabled={disabled} leftSection={<Icon path={mdiDeleteOutline} size={0.8} aria-hidden />}
          onClick={() => {
            modal.current = confirm({ action: 'delete', title: t('customers.delete'),
              message: t('customers.delete_confirm', { name }), onConfirm })
          }}>
          {t('customers.delete')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

/** Preserve the last rendered height, never the previous page's rows, actions or count. */
export function CustomerPageResults({ contacts, page, setPage, total, pending, validating, children }: {
  contacts?: boolean
  page: number
  setPage: (page: number) => void
  total?: number
  pending: boolean
  validating: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  const { ref, height } = useElementSize()
  const hidden = total === undefined && !pending
  return (
    <>
      <div ref={ref} hidden={hidden} aria-busy={validating || pending}>
        {pending ? (
          <PendingRegion minHeight={height || (contacts ? 112 : 225)}>
            <Text c="dimmed" role="status" pos="sticky" top="var(--mantine-spacing-md)">{t('customers.loading')}</Text>
          </PendingRegion>
        ) : children}
      </div>
      {!hidden && total !== 0 && (
        <ListFooter px="md" pending={pending} total={total ?? 0} pageSize={customerPageSize} page={page} onPageChange={setPage}>
          {total !== undefined && t(contacts ? 'customerModules.total' : 'customers.total', { count: total })}
        </ListFooter>
      )}
    </>
  )
}
