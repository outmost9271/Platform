import { RingProgress, Stack, Text } from '@mantine/core'
import { mdiArrowTopRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ReactNode } from 'react'
import classes from './MetricDisplay.module.css'

export function MetricSymbol({ icon }: { icon: string }) {
  return <span className={classes.symbol} aria-hidden="true"><Icon path={icon} size={0.8} /></span>
}

/** Only the caller can decide whether a figure has a detail destination. */
export function MetricLabel({ icon, children, interactive }: { icon: string; children: ReactNode; interactive?: boolean }) {
  return <span className={classes.label}>
    <MetricSymbol icon={icon} />
    {children}
    {interactive && <Icon path={mdiArrowTopRight} size={0.8} aria-hidden />}
  </span>
}

/** Non-interactive distribution. Keep the precise values and any drill-down in the adjacent legend. */
export function DistributionRing({ label, value, sections }: {
  label: string
  value: string
  sections: { value: number; color: string }[]
}) {
  return <RingProgress size={138} thickness={11} rootColor="var(--app-hairline)"
    sections={sections.filter((section) => section.value > 0)}
    label={<Stack align="center" gap={0} className={classes.center}>
      <Text fw={650} fz="xl" lh={1.25}>{value}</Text>
      <Text size="xs" c="dimmed">{label}</Text>
    </Stack>} />
}
