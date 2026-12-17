import { Group, Pagination, Text, type GroupProps, type PaginationProps } from '@mantine/core'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

export function PageNumbers(props: PaginationProps) {
  const { t } = useTranslation()
  return <Pagination getControlProps={(edge) => ({ 'aria-label': t(`common.pagination.${edge}`) })} {...props} />
}

export function ListFooter({
  total,
  page,
  pageSize = 30,
  onPageChange,
  children,
  appearance = 'default',
  pending = false,
  ...groupProps
}: Omit<GroupProps, 'children'> & {
  total: number
  page: number
  pageSize?: number
  onPageChange: (page: number) => void
  children: ReactNode
  appearance?: 'default' | 'compact'
  /** The current scope has no confirmed total yet. Never announce a synthetic zero. */
  pending?: boolean
}) {
  const compact = appearance === 'compact'
  return (
    <Group justify="space-between" {...groupProps}>
      <Text size="sm" c="dimmed" fw={compact ? 500 : undefined} role="status" aria-busy={pending || undefined}>
        {pending ? '\u00a0' : children}
      </Text>
      {!pending && total > pageSize && (
        <PageNumbers size={compact ? 'sm' : undefined} value={page} onChange={onPageChange} total={Math.ceil(total / pageSize)} />
      )}
    </Group>
  )
}
