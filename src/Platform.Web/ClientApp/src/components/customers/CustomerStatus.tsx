import { Badge, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { RegistrationStatus } from './customersApi'

const dangerStatuses: readonly RegistrationStatus[] = ['cancelled', 'revoked', 'revoked_not_cancelled']

export const customerStatusColor = (status: RegistrationStatus) =>
  status === 'normal' ? undefined : dangerStatuses.includes(status) ? 'red' : 'orange'

/** Normal status is omitted in a list, but explicitly named in a details field. */
export function CustomerStatus({ status, showNormal = false }: { status: RegistrationStatus; showNormal?: boolean }) {
  const { t } = useTranslation()
  if (status === 'normal') return showNormal ? <Text c="dimmed">{t('customers.status.normal')}</Text> : null
  return (
    <Badge color={customerStatusColor(status)} variant="light" style={{ flexShrink: 0 }}>
      {t(`customers.status.${status}`)}
    </Badge>
  )
}
