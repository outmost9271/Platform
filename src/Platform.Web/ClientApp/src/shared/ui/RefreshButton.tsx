import { ActionIcon, Tooltip } from '@mantine/core'
import { mdiRefresh } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import classes from '@Shared/styles/SelectionControls.module.css'
import { useDelayedFlag } from './PendingRegion'

export function RefreshButton({ label, loading, disabled, onClick }: {
  label: string
  loading?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  const [requested, setRequested] = useState(false)
  const slow = useDelayedFlag(Boolean(loading))
  if (!loading && requested) setRequested(false)
  return (
    <Tooltip label={label}>
      <ActionIcon
        type="button"
        className={classes.toolbarIcon}
        variant="default"
        aria-label={label}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        loading={loading && (requested || slow)}
        disabled={disabled}
        onClick={() => {
          if (loading) return
          setRequested(true)
          onClick()
        }}
      >
        <Icon path={mdiRefresh} size={0.85} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  )
}
