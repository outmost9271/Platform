import type { ComponentPropsWithoutRef } from 'react'
import classes from '@Styles/RecordList.module.css'

/** Content and actions remain caller-owned; list semantics and surfaces are shared. */
export function RecordList({ className, ...props }: ComponentPropsWithoutRef<'ul'>) {
  return <ul {...props} className={[classes.list, className].filter(Boolean).join(' ')} />
}

export function RecordListItem({ className, ...props }: ComponentPropsWithoutRef<'li'>) {
  return <li {...props} className={[classes.row, className].filter(Boolean).join(' ')} />
}
