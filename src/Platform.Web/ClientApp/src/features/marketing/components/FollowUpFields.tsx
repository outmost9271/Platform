import { Button, Group, Stack, Text } from '@mantine/core'
import type { UseFormReturnType } from '@mantine/form'
import { useId, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { CustomerFollowUpFields } from '@Features/customers/public/CustomerFollowUpFields'
import { followUpSummary } from '@Features/customers/public/followUps'
import { ProjectFollowUpFields, ProjectFollowUpSummary, type useProjectFollowUpForm } from '@Features/projects/public/ProjectFollowUpFields'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { Empty } from '@Shared/ui/Empty'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import type { FollowUpContext, FollowUpDraft, FollowUpKind } from '../model/followUps'

function RecentFollowUps({ kind, context }: { kind: FollowUpKind; context: FollowUpContext }) {
  const { history } = context
  const { t } = useTranslation()
  const text = useBilingualText()
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const title = text('最近跟进记录', 'Recent follow-ups')
  const planLabel = kind === 'customer' ? t('customerModules.follow_up.next_plan') : text('下一步计划', 'Next steps')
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
            {kind === 'customer' && item.followUpType && Object.entries(followUpSummary(item, t, !!context.customer?.channels)).map(([key, value]) =>
              value && <Text key={key} size="sm" c="dimmed">{value}</Text>)}
          </Group>
          {kind === 'project' && item.project && <ProjectFollowUpSummary item={item.project} canReadChannels={!!context.project?.channels} />}
          <Text size="sm" lineClamp={expanded ? undefined : 2} style={{ whiteSpace: expanded ? 'pre-wrap' : 'normal' }}>{item.content}</Text>
          {expanded && item.nextPlan && <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
            <Text span inherit c="dimmed">{planLabel}{text('：', ': ')}</Text>{item.nextPlan}
          </Text>}
        </Stack>
      </RecordListItem>)}
    </RecordList>
  </Stack>
}

export function FollowUpFields({ kind, form, projectForm, context, contentRef, onPickerChange }: {
  kind: FollowUpKind; form: UseFormReturnType<FollowUpDraft>; projectForm: ReturnType<typeof useProjectFollowUpForm>; context: FollowUpContext
  contentRef: Ref<HTMLTextAreaElement>; onPickerChange: (opened: boolean) => void
}) {
  return <Stack gap="sm" miw={0}>
    {kind === 'project' ? context.project && <ProjectFollowUpFields form={projectForm} options={context.project} onPickerChange={onPickerChange} />
      : <CustomerFollowUpFields form={form} options={context.customer} contentRef={contentRef} onPickerChange={onPickerChange} />}
    <RecentFollowUps kind={kind} context={context} />
  </Stack>
}
