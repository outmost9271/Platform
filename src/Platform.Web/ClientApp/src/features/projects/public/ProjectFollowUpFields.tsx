import { SimpleGrid, Text, Textarea, type InputWrapperProps } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useLanguage } from '@Shared/i18n/I18n'
import { AppMultiSelect } from '@Shared/ui/AppSelect'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import type { ProjectFollowUpOptions, ProjectFollowUpPeople } from '../api/projectApi'
import {
  hasProjectFollowUpChanges, projectFollowUpDraft, projectFollowUpErrors, projectFollowUpSummary, projectFollowUpTextLimit,
  reconcileProjectFollowUp, selectProjectChannels, type ProjectFollowUpDraft,
} from '../model/projectFollowUps'
import { projectChoices } from '../model/workflow'

function firstError(content: HTMLTextAreaElement | null) {
  return content?.form?.querySelector<HTMLElement>(
    ':is(input,button,textarea)[aria-invalid="true"]:not(:disabled),[data-error] input:not(:disabled,[type="hidden"])'
  )
}

export function useProjectFollowUpForm(initialDate: string) {
  const [draft, setDraft] = useState(() => projectFollowUpDraft(initialDate))
  const [submitted, setSubmitted] = useState(false)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  function validate(options: ProjectFollowUpOptions) {
    setSubmitted(true)
    if (!Object.keys(projectFollowUpErrors(draft, options)).length) return true
    requestAnimationFrame(() => firstError(contentRef.current)?.focus())
    return false
  }
  return {
    draft, submitted, contentRef, dirty: hasProjectFollowUpChanges(draft, initialDate), validate,
    change: (patch: Partial<ProjectFollowUpDraft>) => setDraft((current) => ({ ...current, ...patch })),
    reconcile: (options: ProjectFollowUpOptions) => setDraft((current) => reconcileProjectFollowUp(current, options)),
    reset: (date: string | null, fields?: Pick<ProjectFollowUpDraft, 'content' | 'nextPlan'>) => {
      const fresh = projectFollowUpDraft(initialDate)
      const { content, nextPlan } = fields ?? fresh
      setDraft({ ...fresh, date, content, nextPlan })
      setSubmitted(false)
    },
  }
}

