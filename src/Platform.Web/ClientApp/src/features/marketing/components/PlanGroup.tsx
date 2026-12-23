import { Group, Stack, Tabs, Text } from '@mantine/core'
import { mdiAccountGroupOutline, mdiBullseyeArrow, mdiFolderMultipleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { PlanKind, planTotals } from '../model/plans'
import classes from '../Plans.module.css'

export type Dimension = keyof ReturnType<typeof planTotals>
export type PlanSelection = { active: Dimension; onSelect: (dimension: Dimension) => void }
export const dimensions = ['opportunities', 'projects', 'breakthroughs'] as const

export function usePlanGroups() {
  const text = useBilingualText()
  return {
    opportunities: { label: text('商机工作', 'New opportunities'), icon: mdiBullseyeArrow },
    projects: { label: text('项目推进', 'Project progress'), icon: mdiFolderMultipleOutline },
    breakthroughs: { label: text('关键人突破', 'Key contacts'), icon: mdiAccountGroupOutline },
  }
}

/** The plan and draft live above the panels, so switching work does not submit or reset them. */
export function PlanTabs({ kind, active, onSelect, caption, summaries, children }: PlanSelection & {
  kind: PlanKind; caption: string; summaries: Record<Dimension, string>; children: ReactNode
}) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const title = text('工作类别', 'Work category')
  const label = (key: Dimension) => key === 'opportunities' && kind !== 'week' ? text('金额目标', 'Amount targets') : groups[key].label
  return <PlanPanels title={title} active={active} onSelect={onSelect} caption={caption}
    items={dimensions.map((key) => ({ key, label: label(key), icon: groups[key].icon, summary: summaries[key] }))}>
    {children}
  </PlanPanels>
}

export function PlanPanels<K extends string>({ title, active, onSelect, caption, items, children }: {
  title: string; active: K; onSelect: (key: K) => void; caption: string
  items: { key: K; label: string; icon: string; summary: string }[]; children: ReactNode
}) {
  return <Tabs orientation="vertical" variant="pills" keepMounted={false} className={classes.sheet} value={active}
    classNames={{ tabLabel: classes.categoryLabel }}
    onChange={(value) => { if (value) onSelect(value as K) }}>
    <div className={classes.rail}>
      <Group justify="space-between" gap="xs" mih={36} px="sm" mb="xs" c="dimmed" fz="sm">
        <span>{title}</span><span>{caption}</span>
      </Group>
      <Tabs.List aria-label={title} className={classes.categories}>
        {items.map(({ key, label, icon, summary }) => <Tabs.Tab key={key} value={key} type="button" className={classes.category}
          aria-label={label} aria-description={`${caption}：${summary}`}>
          <span className={classes.categoryContent}>
            <Icon path={icon} size={0.85} aria-hidden="true" />
            <span>{label}</span>
            <Text span size="sm" className={classes.categorySummary}>{summary}</Text>
          </span>
        </Tabs.Tab>)}
      </Tabs.List>
    </div>
    {items.map(({ key }) => <Tabs.Panel key={key} value={key} className={classes.panel}>
      <Stack gap="md" miw={0}>{children}</Stack>
    </Tabs.Panel>)}
  </Tabs>
}
