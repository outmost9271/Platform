import { Group, Stack, Title } from '@mantine/core'
import { mdiBullseyeArrow, mdiCheckboxMarkedOutline, mdiFolderMultipleOutline, mdiAccountGroupOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import { useMarketText } from '@Components/projects/market'
import type { planTotals } from './plans'
import classes from './Plans.module.css'

export type Dimension = keyof ReturnType<typeof planTotals>

export function usePlanGroups() {
  const text = useMarketText()
  return {
    opportunities: { label: text('商机工作', 'New opportunities'), icon: mdiBullseyeArrow },
    projects: { label: text('项目推进', 'Project progress'), icon: mdiFolderMultipleOutline },
    channels: { label: text('渠道工作', 'Channel work'), icon: mdiAccountGroupOutline },
    tasks: { label: text('其他工作', 'Other work'), icon: mdiCheckboxMarkedOutline },
  }
}

/** Reading and editing use the same four positions and headings. */
export function PlanGroup({ dimension, aside, children }: { dimension: Dimension; aside?: ReactNode; children: ReactNode }) {
  const { label, icon } = usePlanGroups()[dimension]
  return <Stack component="section" aria-label={label} gap="sm" miw={0}>
    <Group justify="space-between" gap="xs" mih={36}>
      <Group gap="xs" wrap="nowrap">
        <Icon path={icon} size={0.9} className={classes.groupIcon} aria-hidden="true" />
        <Title order={2} size="md">{label}</Title>
      </Group>
      {aside}
    </Group>
    {children}
  </Stack>
}
