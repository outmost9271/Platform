import { Text } from '@mantine/core'
import { useElementSize } from '@mantine/hooks'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ListFooter } from '@Components/ui/ListFooter'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { customerPageSize } from '../hooks/useCustomerPage'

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
