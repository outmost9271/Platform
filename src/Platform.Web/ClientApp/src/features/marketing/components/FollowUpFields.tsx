import { Button, Group, Stack, Text, Textarea } from '@mantine/core'
import type { FormErrors } from '@mantine/form'
import { useId, useMemo, useRef, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { Empty } from '@Shared/ui/Empty'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { followUpMethods, followUpTextLimit, type FollowUpContext, type FollowUpDraft, type FollowUpKind } from '../model/followUps'

interface FollowUpFieldsProps {
  kind: FollowUpKind
  draft: FollowUpDraft
  context: FollowUpContext
  errors: FormErrors
  change: (next: FollowUpDraft) => void
  contentRef: Ref<HTMLTextAreaElement>
  onPickerChange: (opened: boolean) => void
}

function contactOptions(contacts: FollowUpContext['contacts']) {
  const counts = new Map<string, number>()
  return contacts.map(({ id, name, position }) => {
    const label = position ? `${name} · ${position}` : name
    const count = (counts.get(label) ?? 0) + 1
    counts.set(label, count)
    return { value: id, label: count === 1 ? label : `${label} (${count})` }
  })
}

function DateAndContactFields({ kind, draft, context, errors, change, onPickerChange }: Omit<FollowUpFieldsProps, 'contentRef'>) {
  const { t, i18n } = useTranslation()
  const text = useBilingualText()
  const contacts = useMemo(() => contactOptions(context.contacts), [context.contacts])
  const activePicker = useRef<keyof FollowUpDraft | null>(null)
  function pickerChanged(field: 'date' | 'method' | 'contactId', opened: boolean) {
    // A delayed close from the previous picker must not re-enable Escape on the dialog.
    if (!opened && activePicker.current !== field) return
    activePicker.current = opened ? field : null
    onPickerChange(opened)
  }

  const dateField = <WorkDatePickerInput inDialog required clearable w={214} maw="100%"
    label={kind === 'customer' ? t('customerModules.follow_up.date')
      : kind === 'channel' ? t('channels.followUpDate') : text('跟进日期', 'Follow-up date')}
    valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')}
    value={draft.date} error={errors.date} onChange={(date) => change({ ...draft, date })}
    popoverProps={{ onOpen: () => pickerChanged('date', true), onClose: () => pickerChanged('date', false) }} />
  if (kind !== 'customer') return dateField
  return <Group gap="sm" align="flex-start">
    {dateField}
    <AppSelect clearable allowDeselect={false} w={150} label={t('customerModules.follow_up.method')}
      placeholder={t('customerModules.follow_up.optional')} value={draft.method} error={errors.method}
      data={followUpMethods.map((value) => ({ value, label: t(`customerModules.follow_up.methods.${value}`) }))}
      onChange={(value) => change({ ...draft, method: followUpMethods.find((method) => method === value) ?? null })}
      onDropdownOpen={() => pickerChanged('method', true)} onDropdownClose={() => pickerChanged('method', false)} />
    <AppSelect clearable allowDeselect={false} searchable flex="1 1 13rem" miw={0} label={t('customerModules.follow_up.contact')}
      placeholder={t('customerModules.follow_up.choose_contact')} value={draft.contactId} error={errors.contactId}
      data={contacts} nothingFoundMessage={contacts.length ? t('customerModules.follow_up.no_match') : t('customerModules.empty_contacts')}
      renderOption={({ option }) => <Text size="sm" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{option.label}</Text>}
      onChange={(contactId) => change({ ...draft, contactId })}
      onDropdownOpen={() => pickerChanged('contactId', true)} onDropdownClose={() => pickerChanged('contactId', false)} />
  </Group>
}

function RecentFollowUps({ kind, history, planLabel }: {
  kind: FollowUpKind; history: FollowUpContext['history']; planLabel: string
}) {
  const { t } = useTranslation()
  const text = useBilingualText()
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const title = text('最近跟进记录', 'Recent follow-ups')
  if (!history.length) return <Empty appearance="compact" description={kind === 'customer' ? t('customerModules.follow_up.empty')
    : kind === 'channel' ? t('channels.noFollowUps') : text('暂无跟进记录', 'No follow-ups yet')} />
  return <Stack gap="xs">
    <Group justify="space-between" gap="xs">
      <Text size="sm" fw={600}>{title}</Text>
      <Button type="button" variant="subtle" size="compact-sm" aria-expanded={expanded} aria-controls={listId}
        onClick={() => setExpanded((value) => !value)}>
        {expanded ? text('收起', 'Collapse') : history.length === 1 ? text('展开全文', 'Show full text')
          : text(`展开最近 ${history.length} 条`, `Show last ${history.length} follow-ups`)}
      </Button>
    </Group>
    <RecordList id={listId} aria-label={title}>
      {(expanded ? history : history.slice(0, 1)).map((item) => <RecordListItem key={item.id}>
        <Stack gap={4} w="100%" miw={0}>
          <Group gap="sm">
            <Text component="time" dateTime={item.date} size="sm" fw={600}>{item.date}</Text>
            <Text size="sm" c="dimmed">{text('跟进人：', 'Followed up by ')}{item.authorName}</Text>
            {expanded && kind === 'customer' && item.contactName && <Text size="sm" c="dimmed">
              {t('customerModules.follow_up.with_contact', { name: item.contactName })}
            </Text>}
            {expanded && kind === 'customer' && item.method && <Text size="sm" c="dimmed">
              {t(`customerModules.follow_up.methods.${item.method}`, { defaultValue: item.method })}
            </Text>}
          </Group>
          <Text size="sm" lineClamp={expanded ? undefined : 2} style={{ whiteSpace: expanded ? 'pre-wrap' : 'normal' }}>{item.content}</Text>
          {expanded && kind !== 'channel' && item.nextPlan && <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            <Text span inherit c="dimmed">{planLabel}{text('：', ': ')}</Text>{item.nextPlan}
          </Text>}
        </Stack>
      </RecordListItem>)}
    </RecordList>
  </Stack>
}

export function FollowUpFields({ kind, draft, context, errors, change, contentRef, onPickerChange }: FollowUpFieldsProps) {
  const { t } = useTranslation()
  const text = useBilingualText()
  const planLabel = kind === 'customer' ? t('customerModules.follow_up.next_plan') : text('下一步计划', 'Next steps')
  return <Stack gap="sm" miw={0}>
    <DateAndContactFields kind={kind} draft={draft} context={context} errors={errors} change={change} onPickerChange={onPickerChange} />
    <Textarea ref={contentRef} data-autofocus required autosize minRows={4} maxRows={10} maxLength={followUpTextLimit}
      label={kind === 'customer' ? t('customerModules.follow_up.content')
        : kind === 'channel' ? t('channels.followUpContent') : text('跟进内容', 'Follow-up details')}
      value={draft.content} error={errors.content} onChange={(event) => change({ ...draft, content: event.currentTarget.value })} />
    {kind !== 'channel' && <Textarea autosize minRows={2} maxRows={6} maxLength={followUpTextLimit} label={planLabel}
      placeholder={kind === 'customer' ? t('customerModules.follow_up.optional') : text('选填', 'Optional')}
      value={draft.nextPlan} error={errors.nextPlan} onChange={(event) => change({ ...draft, nextPlan: event.currentTarget.value })} />}
    <RecentFollowUps key={context.history[0]?.id} kind={kind} history={context.history} planLabel={planLabel} />
  </Stack>
}
