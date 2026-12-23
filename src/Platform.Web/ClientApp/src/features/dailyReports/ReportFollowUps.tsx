import { Anchor, Badge, Group, Stack, Text, Timeline, Title } from '@mantine/core'
import { mdiAccountGroupOutline, mdiBullseyeArrow, mdiFolderMultipleOutline, mdiMessageTextOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { Empty } from '@Shared/ui/Empty'
import { formatDateTime } from '@Shared/utils/businessDate'
import type { FollowUp } from './report'
import classes from './DailyReport.module.css'

export function ReportFollowUps({ items, projects, snapshot }: { items: FollowUp[]; projects: boolean; snapshot: boolean }) {
  const text = useBilingualText()
  const types = {
    opportunitySource: { label: text('商机来源', 'Opportunity source'), icon: mdiBullseyeArrow },
    keyContactBreakthrough: { label: text('关键人突破', 'Key contact'), icon: mdiAccountGroupOutline },
    project: { label: text('项目跟进', 'Project follow-up'), icon: mdiFolderMultipleOutline },
  }
  const title = text('跟进记录', 'Follow-ups')
  return <Stack component="section" className={classes.followUps} gap="lg" aria-label={title}>
    <Group gap="xs">
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">{text(`共 ${items.length} 条`, `${items.length} total`)}</Text>
      {items.length > 0 && <Text size="sm" c="dimmed" ms="auto">
        {snapshot ? text('已随日报保存', 'Saved with the report') : text('自动引用', 'Automatically included')}
      </Text>}
    </Group>
    {items.length === 0 ? <Empty appearance="panel" className={classes.empty} mdiPath={mdiMessageTextOutline}
      title={snapshot ? text('日报中没有跟进记录', 'No follow-ups in this report') : text('当日暂无跟进记录', 'No follow-ups for this day')}
      description={!snapshot && text('按跟进日期自动引用本人录入的客户和项目跟进。', 'Customer and project follow-ups are included by author and follow-up date.')} /> :
      <Timeline className={classes.timeline} role="list" bulletSize={28} lineWidth={1} active={-1}>
        {items.map((item) => {
          const target = item.projectId ? projects && `/projects/${item.projectId}?view=follow-ups`
            : `/customers?customer=${item.customerId}&tab=follow-ups`
          const name = item.projectName || item.customerName
          const type = types[item.type]
          return <Timeline.Item key={item.id} role="listitem" bullet={<Icon path={type.icon} size={0.75} aria-hidden />}>
            <Stack gap="xs" className={classes.record}>
              <Group gap="xs" mih={28}>
                <Text size="sm" fw={600}>{type.label}</Text>
                {item.breakthroughAchieved != null && <Badge variant="light" color={item.breakthroughAchieved ? 'teal' : 'gray'}>
                  {item.breakthroughAchieved ? text('已达成', 'Achieved') : text('未达成', 'Not achieved')}
                </Badge>}
                <Text component="time" dateTime={new Date(item.createdAt).toISOString()} size="xs" c="dimmed" ms="auto">
                  {text('录入于', 'Recorded')} {formatDateTime(item.createdAt)}
                </Text>
              </Group>
              <Stack gap={4}>
                <Title order={3} fz="md" fw={650}>
                  {target ? <Anchor component={Link} to={target} inherit c="var(--mantine-color-anchor)" underline="hover">{name}</Anchor> : name}
                </Title>
                {item.projectName && <Text size="sm" c="dimmed">{item.customerName}</Text>}
                {(item.contacts.length > 0 || item.channels.length > 0) && <Text size="sm" c="dimmed">
                  {text('跟进对象：', 'Contacts: ')}{[...item.contacts, ...item.channels].join(text('；', '; '))}
                </Text>}
              </Stack>
              <Text className={classes.prose}>{item.content}</Text>
              {item.nextPlan && <Stack gap={4}>
                <Text size="sm" fw={600}>{text('下一步计划', 'Next steps')}</Text>
                <Text className={classes.prose}>{item.nextPlan}</Text>
              </Stack>}
            </Stack>
          </Timeline.Item>
        })}
      </Timeline>}
  </Stack>
}
