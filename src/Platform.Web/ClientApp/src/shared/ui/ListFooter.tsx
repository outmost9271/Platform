import { Group, Pagination, Text, type GroupProps, type PaginationProps } from '@mantine/core'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import classes from '@Shared/styles/RecordList.module.css'

export function PageNumbers(props: PaginationProps) {
  const { t } = useTranslation()
  return (
    <Pagination
      gap={6}
      radius="var(--app-field-radius)"
      classNames={{ root: classes.pagination, control: classes.pageControl }}
      getControlProps={(edge) => ({ 'aria-label': t(`common.pagination.${edge}`) })}
      {...props}
    />
  )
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
    <Group justify="space-between" gap="sm" miw={0} {...groupProps}>
      <Text size="sm" c="dimmed" fw={500} style={{ fontVariantNumeric: 'tabular-nums' }} role="status" aria-busy={pending || undefined}>
        {pending ? '\u00a0' : children}
      </Text>
      {!pending && total > pageSize && (
        <PageNumbers size={compact ? 'input-xs' : 'input-sm'} value={page} onChange={onPageChange} total={Math.ceil(total / pageSize)} />
      )}
    </Group>
  )
}
