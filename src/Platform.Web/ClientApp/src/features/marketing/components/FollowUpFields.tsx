import { Button, Group, Stack, Text, Textarea } from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import { useId, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { CustomerFollowUpFields } from '@Features/customers/public/CustomerFollowUpFields'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { Empty } from '@Shared/ui/Empty'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { followUpTextLimit, type FollowUpContext, type FollowUpDraft, type FollowUpKind } from '../model/followUps'

function RecentFollowUps({ kind, history, planLabel }: {
  kind: FollowUpKind; history: FollowUpContext['history']; planLabel: string
}) {
  const { t } = useTranslation()
  const text = useBilingualText()
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const title = text('最近跟进记录', 'Recent follow-ups')
  if (!history.length) return <Empty appearance="compact" title={text('暂无跟进记录', 'No follow-ups yet')} />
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

export function FollowUpFields({ kind, form, context, contentRef, onPickerChange }: {
  kind: FollowUpKind; form: UseFormReturnType<FollowUpDraft>; context: FollowUpContext
  contentRef: Ref<HTMLTextAreaElement>; onPickerChange: (opened: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const text = useBilingualText()
  const planLabel = kind === 'customer' ? t('customerModules.follow_up.next_plan') : text('下一步计划', 'Next steps')
  return <Stack gap="sm" miw={0}>
    {kind === 'customer' ? <CustomerFollowUpFields form={form} contacts={context.contacts} contentRef={contentRef}
      onPickerChange={onPickerChange} /> : <>
      <WorkDatePickerInput inDialog required clearable w={214} maw="100%"
        label={kind === 'channel' ? t('channels.followUpDate') : text('跟进日期', 'Follow-up date')}
        valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')}
        popoverProps={{ onOpen: () => onPickerChange(true), onClose: () => onPickerChange(false) }}
        {...form.getInputProps('date')} />
      <Textarea ref={contentRef} data-autofocus required autosize minRows={4} maxRows={10} maxLength={followUpTextLimit}
        label={kind === 'channel' ? t('channels.followUpContent') : text('跟进内容', 'Follow-up details')} {...form.getInputProps('content')} />
      {kind === 'project' && <Textarea autosize minRows={2} maxRows={6} maxLength={followUpTextLimit} label={planLabel}
        placeholder={text('选填', 'Optional')} {...form.getInputProps('nextPlan')} />}
    </>}
    <RecentFollowUps kind={kind} history={context.history} planLabel={planLabel} />
  </Stack>
}
