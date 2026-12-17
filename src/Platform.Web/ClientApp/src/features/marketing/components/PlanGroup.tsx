import { Group, Stack, Tabs, Text, Title } from '@mantine/core'
import { mdiAccountGroupOutline, mdiBullseyeArrow, mdiCheckboxMarkedOutline, mdiFolderMultipleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { planTotals } from '../model/plans'
import classes from '../Plans.module.css'

export type Dimension = keyof ReturnType<typeof planTotals>
export type PlanSelection = { active: Dimension; onSelect: (dimension: Dimension) => void }
export const dimensions = ['opportunities', 'projects', 'channels', 'tasks'] as const

export function usePlanGroups() {
  const text = useBilingualText()
  return {
    opportunities: { label: text('商机工作', 'New opportunities'), icon: mdiBullseyeArrow },
    projects: { label: text('项目推进', 'Project progress'), icon: mdiFolderMultipleOutline },
    channels: { label: text('渠道工作', 'Channel work'), icon: mdiAccountGroupOutline },
    tasks: { label: text('其他工作', 'Other work'), icon: mdiCheckboxMarkedOutline },
  }
}

/** The plan and draft live above the panels, so switching work does not submit or reset them. */
export function PlanTabs({ active, onSelect, caption, summaries, children }: PlanSelection & {
  caption: string; summaries: Record<Dimension, string>; children: ReactNode
}) {
  const text = useBilingualText()
  const groups = usePlanGroups()
  const title = text('工作类别', 'Work category')
  return <Tabs orientation="vertical" unstyled keepMounted={false} className={classes.sheet} value={active}
    onChange={(value) => { if (value) onSelect(value as Dimension) }}>
    <div className={classes.rail}>
      <Group justify="space-between" gap="xs" mih={36} px="sm" mb="xs" c="dimmed" fz="sm">
        <span>{title}</span><span>{caption}</span>
      </Group>
      <Tabs.List aria-label={title} className={classes.categories}>
        {dimensions.map((key) => <Tabs.Tab key={key} value={key} type="button" className={classes.category}
          aria-label={groups[key].label} aria-description={`${caption}：${summaries[key]}`}>
          <span className={classes.categoryContent}>
            <Icon path={groups[key].icon} size={0.85} aria-hidden="true" />
            <span>{groups[key].label}</span>
            <Text span size="sm" className={classes.categorySummary}>{summaries[key]}</Text>
          </span>
        </Tabs.Tab>)}
      </Tabs.List>
    </div>
    {dimensions.map((key) => <Tabs.Panel key={key} value={key} className={classes.panel}>
      {children}
    </Tabs.Panel>)}
  </Tabs>
}

export function PlanGroup({ dimension, aside, children }: { dimension: Dimension; aside?: ReactNode; children: ReactNode }) {
  const { label } = usePlanGroups()[dimension]
  return <Stack gap="md" miw={0}>
    <Group justify="space-between" gap="xs" mih={36}>
      <Title order={3} size="lg">{label}</Title>
      {aside}
    </Group>
    {children}
  </Stack>
}
