import { Group, Pagination, Text } from '@mantine/core'
import type { ReactNode } from 'react'

export function ListFooter({
  total,
  page,
  pageSize = 30,
  onPageChange,
  children,
}: {
  total: number
  page: number
  pageSize?: number
  onPageChange: (page: number) => void
  children: ReactNode
}) {
  return (
    <Group justify="space-between">
      <Text size="sm" c="dimmed" role="status">
        {children}
      </Text>
      {total > pageSize && <Pagination value={page} onChange={onPageChange} total={Math.ceil(total / pageSize)} />}
    </Group>
  )
}
