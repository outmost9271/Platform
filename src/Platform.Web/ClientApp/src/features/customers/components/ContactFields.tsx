import { Grid, SimpleGrid, Textarea, TextInput } from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { RepeatedTextInputs } from '@Shared/ui/RepeatedTextInputs'
import { maxEmailLength, maxEmails, maxPhones } from '../model/contactForm'
import type { ContactInput } from '../api/customerModulesApi'

export function ContactFields({ form }: { form: UseFormReturnType<ContactInput> }) {
  const { t } = useTranslation()
  const { phones, emails, isEmployed } = form.values
  return (
    <>
      <Grid>
        <Grid.Col span={6}>
          <TextInput label={t('customerModules.name')} required maxLength={100} data-autofocus {...form.getInputProps('name')} />
        </Grid.Col>
        <Grid.Col span={3}>
          <AppSelect
            label={t('customerModules.gender')}
            clearable
            clearButtonProps={{ 'aria-hidden': false, tabIndex: 0, 'aria-label': `${t('common.button.clear')}：${t('customerModules.gender')}` }}
            data={['male', 'female'].map((value) => ({ value, label: t(`customerModules.${value}`) }))}
            {...form.getInputProps('gender')}
          />
        </Grid.Col>
        <Grid.Col span={3}>
          <AppSelect
            label={t('customerModules.is_employed')}
            clearable
            clearButtonProps={{ 'aria-hidden': false, tabIndex: 0, 'aria-label': `${t('common.button.clear')}：${t('customerModules.is_employed')}` }}
            data={[
              { value: 'yes', label: t('customerModules.yes') },
              { value: 'no', label: t('customerModules.no') },
            ]}
            value={isEmployed === null ? null : isEmployed ? 'yes' : 'no'}
            onChange={(value) => form.setFieldValue('isEmployed', value === null ? null : value === 'yes')}
          />
        </Grid.Col>
      </Grid>
      <SimpleGrid cols={2}>
        <TextInput
          label={t('customerModules.salutation')}
          placeholder={t('customerModules.salutation_placeholder')}
          maxLength={100}
          {...form.getInputProps('salutation')}
        />
        <TextInput label={t('customerModules.position')} maxLength={100} {...form.getInputProps('position')} />
      </SimpleGrid>
      <RepeatedTextInputs
        label={t('customerModules.phone')}
        addLabel={t('customerModules.add_phone')}
        removeLabel={t('customerModules.remove_phone')}
        count={phones.length}
        maxItems={maxPhones}
        canRemove={phones.length > 1 || Boolean(phones[0])}
        error={form.errors.phones}
        inputProps={(index) => {
          const label = t('customerModules.phone_number', { number: index + 1 })
          return {
            type: 'tel', required: phones.length > 1, label, 'aria-label': label,
            maxLength: 40, ...form.getInputProps(`phones.${index}`),
          }
        }}
        onAdd={() => form.insertListItem('phones', '')}
        onRemove={(index) => phones.length === 1 ? form.setFieldValue('phones', ['']) : form.removeListItem('phones', index)}
      />
      <RepeatedTextInputs
        label={t('customerModules.email')}
        addLabel={t('customerModules.add_email')}
        removeLabel={t('customerModules.remove_email')}
        count={emails.length}
        maxItems={maxEmails}
        canRemove={emails.length > 1 || Boolean(emails[0])}
        error={form.errors.emails}
        inputProps={(index) => ({
          type: 'email', label: t('customerModules.email_number', { number: index + 1 }),
          maxLength: maxEmailLength, ...form.getInputProps(`emails.${index}`),
        })}
        onAdd={() => form.insertListItem('emails', '')}
        onRemove={(index) => emails.length === 1 ? form.setFieldValue('emails', ['']) : form.removeListItem('emails', index)}
      />
      <Textarea label={t('customerModules.attitude')} maxLength={1000} rows={3} resize="vertical" {...form.getInputProps('attitude')} />
      <Textarea label={t('customerModules.notes')} maxLength={1000} rows={3} resize="vertical" {...form.getInputProps('notes')} />
    </>
  )
}
