import { TextInput, Title } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Components/ui/AppSelect'
import { registrationStatuses, type Customer } from './customersApi'

type Section = 'all' | 'base' | 'alias'

function valuesOf(customer?: Customer) {
  return {
    fullName: customer?.fullName ?? '',
    shortName: customer?.shortName ?? '',
    registrationStatus: customer?.registrationStatus ?? registrationStatuses[0],
  }
}

export function useCustomerForm(section: Section = 'all') {
  const { t } = useTranslation()
  const form = useForm({
    initialValues: valuesOf(),
    validate: {
      fullName: (value) => section !== 'alias' && (!value.trim() || value.length > 200) ? t('customers.name_error') : null,
      shortName: (value) => section !== 'base' && value.length > 100 ? t('customers.short_name_error') : null,
      registrationStatus: (value) =>
        section !== 'alias' && !registrationStatuses.includes(value) ? t('customers.status_error') : null,
    },
  })
  const begin = (customer?: Customer) => {
    form.setInitialValues(valuesOf(customer))
    form.reset()
  }
  const changedSinceOpen = (customer: Customer) => {
    const initial = form.getInitialValues()
    return (section !== 'base' && initial.shortName !== (customer.shortName ?? '')) ||
      (section !== 'alias' && (initial.fullName !== customer.fullName || initial.registrationStatus !== customer.registrationStatus))
  }
  return { ...form, section, begin, changedSinceOpen }
}

export function CustomerFields({ form, section = form.section }: { form: ReturnType<typeof useCustomerForm>; section?: Section }) {
  const { t } = useTranslation()
  return (
    <>
      {section !== 'alias' && (
        <>
          <TextInput required maxLength={200} data-autofocus label={t('customers.full_name')} {...form.getInputProps('fullName')} />
          <AppSelect
            label={t('customers.registration_status')}
            required
            allowDeselect={false}
            data={registrationStatuses.map((value) => ({ value, label: t(`customers.status.${value}`) }))}
            {...form.getInputProps('registrationStatus')}
          />
        </>
      )}
      {section === 'all' && <Title order={4}>{t('customerModules.alias')}</Title>}
      {section !== 'base' && (
        <TextInput
          maxLength={100}
          label={t('customers.short_name')}
          description={section === 'alias' ? t('customerModules.alias_help') : undefined}
          data-autofocus={section === 'alias' || undefined}
          {...form.getInputProps('shortName')}
        />
      )}
    </>
  )
}
