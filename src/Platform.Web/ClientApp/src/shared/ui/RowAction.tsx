import { ActionIcon, Tooltip } from '@mantine/core'
import { mdiDeleteOutline, mdiLockReset, mdiPencilOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { MouseEventHandler } from 'react'
import classes from '@Shared/styles/ActionIcons.module.css'

const actions = {
  edit: { icon: mdiPencilOutline, color: 'blue' },
  delete: { icon: mdiDeleteOutline, color: 'red' },
  reset: { icon: mdiLockReset, color: 'orange' },
} as const

export interface RowActionProps {
  action: keyof typeof actions
  label: string
  onClick: MouseEventHandler<HTMLButtonElement>
  appearance?: 'row' | 'compact'
  disabled?: boolean
  loading?: boolean
}

/** A semantic icon trigger; confirmation and mutations are separate concerns. */
export function RowAction({ action, label, onClick, appearance = 'row', disabled, loading }: RowActionProps) {
  const { icon, color } = actions[action]
  const compact = appearance === 'compact'
  return (
    <Tooltip label={label}>
      <ActionIcon
        type="button"
        aria-label={label}
        color={color}
        size={compact ? 'sm' : 'md'}
        variant={compact ? 'subtle' : 'transparent'}
        className={action === 'delete' ? classes.danger : undefined}
        disabled={disabled}
        loading={loading}
        onClick={onClick}
      >
        <Icon path={icon} size={compact ? 0.7 : 0.85} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  )
}
