import { ActionIcon, Button, Stack, TextInput, Tooltip } from '@mantine/core'
import { mdiCalendarBlankOutline, mdiKeyboardOutline } from '@mdi/js'
import { type ComponentProps, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { isBusinessDate } from '../model/ticketFilters'
import { TicketIcon } from './TicketVisuals'
import styles from '../TicketDetails.module.css'

type Props = Omit<ComponentProps<typeof WorkDatePickerInput>, 'value' | 'onChange' | 'type' | 'onBlur'> & {
  compact?: boolean
  value?: string | null
  onChange: (value: string | null) => void
  onBlur?: () => void
  'data-path'?: string
}

export function TicketDateField({ value, onChange, compact, ...props }: Props) {
  const { t } = useTranslation()
  const [manual, setManual] = useState(false)
  const dateValue = value && isBusinessDate(value) ? value : null
  const manualActive = manual || Boolean(value && !dateValue)
  const ariaLabel = typeof props.label === 'string' ? props.label : undefined
  const label = t(manualActive ? 'serviceTickets.use_calendar' : 'serviceTickets.manual_date')
  const toggle = () => {
    if (manualActive && value && !dateValue) onChange(null)
    setManual(!manualActive)
  }
  return <Stack gap={2} pos={compact ? 'relative' : undefined}>
    {manualActive ? <TextInput autoFocus={compact} label={props.label} aria-label={ariaLabel} required={props.required} name={props.name}
      value={value ?? ''} onChange={(event) => onChange(event.currentTarget.value || null)} onBlur={props.onBlur} data-path={props['data-path']}
      inputWrapperOrder={['label', 'input', 'description', 'error']} description={t('serviceTickets.date_format')}
      error={props.error} disabled={props.disabled} />
      : <WorkDatePickerInput aria-label={ariaLabel} unavailableLabel={(_, reason) => t(`serviceTickets.date_${reason}_limit`)}
        {...props} popoverProps={{ ...props.popoverProps, middlewares: { flip: true, shift: { padding: 8, crossAxis: true } } }}
        value={dateValue} onChange={onChange} />}
    {compact ? <Tooltip label={label}>
      <ActionIcon variant="subtle" color="gray" size="sm" aria-label={label} className={styles.dateMode} disabled={props.disabled} onClick={toggle}>
        <TicketIcon path={manualActive ? mdiCalendarBlankOutline : mdiKeyboardOutline} size={.74} />
      </ActionIcon>
    </Tooltip> : <Button variant="subtle" size="compact-xs" style={{ alignSelf: 'flex-start' }} disabled={props.disabled} onClick={toggle}>{label}</Button>}
  </Stack>
}
