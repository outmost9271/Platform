import { Group, type GroupProps } from '@mantine/core'
import type { ReactNode } from 'react'

/** Filters stay in reading order; actions move together to the trailing edge when the row wraps. */
export function WorkspaceToolbar({ children, actions, ...props }: GroupProps & { actions?: ReactNode }) {
  return (
    <Group data-workspace-toolbar gap="sm" miw={0} mih="var(--app-toolbar-field-size)" {...props}>
      {children}
      {actions && <Group gap="xs" ms="auto" maw="100%" justify="flex-end">{actions}</Group>}
    </Group>
  )
}
