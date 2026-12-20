import { Group, Progress, Text } from '@mantine/core'
import { percent, type Counts } from '../model/board'
import classes from '../Board.module.css'

export function BoardExecution({ tasks, label, compact }: { tasks: Counts; label: string; compact?: boolean }) {
  const rate = percent(tasks, 2)
  return <Group wrap="nowrap" gap="xs" justify="flex-end" miw={0}>
    {rate !== null && <Progress className={classes.executionTrack} size={6} value={Math.min(100, rate)} aria-label={label}
      color="var(--mantine-color-anchor)" bg="var(--app-list-pressed)" flex={compact ? 1 : undefined} />}
    <Text span inherit ta="right" aria-hidden={compact && rate !== null}
      miw={compact ? '4rem' : undefined} fw={compact ? 400 : 500}>
      {rate === null ? '—' : `${rate}%`}
    </Text>
  </Group>
}
