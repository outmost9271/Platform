import { Anchor, Badge, Button, Group, Stack, Text } from '@mantine/core'
import { mdiChevronDown, mdiChevronUp, mdiClockOutline, mdiFlagOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { usePermission } from '@App/session/useUser'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { formatDateTime } from '@Shared/utils/businessDate'
import type { DailyReportFollowUp } from '../api/dailyReportsApi'
import classes from '../DailyReports.module.css'

interface FollowUpReferencesProps {
  items: DailyReportFollowUp[]
  live: boolean
  isEditingRevision?: boolean
  collapsible?: boolean
}

const DEFAULT_COLLAPSED_COUNT = 3

export function FollowUpReferences({
  items,
  live,
  isEditingRevision = false,
  collapsible = false,
}: FollowUpReferencesProps) {
  const text = useBilingualText()
  const { allows } = usePermission()
  const canAccessProjects = allows('projects.access')
  const [expanded, setExpanded] = useState(false)

  const shouldCollapse = collapsible && !expanded && items.length > DEFAULT_COLLAPSED_COUNT
  const visibleItems = shouldCollapse ? items.slice(0, DEFAULT_COLLAPSED_COUNT) : items

  const followUpTypeLabel = (type: string) => {
    switch (type) {
      case 'project':
        return text('项目跟进', 'Project follow-up')
      case 'opportunitySource':
        return text('商机来源', 'Opportunity source')
      case 'keyContactBreakthrough':
        return text('关键人突破', 'Key contact breakthrough')
      default:
        return type
    }
  }

  return (
    <Stack gap="xs" miw={0}>
      <div className={classes.subHeading}>
        <Group gap="xs" wrap="wrap">
          <span className={classes.subTitle}>{text('跟进记录', 'Follow-ups')}</span>
          <Badge size="sm" variant="light" color="gray">
            {text(`${items.length} 条`, `${items.length}`)}
          </Badge>
          <Text size="xs" c="dimmed">
            {live
              ? isEditingRevision
                ? text('实时引用 · 保存修改时更新快照', 'Live · snapshot updates when saved')
                : text('实时引用 · 提交时生成快照', 'Live · snapshotted on submit')
              : text('提交快照', 'Submitted snapshot')}
          </Text>
        </Group>

        {collapsible && items.length > DEFAULT_COLLAPSED_COUNT && (
          <Button
            type="button"
            variant="subtle"
            size="compact-xs"
            rightSection={<Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.72} aria-hidden />}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded
              ? text('收起', 'Show less')
              : text(`展开全部 ${items.length} 条`, `Show all ${items.length}`)}
          </Button>
        )}
      </div>

      {items.length === 0 ? (
        <div className={classes.followUpEmpty}>
          {live
            ? text('当日暂无客户或项目跟进记录，没有跟进也可以提交日报。', 'No customer or project follow-ups for this date. You can still submit without follow-ups.')
            : text('当日无引用的客户或项目跟进记录。', 'No customer or project follow-ups were referenced for this date.')}
        </div>
      ) : (
        <ul className={classes.followUpList} aria-label={text('引用的跟进记录', 'Referenced follow-ups')}>
          {visibleItems.map((item) => {
            const customerTo = `/customers?customer=${encodeURIComponent(item.customerId)}`
            const projectTo = item.projectId ? `/projects/${encodeURIComponent(item.projectId)}` : null
            return (
              <li key={item.id} className={classes.followUpItem}>
                <div className={classes.followUpMeta}>
                  <Group gap="xs" wrap="wrap" miw={0}>
                    <Badge size="sm" variant="light">
                      {followUpTypeLabel(item.type)}
                    </Badge>
                    {item.type === 'keyContactBreakthrough' && item.breakthroughAchieved !== null && (
                      <Badge
                        size="sm"
                        variant="light"
                        color={item.breakthroughAchieved ? 'teal' : 'orange'}
                      >
                        {item.breakthroughAchieved
                          ? text('已达成', 'Achieved')
                          : text('未达成', 'Not achieved')}
                      </Badge>
                    )}
                    <Anchor component={Link} to={customerTo} size="sm" fw={600}>
                      {item.customerName}
                    </Anchor>
                    {item.projectName && (
                      <>
                        <Text span size="xs" c="dimmed" aria-hidden>
                          /
                        </Text>
                        {canAccessProjects && projectTo ? (
                          <Anchor component={Link} to={projectTo} size="sm" fw={500}>
                            {item.projectName}
                          </Anchor>
                        ) : (
                          <Text span size="sm" fw={500}>
                            {item.projectName}
                          </Text>
                        )}
                      </>
                    )}
                  </Group>

                  <Group gap={4} wrap="nowrap" className={classes.toolbarMeta}>
                    <Icon path={mdiClockOutline} size={0.68} aria-hidden />
                    <time dateTime={new Date(item.createdAt).toISOString()}>{formatDateTime(item.createdAt)}</time>
                  </Group>
                </div>

                {(item.contacts.length > 0 || item.channels.length > 0) && (
                  <div className={classes.followUpPeople}>
                    {item.contacts.length > 0 && (
                      <span>
                        {text('客户联系人：', 'Contacts: ')}
                        {item.contacts.join(text('、', ', '))}
                      </span>
                    )}
                    {item.channels.length > 0 && (
                      <span>
                        {text('渠道：', 'Channels: ')}
                        {item.channels.join(text('；', '; '))}
                      </span>
                    )}
                  </div>
                )}

                <p className={classes.prose}>{item.content}</p>

                {item.nextPlan && (
                  <div className={classes.followUpNext}>
                    <Icon path={mdiFlagOutline} size={0.72} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />
                    <div>
                      <Text span size="xs" fw={600} c="dimmed" me={6}>
                        {text('下一步计划', 'Next plan')}
                      </Text>
                      <Text span size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {item.nextPlan}
                      </Text>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Stack>
  )
}
