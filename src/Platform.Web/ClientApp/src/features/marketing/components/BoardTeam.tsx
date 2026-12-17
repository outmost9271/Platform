import { Group, Stack, Table, Text, Title, UnstyledButton } from '@mantine/core'
import { mdiArrowDown } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useMemo, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { amountOf, execution, groupSummary, percent, type BoardGroup, type BoardOverview, type BoardPerson, type DetailKind } from '../model/board'
import { planKinds, type Period, type PlanKind } from '../model/plans'

const pageSize = 20

export function BoardTeam({ data, group, changeGroup, openMember, openTotal }: {
  data: BoardOverview; group: BoardGroup; changeGroup: (id: string) => void
  openMember: (id: string, trigger: HTMLButtonElement) => void
  openTotal: (period: Period, dimension: DetailKind, trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const { money, targets } = usePlanLabels()
  const [page, setPage] = useState(1)
  const { others, includesSelf, totals } = useMemo(() => groupSummary(data), [data])
  const current = Math.min(page, Math.max(1, Math.ceil(others.length / pageSize)))
  const title = text('组内成员', 'Group members')
  const columns: { kind: PlanKind; label: string; work?: boolean }[] = [
    ...planKinds.map((kind) => ({ kind, label: targets[kind] })),
    { kind: 'week', label: text('任务执行率', 'Task execution'), work: true },
  ]

  function cells(person?: BoardPerson) {
    return columns.map(({ kind, label, work }) => {
      const metrics = person ? person[kind].metrics : totals[kind]
      const metric = metrics && (work ? execution(metrics) : amountOf(metrics.opportunities))
      const rate = metric && percent(metric, 2)
      const values = metric ? <>
        <Text component="span" display="block" size="sm" fw={600}>{rate == null ? '—' : `${rate}%`}</Text>
        <Text component="span" display="block" size="xs" c="dimmed">
          {work ? text(`${metric.count} / ${metric.goal} 项`, `${metric.count} / ${metric.goal} tasks`) : `${money(metric.count)} / ${money(metric.goal)}`}
        </Text>
      </> : <Text size="sm" c="dimmed">{!person ? '—' : person[kind].status === 'pending'
        ? text('待填写', 'Pending') : text('未创建', 'Not created')}</Text>
      return <Table.Td key={label} data-label={label} ta="right">
        {!person && metric ? <UnstyledButton type="button" aria-haspopup="dialog" ta="right" c="var(--mantine-color-anchor)"
          aria-label={text(`查看全组${label}明细`, `View group ${label.toLowerCase()} details`)}
          onClick={(event) => openTotal(data.periods[kind], work ? 'execution' : 'opportunities', event.currentTarget)}>
          {values}
        </UnstyledButton> : values}
      </Table.Td>
    })
  }

  return <Stack gap="sm" miw={0}>
    <WorkspaceToolbar actions={data.groups.length > 1 && <AppSelect appearance="toolbar" w={240}
      aria-label={text('查看用户组', 'Select group')} data={data.groups.map(({ id, name }) => ({ value: id, label: name }))}
      value={group.id} allowDeselect={false} onChange={(id) => { if (id) changeGroup(id) }} />}>
      <Title order={2} fz="var(--app-section-title-size)">{title}</Title>
      {data.groups.length === 1 && <Text size="sm" fw={500}>{group.name}</Text>}
      <Text size="sm" c="dimmed">{text(`共 ${data.members.length} 人`, `${data.members.length} members`)}
        {includesSelf && text('（含本人）', ' (including me)')}</Text>
    </WorkspaceToolbar>
    {!data.members.length ? <Empty appearance="compact" title={text('当前组暂无成员', 'No members in this group')} /> : <>
      <div className={table.wide}>
        <BusinessTable variant="metrics" layout="fixed" horizontalSpacing="sm" aria-label={title}>
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="19%">{text('成员', 'Member')}</Table.Th>
            {columns.map(({ label, kind, work }) => <Table.Th scope="col" ta="right" key={label} w={work ? '13%' : undefined}
              aria-sort={kind === 'month' ? 'descending' : undefined}>
              {label}{kind === 'month' && <Icon path={mdiArrowDown} size={0.65} aria-hidden="true" style={{ verticalAlign: 'middle' }} />}
            </Table.Th>)}
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {others.slice((current - 1) * pageSize, current * pageSize).map((person) => <Table.Tr key={person.userId}>
              <Table.Td className={table.full}>
                <TableTrigger onClick={(event) => openMember(person.userId, event.currentTarget)}>{person.name}</TableTrigger>
              </Table.Td>
              {cells(person)}
            </Table.Tr>)}
            <Table.Tr bg="var(--app-page-field)">
              <Table.Td className={table.full} fw={600}>{text('全组合计', 'Group total')}</Table.Td>
              {cells()}
            </Table.Tr>
          </Table.Tbody>
        </BusinessTable>
      </div>
      <Group justify="space-between" gap="xs">
        <Text size="xs" c="dimmed">{!others.length && text('组内暂无其他成员。', 'No other members in this group. ')}
          {text('按月度达成率降序排列。合计仅统计各周期已填写的计划。', 'Sorted by monthly attainment. Totals include only filled plans for each period.')}</Text>
        {others.length > pageSize && <ListFooter page={current} pageSize={pageSize} total={others.length} onPageChange={setPage}>
          {text(`其他成员 ${others.length} 人`, `${others.length} other members`)}
        </ListFooter>}
      </Group>
    </>}
  </Stack>
}
