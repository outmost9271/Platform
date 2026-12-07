import { Alert, Button, Stack, Text, Title } from '@mantine/core'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Components/ui/AppSelect'
import { RemoteChoiceSelect } from './RemoteChoiceSelect'
import type { ProblemLevel } from './serviceTicketsApi'

export interface FaultHandlingValues {
  problemLevel: string | null
  productLineId: string | null
}
export function FaultHandlingFields({
  value,
  onChange,
  errors,
  levels,
  loadError,
  onRetry,
}: {
  value: FaultHandlingValues
  onChange: (field: keyof FaultHandlingValues, value: string | null) => void
  errors: { problemLevel?: ReactNode; productLineId?: ReactNode }
  levels: ProblemLevel[]
  loadError: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  return (
    <Stack component="section" aria-label={t('serviceTickets.fault')} gap="sm">
      <Title order={4}>{t('serviceTickets.fault')}</Title>
      {loadError && (
        <Alert color="red">
          <Text>{t('serviceTickets.options_error')}</Text>
          <Button variant="default" onClick={onRetry}>
            {t('customers.retry')}
          </Button>
        </Alert>
      )}
      <AppSelect
        label={t('serviceTickets.problem_level')}
        aria-label={t('serviceTickets.problem_level')}
        required
        allowDeselect={false}
        placeholder={t('serviceTickets.select')}
        data={levels}
        maxDropdownHeight={350}
        renderOption={({ option }) => (
          <Text size="sm" style={{ whiteSpace: 'normal' }}>
            {option.label}
          </Text>
        )}
        value={value.problemLevel}
        onChange={(next) => onChange('problemLevel', next)}
        error={errors.problemLevel}
      />
      <RemoteChoiceSelect
        url="/api/product-lines/options"
        label={t('serviceTickets.product_line')}
        value={value.productLineId}
        required
        error={errors.productLineId}
        onChange={(next) => onChange('productLineId', next)}
      />
    </Stack>
  )
}
