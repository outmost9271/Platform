import { Avatar, Badge, Group, Skeleton, Stack, Text } from '@mantine/core'
import { mdiCheckCircleOutline, mdiPencilCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import cx from 'clsx'
import { useMemo, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useLanguage } from '@Shared/i18n/I18n'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { SearchInput } from '@Shared/ui/SearchInput'
import type { DailyReportDay, DailyReportUser } from '../api/dailyReportsApi'
import {
  displayUserName,
  formatShortDate,
  sortDaysDescending,
} from '../model/dailyReportModel'
import classes from '../DailyReports.module.css'

interface ReportSidebarProps {
  users: DailyReportUser[]
  loading?: boolean
  daysLoading?: boolean
  selfId: string
  selectedUserId: string
  selectedDate: string
  today: string
  days: DailyReportDay[]
  onSelectUser: (userId: string) => void
  onSelectDate: (date: string) => void
}

export function ReportSidebar({
  users,
  loading = false,
  daysLoading = false,
  selfId,
  selectedUserId,
  selectedDate,
  today,
  days,
  onSelectUser,
  onSelectDate,
}: ReportSidebarProps) {
  const text = useBilingualText()
  const { language } = useLanguage()
  const [query, setQuery] = useState('')
  const isSelf = selectedUserId === selfId

  const filteredUsers = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return users
    return users.filter((user) =>
      displayUserName(user, '').toLowerCase().includes(keyword),
    )
  }, [users, query])

  const recentDays = useMemo(() => sortDaysDescending(days), [days])
  const submittedCount = useMemo(() => days.filter((item) => item.submitted).length, [days])
  const draftCount = days.length - submittedCount

  const weekdayFormatter = useMemo(
    () => new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' }),
    [language],
  )

  const formatWeekday = (date: string) => {
    const [y, m, d] = date.split('-').map(Number)
    if (!y || !m || !d) return ''
    return weekdayFormatter.format(new Date(Date.UTC(y, m - 1, d)))
  }

  return (
    <aside className={classes.rail} aria-label={text('日报导航', 'Daily report navigation')}>
      <section className={classes.railSection} aria-label={text('填报人列表', 'Report authors')}>
        <div className={classes.railHeader}>
          <span className={classes.railTitle}>{text('填报人', 'People')}</span>
          {!loading && <span className={classes.railMeta}>{users.length}</span>}
        </div>

        {users.length > 5 && (
          <SearchInput
            appearance="compact"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                setQuery('')
              }
            }}
            placeholder={text('搜索姓名', 'Search people')}
            aria-label={text('搜索填报人', 'Search people')}
          />
        )}

        <div className={classes.railScroll}>
          {loading ? (
            <PendingRegion minHeight={120}>
              <Stack gap={6}>
                <Skeleton h={34} radius="sm" />
                <Skeleton h={34} radius="sm" />
                <Skeleton h={34} radius="sm" />
              </Stack>
            </PendingRegion>
          ) : filteredUsers.length === 0 ? (
            <Text size="xs" c="dimmed" px="xs" py="xs">
              {text('没有匹配的填报人', 'No matching people')}
            </Text>
          ) : (
            <ul className={classes.railList}>
              {filteredUsers.map((user) => {
                const name = displayUserName(user, text('已注销成员', 'Former member'))
                const active = user.id === selectedUserId
                const mine = user.id === selfId
                return (
                  <li key={user.id}>
                    <button
                      type="button"
                      className={classes.railButton}
                      data-active={active || undefined}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => {
                        if (!active) onSelectUser(user.id)
                      }}
                    >
                      <Avatar size={26} radius="xl" aria-hidden>
                        {Array.from(name)[0]}
                      </Avatar>
                      <span className={classes.railName} title={name}>
                        {name}
                      </span>
                      {mine && (
                        <Badge size="xs" variant={active ? 'white' : 'light'}>
                          {text('本人', 'Me')}
                        </Badge>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      <section className={classes.railSection} aria-label={text('填报记录', 'Report history')}>
        <div className={classes.railHeader}>
          <span className={classes.railTitle}>
            {isSelf ? text('我的记录', 'My history') : text('已提交记录', 'Submitted')}
          </span>
          {!daysLoading && (
            <span className={classes.railMeta}>
              {isSelf && draftCount > 0
                ? text(`${submittedCount} 篇 · ${draftCount} 草稿`, `${submittedCount} · ${draftCount} draft`)
                : text(`${submittedCount} 篇`, `${submittedCount}`)}
            </span>
          )}
        </div>

        <div className={cx(classes.railScroll, users.length <= 3 && classes.railScrollTall)}>
          {daysLoading ? (
            <PendingRegion minHeight={80}>
              <Stack gap={6}>
                <Skeleton h={34} radius="sm" />
                <Skeleton h={34} radius="sm" />
              </Stack>
            </PendingRegion>
          ) : recentDays.length === 0 ? (
            <Text size="xs" c="dimmed" px="xs" py="xs">
              {isSelf
                ? text('还没有填报或草稿记录', 'No reports or drafts yet')
                : text('暂无已提交记录', 'No submitted reports')}
            </Text>
          ) : (
            <ul className={classes.railList}>
              {recentDays.map((item) => {
                const active = item.date === selectedDate
                const isToday = item.date === today
                return (
                  <li key={item.date}>
                    <button
                      type="button"
                      className={cx(classes.railButton, classes.dayButton)}
                      data-active={active || undefined}
                      aria-current={active ? 'date' : undefined}
                      onClick={() => {
                        if (!active) onSelectDate(item.date)
                      }}
                    >
                      <Group gap={6} wrap="nowrap" miw={0}>
                        <time dateTime={item.date} className={classes.dayDate}>
                          {formatShortDate(item.date, today, language)}
                        </time>
                        <span className={classes.railMeta}>
                          {isToday ? text('今天', 'Today') : formatWeekday(item.date)}
                        </span>
                      </Group>
                      <span
                        className={cx(
                          classes.dayStatus,
                          item.submitted ? classes.dayStatusSubmitted : classes.dayStatusDraft,
                        )}
                      >
                        <Icon
                          path={item.submitted ? mdiCheckCircleOutline : mdiPencilCircleOutline}
                          size={0.72}
                          aria-hidden
                        />
                        {!item.submitted && <span>{text('草稿', 'Draft')}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>
    </aside>
  )
}
