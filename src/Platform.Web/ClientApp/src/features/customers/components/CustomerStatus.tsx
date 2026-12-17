import { Badge, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { RegistrationStatus } from '../api/customersApi'

const dangerStatuses: readonly RegistrationStatus[] = ['cancelled', 'revoked', 'revoked_not_cancelled']

export const customerStatusColor = (status: RegistrationStatus) =>
  status === 'normal' ? undefined : dangerStatuses.includes(status) ? 'red' : 'orange'

/** Dedicated status fields show all values. Compact summaries can omit the normal state. */
export function CustomerStatus({ status, showNormal = false, size }: {
  status: RegistrationStatus
  showNormal?: boolean
  size?: 'md' | 'lg'
}) {
  const { t } = useTranslation()
  if (status === 'normal') return showNormal ? <Text component="span" c="dimmed">{t('customers.status.normal')}</Text> : null
  return (
    <Badge component="span" color={customerStatusColor(status)} size={size} variant="light" style={{ flexShrink: 0 }}>
      {t(`customers.status.${status}`)}
    </Badge>
  )
}
