import { Stack } from '@mantine/core'
import type { PropsWithChildren } from 'react'
import classes from './AppNavbar.module.css'

/** Common content bounds for workspaces and record details. Full-height notices own their vertical padding. */
export function WithNavBar({ children, fullHeight }: PropsWithChildren<{ fullHeight?: boolean }>) {
  return (
    <Stack data-field-surface="page" className={classes.main}>
      <Stack className={classes.content} gap="var(--workspace-gap)" data-full-height={fullHeight || undefined}>
        {children}
      </Stack>
    </Stack>
  )
}
