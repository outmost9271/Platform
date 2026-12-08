import { ActionIcon, Tooltip } from '@mantine/core'
import { mdiRefresh } from '@mdi/js'
import { Icon } from '@mdi/react'
import classes from '@Styles/SelectionControls.module.css'

export function RefreshButton({ label, loading, disabled, onClick }: {
  label: string
  loading?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Tooltip label={label}>
      <ActionIcon
        type="button"
        className={classes.refresh}
        variant="default"
        aria-label={label}
        loading={loading}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon path={mdiRefresh} size={0.85} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  )
}
