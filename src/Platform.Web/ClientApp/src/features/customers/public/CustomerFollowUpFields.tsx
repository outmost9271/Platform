import { Grid, Textarea } from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { followUpTextLimit, followUpTypes, type followUpDraft, type FollowUpOptions } from '../model/customerFollowUps'

/** One customer form for both the customer file and the board. The host owns loading, selection and saving. */
export function CustomerFollowUpFields({ form, contacts, channels, loadingContacts, notice, contentRef, onPickerChange }: FollowUpOptions & {
  form: UseFormReturnType<ReturnType<typeof followUpDraft>>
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
  const type = form.values.followUpType
  const source = type === 'opportunitySource'
  const field = source ? 'channelIds' : 'contactIds'
  const options = source ? channels : contacts
  const selected = form.values[field]
  // A poll or manual reload may remove a link. Keep the other selections and the text intact.
  useEffect(() => {
    if (!type || !selected.length || (!source && !contacts)) return
    const available = new Set(options?.map(({ id }) => id))
    const valid = selected.filter((id) => available.has(id))
    if (valid.length !== selected.length) {
      form.setFieldValue(field, valid)
      form.setFieldError(field, t(source ? 'customerModules.follow_up.invalid_channel' : 'customerModules.follow_up.invalid_contact'))
    }
  }, [type, selected, source, contacts, options, form, field, t])

  const labels = new Map<string, number>()
  const choices = source ? channels?.map(({ id, fullName }) => ({ value: id, label: fullName }))
    : contacts?.map(({ id, name, position }) => {
      const label = position ? `${name} · ${position}` : name
      const count = (labels.get(label) ?? 0) + 1
      labels.set(label, count)
      return { value: id, label: count === 1 ? label : `${label} (${count})` }
    })
  const placeholder = source
    ? !channels ? 'customerModules.follow_up.no_channel_access'
      : channels.length ? 'customerModules.follow_up.choose_channel' : 'customerModules.follow_up.no_channels'
    : loadingContacts ? 'customerModules.follow_up.loading_contacts'
      : contacts?.length === 0 ? 'customerModules.follow_up.no_contacts' : 'customerModules.follow_up.choose_contact'
  return <>
    <Grid>
      <Grid.Col span={6}>
        <WorkDatePickerInput inDialog required label={t('customerModules.follow_up.date')}
          valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')}
          popoverProps={{ onOpen: () => picker('date', true), onClose: () => picker('date', false) }}
          {...form.getInputProps('date')} />
      </Grid.Col>
      <Grid.Col span={6}>
        <AppSelect required allowDeselect={false} label={t('customerModules.follow_up.type')}
          placeholder={t('customerModules.follow_up.choose_type')}
          data={followUpTypes.map((value) => ({ value, label: t(`customerModules.follow_up.types.${value}`) }))}
          onDropdownOpen={() => picker('followUpType', true)} onDropdownClose={() => picker('followUpType', false)}
          {...form.getInputProps('followUpType')}
          onChange={(value) => {
            const next = followUpTypes.find((entry) => entry === value)
            if (!next || next === type) return
            form.setFieldValue('followUpType', next)
            form.setFieldValue('contactIds', [])
            form.setFieldValue('channelIds', [])
          }} />
      </Grid.Col>
    </Grid>
    {type && <AppMultiSelect key={field} required={!source} aria-required={!source} searchable clearable openOnFocus={false}
      label={t(source ? 'customerModules.follow_up.channel' : 'customerModules.follow_up.contact')}
      data={choices ?? []} disabled={!choices?.length} aria-busy={!source && loadingContacts}
      placeholder={selected.length ? undefined : t(placeholder)}
      nothingFoundMessage={t(source ? 'channels.noMatch' : 'customerModules.follow_up.no_match')}
      onDropdownOpen={() => picker(field, true)} onDropdownClose={() => picker(field, false)}
      {...form.getInputProps(field)} />}
    {type === 'keyContactBreakthrough' && notice}
    <Textarea ref={contentRef} data-autofocus required autosize minRows={4} maxRows={10} maxLength={followUpTextLimit}
      label={t('customerModules.follow_up.content')} {...form.getInputProps('content')} />
    <Textarea autosize minRows={2} maxRows={6} maxLength={followUpTextLimit}
      label={t('customerModules.follow_up.next_plan')} placeholder={t('customerModules.follow_up.optional')} {...form.getInputProps('nextPlan')} />
  </>
}
