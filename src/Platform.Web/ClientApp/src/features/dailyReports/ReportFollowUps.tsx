import { Anchor, Badge, Group, Stack, Text, Timeline, Title } from '@mantine/core'
import { mdiMessageTextOutline } from '@mdi/js'
import { Link } from 'react-router'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { Empty } from '@Shared/ui/Empty'
import { formatDateTime } from '@Shared/utils/businessDate'
import type { FollowUp } from './report'
import classes from './DailyReport.module.css'

export function ReportFollowUps({ items, projects }: { items: FollowUp[]; projects: boolean }) {
  const text = useBilingualText()
  const labels = {
    opportunitySource: text('商机来源', 'Opportunity source'),
    keyContactBreakthrough: text('关键人突破', 'Key contact'),
    project: text('项目跟进', 'Project follow-up'),
  }
  const title = text('跟进记录', 'Follow-ups')
  return <Stack component="section" gap="lg" miw={0} aria-label={title}>
    <Group gap="sm">
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      <Text size="sm" c="dimmed">{text(`共 ${items.length} 条`, `${items.length} total`)}</Text>
    </Group>
    {items.length === 0 ? <Empty appearance="panel" mdiPath={mdiMessageTextOutline}
      title={text('当日暂无跟进记录', 'No follow-ups for this day')}
      description={text('按跟进日期自动引用本人录入的客户和项目跟进。', 'Customer and project follow-ups are included by author and follow-up date.')} /> :
      <Timeline bulletSize={12} lineWidth={2} active={items.length - 1}>
        {items.map((item) => {
          const target = item.projectId ? projects && `/projects/${item.projectId}?view=follow-ups`
            : `/customers?customer=${item.customerId}&tab=follow-ups`
          const name = item.projectName || item.customerName
          return <Timeline.Item key={item.id}>
            <Stack gap={6} className={classes.record}>
              <Group gap="xs">
                <Badge variant="light" color={item.projectId ? 'blue' : undefined}>{labels[item.type]}</Badge>
                {target ? <Anchor component={Link} to={target} fw={600} c="inherit" underline="hover">{name}</Anchor> : <Text fw={600}>{name}</Text>}
                {item.breakthroughAchieved != null && <Text size="sm" c="dimmed">{item.breakthroughAchieved ? text('已达成', 'Achieved') : text('未达成', 'Not achieved')}</Text>}
                <Text component="time" dateTime={new Date(item.createdAt).toISOString()} size="xs" c="dimmed" ms="auto">
                  {text('录入于', 'Recorded')} {formatDateTime(item.createdAt)}
                </Text>
              </Group>
              {item.projectName && <Text size="sm" c="dimmed">{item.customerName}</Text>}
              {(item.contacts.length > 0 || item.channels.length > 0) && <Text size="sm" c="dimmed">
                {text('跟进对象：', 'Contacts: ')}{[...item.contacts, ...item.channels].join(text('；', '; '))}
              </Text>}
              <Text className={classes.prose} size="sm">{item.content}</Text>
              {item.nextPlan && <Text className={classes.prose} size="sm"><Text span fw={600}>{text('下一步计划：', 'Next steps: ')}</Text>{item.nextPlan}</Text>}
            </Stack>
          </Timeline.Item>
        })}
      </Timeline>}
  </Stack>
}
