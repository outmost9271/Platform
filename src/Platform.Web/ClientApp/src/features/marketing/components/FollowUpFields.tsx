import { Grid, Input, SegmentedControl, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { useBoardRead } from '../hooks/useBoardRead'
import { onlyProject, targetsUrl, type BoardFollowUpType, type CustomerSelection, type FollowUpTarget, type TargetPage } from '../model/followUps'
import type { Period } from '../model/plans'
import { FollowUpTargetSelect } from './FollowUpTargets'

export function FollowUpFields({ userId, admin, week, customer, project, type, date, dateError, selectCustomer, selectType,
  selectProject, changeDate, onPickerChange }: {
  userId: string; admin: boolean; week: Period; customer?: CustomerSelection; project?: FollowUpTarget
  type: BoardFollowUpType; date: string | null; dateError?: React.ReactNode
  selectCustomer: (customer: CustomerSelection) => void
  selectType: (type: BoardFollowUpType, project?: FollowUpTarget) => void
  selectProject: (project: FollowUpTarget) => void
  changeDate: (date: string | null) => void; onPickerChange: (opened: boolean) => void
}) {
  const text = useBilingualText()
  const { t, i18n } = useTranslation()
  const scope = customer && { customerId: customer.id, admin }
  // Availability and automatic selection always use the unfiltered total, never a search result.
  const projects = useBoardRead<TargetPage>(scope ? targetsUrl(scope) : null, userId, false)
  const available = !projects.error && !!projects.data?.total
  const label = t('customerModules.follow_up.type')
  const picker = { userId, onPickerChange }
  return <>
    <Grid columns={10}>
      <Grid.Col span={7}>
        <FollowUpTargetSelect {...picker} scope={{ period: week }} selected={customer}
          select={({ id, name }, token) => selectCustomer({ id, name, token })} />
      </Grid.Col>
      <Grid.Col span={3}>
        <WorkDatePickerInput inDialog required label={t('customerModules.follow_up.date')} value={date} onChange={changeDate}
          valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')} error={dateError}
          popoverProps={{ onOpen: () => onPickerChange(true), onClose: () => onPickerChange(false) }} />
      </Grid.Col>
    </Grid>
    <Stack gap={4}>
      <Input.Label labelElement="div" required>{label}</Input.Label>
      <SegmentedControl<BoardFollowUpType> fullWidth aria-label={label} aria-required disabled={!customer} value={type}
        onChange={(value) => selectType(value, value === 'project' ? onlyProject(projects.data) : undefined)} data={[
          { value: 'opportunitySource', label: t('customerModules.follow_up.types.opportunitySource') },
          { value: 'keyContactBreakthrough', label: t('customerModules.follow_up.types.keyContactBreakthrough') },
          { value: 'project', label: text('项目跟进', 'Project follow-up'), disabled: !available },
        ]} />
      {customer && (projects.error ? <ReadError error={projects.error} retry={() => void projects.mutate()} loading={projects.isValidating} />
        : !available && <Text size="xs" c="dimmed" role="status">{projects.data
          ? text('该客户暂无可跟进的未完结项目。', 'This customer has no open projects you can follow up on.')
          : text('正在查询可跟进项目…', 'Checking available projects…')}</Text>)}
    </Stack>
    {type === 'project' && scope && <FollowUpTargetSelect {...picker} key={scope.customerId} scope={scope}
      initial={projects.data} selected={project} select={selectProject} />}
  </>
}
