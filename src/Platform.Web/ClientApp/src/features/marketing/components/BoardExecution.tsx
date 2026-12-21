import { Group, Progress, RingProgress, Text, UnstyledButton } from '@mantine/core'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { boardRateText, percent, type Counts } from '../model/board'
import classes from '../Board.module.css'

export function useBoardTaskNotes() {
  const text = useBilingualText()
  return {
    projects: text('项目推进：当前阶段达到或超过目标阶段，且本周有项目跟进，才算完成。',
      'Project progress requires both a current stage at or beyond the target and a project follow-up this week.'),
    breakthroughs: text('关键人突破：本周标为「已达成」的关键人突破跟进须覆盖同一客户的全部指定联系人。',
      'Key person breakthrough follow-ups marked “Achieved” this week must cover all selected contacts for the same customer.'),
  }
}

export function BoardExecution({ tasks, label, ring, open }: {
  tasks: Counts; label: string; ring?: boolean; open?: (trigger: HTMLButtonElement) => void
}) {
  const text = useBilingualText()
  const rate = percent(tasks, 2)
  const value = rate === null ? null : Math.min(100, rate)
  const display = boardRateText(rate)
  if (ring) return value === null ? <span>—</span> : <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuetext={display}>
    <RingProgress size={88} thickness={7} roundCaps rootColor="var(--app-list-pressed)" aria-hidden
      sections={[{ value, color: 'var(--mantine-color-anchor)' }]}
      label={<Text ta="center" fw={600} size="sm">{display}</Text>} />
  </div>
  return <Group wrap="nowrap" gap="xs" justify="flex-end" miw={0}>
    {value !== null && <Progress className={classes.executionTrack} size={4} value={value} aria-label={label} aria-valuetext={display}
      color="var(--mantine-color-anchor)" bg="var(--app-list-pressed)" flex={1} />}
    {open ? <UnstyledButton className={classes.teamTasks} aria-haspopup="dialog" aria-label={text('查看全组任务执行率明细', 'View group task details')}
      aria-description={text(`已完成 ${tasks.count} / ${tasks.goal} 项`, `Completed ${tasks.count} of ${tasks.goal} tasks`)}
      onClick={(event) => open(event.currentTarget)}>{display}</UnstyledButton>
      : <Text span inherit ta="right" aria-hidden={value !== null} miw="4rem">{display}</Text>}
  </Group>
}
