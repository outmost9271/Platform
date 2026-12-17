import { Title } from '@mantine/core'
import type { PropsWithChildren } from 'react'
import { IconTabs, type WorkspaceNavigation } from './IconTabs'
import { WithNavBar } from './WithNavbar'
import classes from './WorkspacePage.module.css'

/** The module name stays in the same position with or without secondary navigation. */
export function WorkspacePage({ title, navigation, children }: PropsWithChildren<{
  title: string
  navigation?: WorkspaceNavigation
}>) {
  const heading = <Title order={1} className={classes.title}>{title}</Title>
  return (
    <WithNavBar>
      {navigation ? (
        <IconTabs {...navigation} aria-label={title} aside={heading}>{children}</IconTabs>
      ) : (
        <>
          <header className={classes.header}>{heading}</header>
          <div className={classes.panel}>{children}</div>
        </>
      )}
    </WithNavBar>
  )
}
