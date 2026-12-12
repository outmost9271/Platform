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
  ...groupProps
}: Omit<GroupProps, 'children'> & {
  total: number
  page: number
  pageSize?: number
  onPageChange: (page: number) => void
  children: ReactNode
  appearance?: 'default' | 'compact'
}) {
  const compact = appearance === 'compact'
  return (
    <Group justify="space-between" {...groupProps}>
      <Text size="sm" c="dimmed" fw={compact ? 500 : undefined} role="status">
        {children}
      </Text>
      {total > pageSize && (
        <PageNumbers size={compact ? 'sm' : undefined} value={page} onChange={onPageChange} total={Math.ceil(total / pageSize)} />
      )}
    </Group>
  )
}
