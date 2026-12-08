import { Textarea, TextInput } from '@mantine/core'
import { useForm, type UseFormReturnType } from '@mantine/form'
import { useTranslation } from 'react-i18next'

type ProductLineInput = { name: string; description: string }

export function useProductLineForm() {
  const { t } = useTranslation()
  return useForm<ProductLineInput>({
    initialValues: { name: '', description: '' },
    validate: { name: (value) => (!value.trim() || value.length > 100 ? t('productLines.name_error') : null) },
  })
}

export function ProductLineFields({ form }: { form: UseFormReturnType<ProductLineInput> }) {
  const { t } = useTranslation()
  return (
    <>
      <TextInput
        label={t('productLines.name')}
        aria-label={t('productLines.name')}
        required
        maxLength={100}
        {...form.getInputProps('name')}
      />
      <Textarea label={t('productLines.description')} maxLength={1000} minRows={3} {...form.getInputProps('description')} />
    </>
  )
}
