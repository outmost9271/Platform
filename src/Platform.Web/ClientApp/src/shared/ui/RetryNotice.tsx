import { Alert, Button, Group, Text } from '@mantine/core'
import { mdiAlertCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'

export function RetryNotice({
  children, retryLabel, onRetry, loading, appearance = 'default', className,
}: {
  children: ReactNode
  retryLabel: string
  onRetry: () => void
  loading?: boolean
  appearance?: 'default' | 'quiet'
  className?: string
}) {
  const quiet = appearance === 'quiet'
  return (
    <Alert color="red" role="alert" aria-busy={loading || undefined} className={className}
      styles={quiet ? { wrapper: { alignItems: 'center' }, icon: { marginTop: 0 } } : undefined}
      icon={quiet ? <Icon path={mdiAlertCircleOutline} size={0.85} aria-hidden="true" /> : undefined}>
      <Group justify="space-between">
        <Text size="sm">{children}</Text>
        <Button type="button" variant={quiet ? 'subtle' : 'default'} size={quiet ? undefined : 'xs'}
          disabled={loading} loading={loading} onClick={onRetry}>{retryLabel}</Button>
      </Group>
    </Alert>
  )
}
