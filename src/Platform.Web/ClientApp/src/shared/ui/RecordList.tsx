import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import classes from '@Shared/styles/RecordList.module.css'

/** Content and actions remain caller-owned; list semantics and surfaces are shared. */
export function RecordList({ className, ...props }: ComponentPropsWithoutRef<'ul'>) {
  return <ul {...props} className={[classes.list, className].filter(Boolean).join(' ')} />
}

export function RecordListItem({ className, children, actions, ...props }: ComponentPropsWithoutRef<'li'> & {
  /** Keep actions next to the name, even when the record spans several lines. */
  actions?: ReactNode
}) {
  return (
    <li {...props} className={[classes.row, actions != null && classes.withActions, className].filter(Boolean).join(' ')}>
      {children}
      {actions}
    </li>
  )
}
