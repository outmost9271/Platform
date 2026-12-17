import { Grid, Text, Textarea } from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import { useRef, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { AppSelect } from '@Shared/ui/AppSelect'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { followUpMethods, followUpTextLimit, type followUpDraft, type FollowUpContact } from '../model/customerFollowUps'

/** One customer form for both the customer file and the board. The host owns loading, selection and saving. */
export function CustomerFollowUpFields({ form, contacts, loadingContacts, notice, contentRef, onPickerChange }: {
  form: UseFormReturnType<ReturnType<typeof followUpDraft>>
  contacts?: readonly FollowUpContact[] | null
  loadingContacts?: boolean
  notice?: ReactNode
  contentRef?: Ref<HTMLTextAreaElement>
  onPickerChange?: (opened: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const activePicker = useRef<string | null>(null)
  function picker(field: string, opened: boolean) {
    if (!opened && activePicker.current !== field) return
    activePicker.current = opened ? field : null
    onPickerChange?.(opened)
  }
  const clearButton = (label: string) => ({
    'aria-hidden': false, tabIndex: 0, 'aria-label': `${t('common.button.clear')}：${label}`,
  })
  const labels = new Map<string, number>()
  return <>
    <Grid columns={24}>
      <Grid.Col span={9}>
        <WorkDatePickerInput inDialog required label={t('customerModules.follow_up.date')}
          valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')}
          popoverProps={{ onOpen: () => picker('date', true), onClose: () => picker('date', false) }}
          {...form.getInputProps('date')} />
      </Grid.Col>
      <Grid.Col span={9}>
        <AppSelect label={t('customerModules.follow_up.contact')} searchable clearable
          clearButtonProps={clearButton(t('customerModules.follow_up.contact'))}
          disabled={!contacts?.length && !form.values.contactId} aria-busy={loadingContacts}
          placeholder={loadingContacts ? t('customerModules.follow_up.loading_contacts')
            : contacts?.length === 0 ? t('customerModules.empty_contacts') : t('customerModules.follow_up.choose_contact')}
          nothingFoundMessage={t('customerModules.follow_up.no_match')}
          renderOption={({ option }) => <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{option.label}</Text>}
          data={contacts?.map(({ id, name, position }) => {
            const label = position ? `${name} · ${position}` : name
            const count = (labels.get(label) ?? 0) + 1
            labels.set(label, count)
            return { value: id, label: count === 1 ? label : `${label} (${count})` }
          }) ?? []}
          onDropdownOpen={() => picker('contactId', true)} onDropdownClose={() => picker('contactId', false)}
          {...form.getInputProps('contactId')} />
      </Grid.Col>
      <Grid.Col span={6}>
        <AppSelect label={t('customerModules.follow_up.method')} clearable
          clearButtonProps={clearButton(t('customerModules.follow_up.method'))}
          placeholder={t('customerModules.follow_up.optional')}
          data={followUpMethods.map((value) => ({ value, label: t(`customerModules.follow_up.methods.${value}`) }))}
          onDropdownOpen={() => picker('method', true)} onDropdownClose={() => picker('method', false)}
          {...form.getInputProps('method')} />
      </Grid.Col>
    </Grid>
    {notice}
    <Textarea ref={contentRef} data-autofocus required autosize minRows={4} maxRows={10} maxLength={followUpTextLimit}
      label={t('customerModules.follow_up.content')} {...form.getInputProps('content')} />
    <Textarea autosize minRows={2} maxRows={6} maxLength={followUpTextLimit}
      label={t('customerModules.follow_up.next_plan')} placeholder={t('customerModules.follow_up.optional')}
      {...form.getInputProps('nextPlan')} />
  </>
}
