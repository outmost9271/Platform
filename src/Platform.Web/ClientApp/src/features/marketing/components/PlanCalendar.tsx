import { NavLink, Text } from '@mantine/core'
import { mdiChevronRight, mdiFlagOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Fragment, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { YearField } from '@Shared/ui/DateField'
import { usePlanLabels } from '../hooks/usePlanLabels'
import type { PlanNode } from '../model/planTree'
import classes from '../PlanCalendar.module.css'

const monthName = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })

export function PlanCalendar({ roots, scope, select, today }: {
  roots: PlanNode[]; scope: PlanNode; select: (key: string) => void; today: string
}) {
  const text = useBilingualText()
  const { treeLabel, periodLabel, current } = usePlanLabels()
  const year = scope.ancestors[0] ?? scope
  const years = new Map(roots.map(({ key, entry }) => [entry.start, key]))
  const [collapsed, setCollapsed] = useState<string>()
  function choose(key: string) {
    setCollapsed(undefined)
    select(key)
  }
  return <nav className={classes.calendar} aria-label={text('计划日历', 'Plan calendar')}>
    <YearField appearance="toolbar" aria-label={text('计划年度', 'Plan year')} allowDeselect={false}
      value={year.entry.start} minDate={roots.at(-1)?.entry.start} maxDate={roots[0].entry.end}
      getYearControlProps={(day) => ({ disabled: !years.has(day), 'aria-pressed': day === year.entry.start,
        'aria-current': day.slice(0, 4) === today.slice(0, 4) ? 'date' : undefined })}
      onChange={(day) => {
        const key = day && years.get(day)
        if (key) choose(key)
      }} />
    <div className={classes.annual}>
      <NavLink component="button" type="button" active={scope.key === year.key} aria-pressed={scope.key === year.key}
        className={classes.period} label={text('年度计划', 'Annual plan')} onClick={() => choose(year.key)}
        leftSection={<Icon path={mdiFlagOutline} size={0.8} aria-hidden="true" />} />
    </div>
    {year.children.map(({ key, entry, children }) => {
      const active = scope.key === key
      const hasMonths = children.length > 0
      // A month always reveals its own quarter, including after returning from a detail page.
      const opened = hasMonths && (active ? collapsed !== key : scope.ancestors.at(-1)?.key === key)
      const present = entry.start <= today && today <= entry.end
      // Swap the month's navigation with the ledger in one render, not after a height transition.
      return <Fragment key={key}>
        <NavLink component="button" type="button" active={active} aria-pressed={active}
          className={classes.period} label={treeLabel(entry)} aria-expanded={hasMonths ? opened : undefined}
          leftSection={<Icon path={mdiChevronRight} size={0.8} aria-hidden="true" className={classes.chevron}
            style={{ visibility: hasMonths ? undefined : 'hidden' }} />}
          rightSection={present && !opened && <Text span size="xs">{current.quarter}</Text>}
          onClick={() => active && hasMonths ? setCollapsed(opened ? key : undefined) : choose(key)} />
        {opened && <div className={classes.months}>
          {children.map(({ key: monthKey, entry: month }) => {
            const selected = monthKey === scope.key
            const thisMonth = month.start <= today && today <= month.end
            return <NavLink key={monthKey} component="button" type="button" active={selected} aria-pressed={selected}
              className={classes.month} aria-label={periodLabel(month)} aria-current={thisMonth ? 'date' : undefined}
              label={text(treeLabel(month), monthName.format(new Date(month.start)))} onClick={() => choose(monthKey)}
              rightSection={thisMonth && <Text span size="xs">{current.month}</Text>} />
          })}
        </div>}
      </Fragment>
    })}
  </nav>
}