export function ProjectFollowUpFields({ form, options, onPickerChange, embedded = false }: {
  form: ReturnType<typeof useProjectFollowUpForm>
  options?: ProjectFollowUpOptions
  onPickerChange: (opened: boolean) => void
  embedded?: boolean
}) {
  const text = useBilingualText()
  const { locale } = useLanguage()
  const { draft, change, submitted, contentRef } = form
  const errors: Record<string, string> = submitted && options ? projectFollowUpErrors(draft, options, text) : {}
  const activePicker = useRef<string | null>(null)
  useEffect(() => {
    if (embedded) return
    // After reloading rejected selections, return to the first field that needs attention.
    const field = (submitted ? firstError(contentRef.current) : null) ?? contentRef.current
    field?.focus()
  }, [contentRef, embedded])
  function picker(field: string, opened: boolean) {
    if (!opened && activePicker.current !== field) return
    activePicker.current = opened ? field : null
    onPickerChange(opened)
  }
  function multiSelect(label: string, error?: string) {
    return {
      label, error, searchable: true, clearable: true, openOnFocus: false, 'aria-invalid': !!error,
      clearButtonProps: { 'aria-label': text(`清除选择：${label}`, `Clear selection: ${label}`) },
      nothingFoundMessage: text('没有匹配项', 'No matches'),
      onDropdownOpen: () => picker(label, true), onDropdownClose: () => picker(label, false),
    }
  }
  function targetFields({ contacts, channels }: ProjectFollowUpOptions) {
    const byId = new Map(channels?.map((channel) => [channel.id, channel]))
    const channelIds = draft.channels.map(({ channelId }) => channelId)
    const missingContacts = channelIds.some((id) => !byId.get(id)?.contacts.length)
    const order: InputWrapperProps['inputWrapperOrder'] = embedded ? ['label', 'input', 'description', 'error'] : undefined
    const noContacts = text('暂无有效客户联系人，请先在项目资料中选择。', 'Select active customer contacts in the project first.')
    const noOptions = text('暂无可选项', 'No options available')
    const targets = <>
      <AppMultiSelect {...multiSelect(text('客户联系人', 'Customer contacts'), errors.contactIds)}
        required={!channels?.length} aria-required={!channels?.length} disabled={!contacts.length} inputWrapperOrder={order}
        description={embedded && !contacts.length ? noContacts : channels?.length && contacts.length
          ? text('请选择客户联系人或渠道，也可同时选择。', 'Choose customer contacts, channels or both.') : undefined}
        placeholder={draft.contactIds.length ? undefined : contacts.length ? text('选择客户联系人', 'Choose customer contacts')
          : embedded ? noOptions : noContacts}
        data={projectChoices(contacts, [], '').data} value={draft.contactIds} onChange={(contactIds) => change({ contactIds })} />
      {channels && <AppMultiSelect {...multiSelect(text('渠道', 'Channels'), errors.channels || (submitted && missingContacts
        ? text('请移除没有联系人的渠道或先补充联系人。', 'Remove channels without contacts or add contacts first.') : undefined))}
        disabled={!channels.length} required={!contacts.length && !!channels.length} aria-required={!contacts.length && !!channels.length}
        inputWrapperOrder={order}
        description={!channels.length ? text('项目尚未关联渠道，如需跟进渠道，请先在项目资料中选择。', 'To follow up with a channel, link it in the project first.') : undefined}
        placeholder={channelIds.length ? undefined : embedded && !channels.length ? noOptions : text('选择渠道', 'Choose channels')}
        data={projectChoices(channels, [], '').data} value={channelIds}
        onChange={(ids) => change({ channels: selectProjectChannels(draft.channels, ids) })} />}
    </>
    return <>
      {embedded && channels ? <SimpleGrid cols={2}>{targets}</SimpleGrid> : targets}
      {draft.channels.map(({ channelId, contactIds }, index) => {
        const channel = byId.get(channelId)
        if (!channel) return null
        const label = text(`渠道联系人 · ${channel.fullName}`, `Channel contacts · ${channel.fullName}`)
        const error = channel.contacts.length ? errors[`channels.${index}.contactIds`] : text('该渠道暂无有效联系人，请先添加联系人或取消选择该渠道。',
          'This channel has no active contacts. Add a contact or deselect the channel.')
        return <AppMultiSelect key={channelId} {...multiSelect(label, error)} required aria-required disabled={!channel.contacts.length}
          styles={{ label: { overflowWrap: 'anywhere' } }}
          placeholder={contactIds.length ? undefined : text('选择渠道联系人', 'Choose channel contacts')}
          data={projectChoices(channel.contacts, [], '').data} value={contactIds}
          onChange={(ids) => change({ channels: draft.channels.map((item) => item.channelId === channelId ? { channelId, contactIds: ids } : item) })} />
      })}
    </>
  }
  return <>
    {!embedded && <WorkDatePickerInput inDialog required clearable label={text('跟进日期', 'Follow-up date')} value={draft.date}
      valueFormatter={locale === 'zh' ? undefined : ({ date }) => String(date ?? '')}
      popoverProps={{ onOpen: () => picker('date', true), onClose: () => picker('date', false) }}
      error={errors.date} onChange={(date) => change({ date })} />}
    {options && targetFields(options)}
    <Textarea ref={contentRef} data-autofocus={!embedded || undefined} required autosize minRows={4} maxRows={10} maxLength={projectFollowUpTextLimit}
      label={text('跟进内容', 'Follow-up details')} placeholder={text('记录本次沟通的重点、客户反馈和进展', 'Summarize the discussion, customer feedback and progress')}
      value={draft.content} onChange={(event) => change({ content: event.currentTarget.value })} error={errors.content} />
    <Textarea autosize minRows={2} maxRows={6} maxLength={projectFollowUpTextLimit} label={text('下一步计划', 'Next steps')}
      placeholder={text('选填，记录后续行动和时间安排', 'Optional: note the next actions and dates')}
      value={draft.nextPlan} onChange={(event) => change({ nextPlan: event.currentTarget.value })} error={errors.nextPlan} />
  </>
}

export function ProjectFollowUpSummary({ item, canReadChannels }: { item: ProjectFollowUpPeople; canReadChannels: boolean }) {
  const text = useBilingualText()
  return projectFollowUpSummary(item, canReadChannels, text).map((line, index) =>
    <Text key={index} size="sm" c="dimmed" style={{ overflowWrap: 'anywhere' }}>{line}</Text>)
}
