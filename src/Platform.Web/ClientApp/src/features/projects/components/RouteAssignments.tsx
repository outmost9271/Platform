import { Badge, Button, Group, SegmentedControl, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { AppSelect } from '@Shared/ui/AppSelect'
import { ListFooter } from '@Shared/ui/ListFooter'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { SearchInput } from '@Shared/ui/SearchInput'
import { assignRoute, type RouteDraft } from '../model/approvalRoutes'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { projectsPageSize, type Choice } from '../api/projectApi'

export function RouteAssignments({ settings, users, onChange }: {
  settings: RouteDraft
  users: Choice[]
  onChange: (next: RouteDraft) => void
}) {
  const text = useBilingualText()
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [page, setPage] = useState(1)
  const assigned = new Map(settings.assignments.map(({ userId, routeId }) => [userId, routeId]))
  const available = new Set(users.map(({ id }) => id))
  const unavailable = [...assigned.keys()].filter((id) => !available.has(id))
    .map((id) => ({ id, name: text('账号不可用', 'Unavailable account') + ` · ${id.slice(-8)}` }))
  const keyword = query.trim().toLowerCase()
  const filtered = [...unavailable, ...users].filter((user) => (scope === 'all' || assigned.has(user.id)) &&
    user.name.toLowerCase().includes(keyword))
  const current = Math.max(1, Math.min(page, Math.ceil(filtered.length / projectsPageSize)))
  const routes = settings.routes.map((route, index) => ({
    value: route.id, label: route.name.trim() || text(`未命名路线 ${index + 1}`, `Untitled route ${index + 1}`),
  }))
  const defaultName = routes.find(({ value }) => value === settings.defaultRouteId)?.label
  const options = [{ value: 'inherit', label: text('跟随全局默认', 'Use global default') }, ...routes]
  return <Stack gap="md" miw={0}>
    <WorkspaceToolbar>
      <Title order={2} fz="var(--app-section-title-size)">{text('用户指派', 'User assignments')}</Title>
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('用户范围', 'User scope')}
        value={scope} onChange={(value) => { setScope(value); setPage(1) }} data={[
          { value: 'all', label: text('全部用户', 'All users') }, { value: 'assigned', label: text('已指定', 'Assigned') },
        ]} />
      <SearchInput placeholder={text('搜索用户', 'Search users')} value={query}
        onChange={(event) => { setQuery(event.currentTarget.value); setPage(1) }} />
    </WorkspaceToolbar>
    <Text size="sm" c="dimmed">{text(`未指定的用户跟随全局默认「${defaultName}」。指定后，即使全局默认改变，该用户仍使用指定路线。`,
      `Unassigned users follow the global default “${defaultName}”. Explicit assignments remain fixed when the default changes.`)}</Text>
    {filtered.length ? <>
      <RecordList aria-label={text('用户审批路线', 'Approval routes by user')}>
        {filtered.slice((current - 1) * projectsPageSize, current * projectsPageSize).map(({ id, name }) => {
          const routeId = assigned.get(id)
          return <RecordListItem key={id}>
            <Group gap="xs" miw={0}>
              <Text size="sm" fw={500}>{name}</Text>
              {routeId && <Badge variant="light">{text('已指定', 'Assigned')}</Badge>}
            </Group>
            {available.has(id) ? <AppSelect searchable allowDeselect={false} w="min(52%, 24rem)" miw={0}
              aria-label={text(`${name}的审批路线`, `Approval route for ${name}`)} data={options} value={routeId ?? 'inherit'}
              nothingFoundMessage={text('未找到匹配路线', 'No matching routes')}
              onChange={(value) => { if (value) onChange(assignRoute(settings, id, value === 'inherit' ? null : value)) }} />
              : <Button type="button" variant="default" onClick={() => onChange(assignRoute(settings, id, null))}>
                {text('取消指派', 'Remove assignment')}
              </Button>}
          </RecordListItem>
        })}
      </RecordList>
      <ListFooter total={filtered.length} page={current} pageSize={projectsPageSize} onPageChange={setPage}>
        {text(`共 ${filtered.length} 位用户`, `${filtered.length} users`)}
      </ListFooter>
    </> : <Empty appearance="panel" title={keyword ? text('未找到匹配用户', 'No matching users') : text('暂无指定用户', 'No assignments yet')} />}
  </Stack>
}
