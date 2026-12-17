import { Text } from '@mantine/core'
import { useElementSize } from '@mantine/hooks'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RowAction } from '@Shared/ui/RowAction'
import { customerPageSize } from '../hooks/useCustomerPage'

export function CustomerRecordActions({ contact = false, name, editing, disabled, onEdit, onDelete }: {
  contact?: boolean
  name: string
  editing: boolean
  disabled: boolean
  onEdit: () => void
  onDelete: () => Promise<void>
}) {
  const { t } = useTranslation()
  const editTrigger = useRef<HTMLButtonElement>(null)
  const remove = useRef<() => Promise<void>>(null)
  // A provider confirmation can outlive this record. Never write with a revoked token or a stale callback.
  useLayoutEffect(() => {
    remove.current = disabled || editing ? null : onDelete
    return () => { remove.current = null }
  }, [disabled, editing, onDelete])
  useEffect(() => {
    if (editing || !editTrigger.current) return
    // Restore the exact action after the record dialog resumes its focus trap.
    const timer = window.setTimeout(() => {
      editTrigger.current?.focus({ preventScroll: true })
      editTrigger.current = null
    })
    return () => window.clearTimeout(timer)
  }, [editing])

  return (
    <>
      <RowAction
        action="edit"
        label={t(contact ? 'customerModules.edit_contact' : 'customers.edit')}
        disabled={disabled}
        onClick={(event) => {
          editTrigger.current = event.currentTarget
          onEdit()
        }}
      />
      <ConfirmRowAction
        action="delete"
        label={t(contact ? 'customerModules.delete_contact' : 'customers.delete')}
        message={t(contact ? 'customerModules.delete_confirm' : 'customers.delete_confirm', { name })}
        disabled={disabled}
        onConfirm={() => remove.current?.()}
      />
    </>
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
