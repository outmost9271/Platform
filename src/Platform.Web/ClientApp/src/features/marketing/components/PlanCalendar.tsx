import { Button, NavLink, Stack, Text } from '@mantine/core'
import { mdiCalendarMonthOutline, mdiCalendarOutline, mdiViewGridOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { usePlanLabels } from '../hooks/usePlanLabels'
import type { PlanNode } from '../model/planTree'
import classes from '../PlanCalendar.module.css'

const shortMonth = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' })

/** The three slots in a quarter are calendar positions, not a count of saved months. */
export function PlanCalendar({ roots, scope, select, today }: {
  roots: PlanNode[]; scope: PlanNode; select: (key: string) => void; today: string
}) {
  const text = useBilingualText()
  const { treeLabel, periodLabel, current } = usePlanLabels()
  const year = scope.ancestors[0] ?? scope
  function periodButton({ key, entry }: PlanNode) {
    const annual = entry.kind === 'year'
    const active = key === scope.key
    const present = entry.start <= today && today <= entry.end
    return <NavLink component="button" type="button" active={active} aria-pressed={active}
      className={classes.period} onClick={() => select(key)}
      label={<Text span fw={600} size="sm">{annual ? text('年度计划', 'Annual plan') : treeLabel(entry)}</Text>}
      leftSection={<Icon path={annual ? mdiCalendarOutline : mdiViewGridOutline} size={0.8} aria-hidden="true" />}
      rightSection={present && <Text span size="xs">{current[entry.kind]}</Text>} />
  }
  return <nav className={classes.calendar} aria-label={text('计划日历', 'Plan calendar')}>
    <AppSelect appearance="toolbar" aria-label={text('计划年度', 'Plan year')} allowDeselect={false}
      leftSection={<Icon path={mdiCalendarMonthOutline} size={0.9} aria-hidden="true" />}
      value={year.key} data={roots.map(({ key, entry }) => ({ value: key, label: periodLabel(entry) }))}
      onChange={(key) => { if (key) select(key) }} />
    {periodButton(year)}
    {year.children.map((quarter) => <Stack key={quarter.key} gap={4}>
      {periodButton(quarter)}
      {quarter.children.length > 0 && <div className={classes.months}>
        {quarter.children.map(({ key, entry }) => {
          const active = key === scope.key
          const present = entry.start <= today && today <= entry.end
          const month = Number(entry.start.slice(5, 7))
          return <Button key={key} type="button" variant={active ? 'filled' : 'default'} px={2} size="sm"
            style={{ gridColumn: (month - 1) % 3 + 1 }} aria-pressed={active} aria-label={periodLabel(entry)}
            aria-current={present ? 'date' : undefined} className={classes.month} onClick={() => select(key)}>
            {text(`${month} 月`, shortMonth.format(new Date(entry.start)))}
          </Button>
        })}
      </div>}
    </Stack>)}
  </nav>
}
