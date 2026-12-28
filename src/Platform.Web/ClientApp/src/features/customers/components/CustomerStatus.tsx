import { Badge, type ComboboxItem } from '@mantine/core'
import {
  mdiAlertCircleOutline,
  mdiAlertOutline,
  mdiCancel,
  mdiCheckCircleOutline,
  mdiClockAlertOutline,
  mdiHelpCircleOutline,
  mdiMinusCircleOutline,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { registrationStatuses, type RegistrationStatus } from '../api/customersApi'
import styles from '../CustomerWorkspace.module.css'

export const customerStatusAppearance = {
  normal: { color: 'teal', icon: mdiCheckCircleOutline },
  cancelled: { color: 'gray', icon: mdiMinusCircleOutline },
  revoked: { color: 'red', icon: mdiCancel },
  revoked_not_cancelled: { color: 'pink', icon: mdiClockAlertOutline },
  abnormal: { color: 'orange', icon: mdiAlertOutline },
  other_abnormal: { color: 'violet', icon: mdiAlertCircleOutline },
  unverified: { color: 'blue', icon: mdiHelpCircleOutline },
} satisfies Record<RegistrationStatus, { color: string; icon: string }>

export function CustomerStatus({ status, size }: { status: RegistrationStatus; size?: 'md' | 'lg' }) {
  const { t } = useTranslation()
  const { color, icon } = customerStatusAppearance[status]
  return (
    <Badge
      component="span"
      className={styles.statusBadge}
      color={color}
      variant="light"
      size={size}
      leftSection={<Icon path={icon} size="1.15em" aria-hidden />}
    >
      {t(`customers.status.${status}`)}
    </Badge>
  )
}

export function renderCustomerStatusOption({ option }: { option: ComboboxItem }) {
  const status = registrationStatuses.find((value) => value === option.value)
  return status ? <CustomerStatus status={status} size="lg" /> : option.label
}
