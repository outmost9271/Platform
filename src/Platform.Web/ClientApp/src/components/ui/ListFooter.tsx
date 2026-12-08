import { Group, Pagination, Text, type GroupProps } from '@mantine/core'
import type { ReactNode } from 'react'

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
      {total > pageSize && <Pagination size={compact ? 'sm' : undefined} value={page} onChange={onPageChange} total={Math.ceil(total / pageSize)} />}
    </Group>
  )
}
