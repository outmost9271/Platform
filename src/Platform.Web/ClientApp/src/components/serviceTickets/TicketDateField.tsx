import { Button, Stack, TextInput } from '@mantine/core'
import { type ComponentProps, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { isBusinessDate } from './ticketFilters'

type Props = Omit<ComponentProps<typeof WorkDatePickerInput>, 'value' | 'onChange' | 'type' | 'onBlur'> & {
  value?: string | null
  onChange: (value: string | null) => void
  onBlur?: () => void
  'data-path'?: string
}

export function TicketDateField({ value, onChange, ...props }: Props) {
  const { t } = useTranslation()
  const [manual, setManual] = useState(false)
  const dateValue = value && isBusinessDate(value) ? value : null
  const manualActive = manual || Boolean(value && !dateValue)
  const ariaLabel = typeof props.label === 'string' ? props.label : undefined
  return <Stack gap={2}>
    {manualActive ? <TextInput label={props.label} aria-label={ariaLabel} required={props.required} name={props.name}
      value={value ?? ''} onChange={(event) => onChange(event.currentTarget.value || null)} onBlur={props.onBlur} data-path={props['data-path']}
      inputWrapperOrder={['label', 'input', 'description', 'error']} description={t('serviceTickets.date_format')}
      error={props.error} disabled={props.disabled} />
      : <WorkDatePickerInput aria-label={ariaLabel} unavailableLabel={(_, reason) => t(`serviceTickets.date_${reason}_limit`)}
        {...props} popoverProps={{ ...props.popoverProps, middlewares: { flip: true, shift: { padding: 8, crossAxis: true } } }}
        value={dateValue} onChange={onChange} />}
    <Button variant="subtle" size="compact-xs" style={{ alignSelf: 'flex-start' }} disabled={props.disabled}
      onClick={() => {
        if (manualActive && value && !dateValue) onChange(null)
        setManual(!manualActive)
      }}>{t(manualActive ? 'serviceTickets.use_calendar' : 'serviceTickets.manual_date')}</Button>
  </Stack>
}
