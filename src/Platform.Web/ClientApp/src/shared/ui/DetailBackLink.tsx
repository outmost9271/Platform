import { ActionIcon, Tooltip } from '@mantine/core'
import { mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Link, type LinkProps } from 'react-router'
import classes from '@Shared/styles/SelectionControls.module.css'

/** The caller owns the return destination and list state, including deep links. */
export function DetailBackLink({ label, to, state }: Pick<LinkProps, 'to' | 'state'> & { label: string }) {
  return (
    <Tooltip label={label} events={{ hover: true, focus: true, touch: false }}>
      <ActionIcon component={Link} to={to} state={state} aria-label={label} variant="default" className={classes.toolbarIcon}>
        <Icon path={mdiArrowLeft} size={0.95} aria-hidden="true" />
      </ActionIcon>
    </Tooltip>
  )
}
