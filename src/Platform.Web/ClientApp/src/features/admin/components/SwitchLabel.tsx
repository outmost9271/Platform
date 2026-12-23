import { Stack, Text } from '@mantine/core'

// Keep the track beside the first label line, not the centre of a wrapped label or description.
export const firstLineSwitchStyles = {
  track: { alignSelf: 'flex-start' },
  labelWrapper: { minWidth: 0, flexDirection: 'column' },
  label: { lineHeight: 'var(--switch-height)', overflowWrap: 'anywhere' },
} as const

export const SwitchLabel = (title: string, description: string) => (
  <Stack component="span" gap={4}>
    <Text component="span" size="sm" fw={500} lh="inherit">
      {title}
    </Text>
    <Text component="span" size="xs" c="dimmed">
      {description}
    </Text>
  </Stack>
)
