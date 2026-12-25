import { Avatar, Badge, Skeleton, Stack, Text } from '@mantine/core'
import { useMemo, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { SearchInput } from '@Shared/ui/SearchInput'
import type { DailyReportUser } from '../api/dailyReportsApi'
import { displayUserName } from '../model/dailyReportModel'
import classes from '../DailyReports.module.css'

interface ReportSidebarProps {
  users: DailyReportUser[]
  loading?: boolean
  selfId: string
  selectedUserId: string
  onSelectUser: (userId: string) => void
}

export function ReportSidebar({
  users,
  loading = false,
  selfId,
  selectedUserId,
  onSelectUser,
}: ReportSidebarProps) {
  const text = useBilingualText()
  const [query, setQuery] = useState('')

  const filteredUsers = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return users
    return users.filter((user) =>
      displayUserName(user, '').toLowerCase().includes(keyword),
    )
  }, [users, query])

  return (
    <aside className={classes.rail} aria-label={text('填报人筛选', 'Report author selection')}>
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
    </aside>
  )
}
