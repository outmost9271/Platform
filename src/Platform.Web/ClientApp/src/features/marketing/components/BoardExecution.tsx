import { Group, Progress, Text } from '@mantine/core'
import { execution, percent, type Metrics } from '../model/board'
import classes from '../Board.module.css'

type Props = { metrics: Metrics; label: string } & (
  | { compact: true; descriptionId?: never }
  | { compact?: false; descriptionId: string }
)

export function BoardExecution({ metrics, label, compact, descriptionId }: Props) {
  const tasks = execution(metrics)
  const rate = percent(tasks, 2)
  return <Group wrap="nowrap" gap="xs" justify="flex-end" miw={0}>
    {rate !== null && <Progress className={classes.executionTrack} size={6} value={Math.min(100, rate)} aria-label={label}
      color="var(--mantine-color-anchor)" bg="var(--app-list-pressed)" flex={compact ? 1 : undefined} />}
    <Text span inherit ta="right" id={descriptionId} aria-hidden={compact && rate !== null}
      miw={compact ? '4rem' : undefined} fw={compact ? 400 : 500}>
      {rate === null ? '—' : `${rate}%`}
      {!compact && <Text span c="dimmed"> ({tasks.count} / {tasks.goal})</Text>}
    </Text>
  </Group>
}
