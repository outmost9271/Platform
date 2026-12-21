import { Grid, Group, Radio, SimpleGrid, Textarea } from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import {
  currentSelections, followUpSelection, followUpTextLimit, followUpTypes, hasFollowUpChoices, selectChannels,
  type followUpDraft, type FollowUpContact, type FollowUpOptions,
} from '../model/customerFollowUps'

function contactChoices(contacts: FollowUpContact[]) {
  const labels = new Map<string, number>()
  return contacts.map(({ id, name, position }) => {
    const label = position ? `${name} · ${position}` : name
    const count = (labels.get(label) ?? 0) + 1
    labels.set(label, count)
    return { value: id, label: count === 1 ? label : `${label} (${count})` }
  })
}

/** One customer form for both the customer file and the board. The host owns loading and saving. */
export function CustomerFollowUpFields({ form, options, loadingContacts, notice, contentRef, onPickerChange, embedded = false }: {
  form: UseFormReturnType<ReturnType<typeof followUpDraft>>
  embedded?: boolean
  options?: FollowUpOptions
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
  const contacts = options?.contacts ?? []
  const channels = new Map(options?.channels?.map((channel) => [channel.id, channel]))
  // Never render an obsolete pill (which would fall back to its raw ID), even before the effect runs.
  const selected = options && currentSelections(form.values, options)
  function updateChannels(next: ReturnType<typeof selectChannels>) {
    form.setFieldValue('channelIds', next.channelIds)
    form.setFieldValue('channelContacts', next.channelContacts)
    for (const id of form.values.channelIds) {
      if (!next.channelIds.includes(id)) form.clearFieldError(`channelContacts.${id}`)
    }
  }
  useEffect(() => {
    const active = activePicker.current
    if (active && ((active === 'channelIds' && !channels.size) ||
      (active.startsWith('channelContacts.') && !selected?.channelIds.some((id) => active === `channelContacts.${id}`)))) {
      picker(active, false)
    }
    if (!type || !selected) return
    if (selected.contactIds.length !== form.values.contactIds.length) {
      form.setFieldValue('contactIds', selected.contactIds)
      form.setFieldError('contactIds', t('customerModules.follow_up.invalid_contact'))
    }
    const removed = selected.channelIds.length !== form.values.channelIds.length
    if (removed || selected.invalidChannelContacts.length) updateChannels(selected)
    if (removed) form.setFieldError('channelIds', t('customerModules.follow_up.invalid_channel'))
    for (const id of selected.invalidChannelContacts) {
      form.setFieldError(`channelContacts.${id}`, t('customerModules.follow_up.invalid_channel_contact'))
    }
  }, [form, selected, type, channels, t])

  const contactPlaceholder = loadingContacts ? 'customerModules.follow_up.loading_contacts'
    : options && !contacts.length ? source ? 'customerModules.follow_up.no_customer_contacts' : 'customerModules.follow_up.no_contacts'
      : 'customerModules.follow_up.choose_contact'
  const channelPlaceholder = loadingContacts ? 'customerModules.follow_up.loading_contacts'
    : options?.channels === null ? 'customerModules.follow_up.no_channel_access'
      : options && !channels.size ? 'customerModules.follow_up.no_channels' : 'customerModules.choose_channels'
  const sourceHint = options?.channels === null
    ? contacts.length ? 'customerModules.follow_up.required_contact' : 'customerModules.follow_up.no_contacts'
    : options && !hasFollowUpChoices(type, options) ? 'customerModules.follow_up.no_sources' : 'customerModules.follow_up.source_hint'
  const header = !embedded && (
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
            form.setValues(followUpSelection(next))
            form.clearFieldError('breakthroughAchieved')
          }} />
      </Grid.Col>
    </Grid>
  )
  const breakthrough = type === 'keyContactBreakthrough'
  const showChannels = source && (!embedded || !!options?.channels)
  const contactRequired = !source || (embedded && options?.channels === null)
  const targets = <>
    {type && <AppMultiSelect key={type} required={contactRequired} aria-required={contactRequired} searchable clearable openOnFocus={false}
      inputWrapperOrder={embedded ? ['label', 'input', 'description', 'error'] : undefined}
      label={t(source ? 'customerModules.follow_up.customer_contact' : 'customerModules.follow_up.contact')}
      description={source && !form.errors.contactIds ? t(sourceHint) : undefined}
      data={contactChoices(contacts)} disabled={!contacts.length} aria-busy={loadingContacts}
      placeholder={selected?.contactIds.length ? undefined : t(contactPlaceholder)}
      nothingFoundMessage={t('customerModules.follow_up.no_match')}
      onDropdownOpen={() => picker('contactIds', true)} onDropdownClose={() => picker('contactIds', false)}
      {...form.getInputProps('contactIds')} value={selected?.contactIds ?? []}
      onChange={(ids) => {
        form.setFieldValue('contactIds', ids)
        if (ids.length && !selected?.channelIds.length) form.clearFieldError('channelIds')
      }} />}
    {breakthrough && (
      <Radio.Group required label={t('customerModules.follow_up.result')} error={form.errors.breakthroughAchieved}
        value={form.values.breakthroughAchieved?.toString() ?? ''}>
        <Group gap="lg" mt="xs">
          {[true, false].map((achieved) => (
            <Radio key={String(achieved)} required aria-invalid={!!form.errors.breakthroughAchieved}
              {...form.getInputProps('breakthroughAchieved', { withError: false })}
              value={String(achieved)} onChange={() => form.setFieldValue('breakthroughAchieved', achieved)}
              label={t(achieved ? 'customerModules.follow_up.achieved' : 'customerModules.follow_up.not_achieved')} />
          ))}
        </Group>
      </Radio.Group>
    )}
    {showChannels && <AppMultiSelect key={options?.channels ? 'linked' : 'unavailable'} searchable clearable openOnFocus={false}
      label={t('customerModules.channels')}
      data={Array.from(channels, ([value, { fullName }]) => ({ value, label: fullName }))}
      disabled={!channels.size} aria-busy={loadingContacts}
      placeholder={selected?.channelIds.length ? undefined : t(channelPlaceholder)} nothingFoundMessage={t('channels.noMatch')}
      onDropdownOpen={() => picker('channelIds', true)} onDropdownClose={() => picker('channelIds', false)}
      {...form.getInputProps('channelIds')} value={selected?.channelIds ?? []}
      onChange={(ids) => {
        updateChannels(selectChannels(form.getValues(), ids))
        if (ids.length && !selected?.contactIds.length) form.clearFieldError('contactIds')
      }} />}
  </>
  return <>
    {header}
    {breakthrough || (embedded && showChannels) ? <SimpleGrid cols={2}>{targets}</SimpleGrid> : targets}
    {showChannels && selected?.channelIds.map((id) => {
      const channel = channels.get(id)!
      const field = `channelContacts.${id}` as const
      const ids = selected.channelContacts[id]
      return <AppMultiSelect key={id} required aria-required searchable clearable openOnFocus={false}
        label={t('customerModules.follow_up.channel_contact', { name: channel.fullName })} styles={{ label: { overflowWrap: 'anywhere' } }}
        data={contactChoices(channel.contacts)} disabled={!channel.contacts.length}
        placeholder={channel.contacts.length && !ids.length ? t('customerModules.follow_up.choose_channel_contact') : undefined}
        nothingFoundMessage={t('customerModules.follow_up.no_match')}
        onDropdownOpen={() => picker(field, true)} onDropdownClose={() => picker(field, false)}
        {...form.getInputProps(field)} value={ids}
        error={channel.contacts.length ? form.errors[field] : t('customerModules.follow_up.no_channel_contacts')}
        onChange={(next) => {
          form.setFieldValue(field, next)
          if (!next.length) form.setFieldError(field, t('customerModules.follow_up.required_channel_contact'))
        }} />
    })}
    {type && notice}
    <Textarea ref={contentRef} data-autofocus={!embedded || undefined} required autosize minRows={4} maxRows={10} maxLength={followUpTextLimit}
      label={t('customerModules.follow_up.content')} {...form.getInputProps('content')} />
    <Textarea autosize minRows={2} maxRows={6} maxLength={followUpTextLimit}
      label={t('customerModules.follow_up.next_plan')} placeholder={t('customerModules.follow_up.optional')} {...form.getInputProps('nextPlan')} />
  </>
}
