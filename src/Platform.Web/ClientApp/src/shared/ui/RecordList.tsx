import type { ComponentPropsWithRef, ComponentPropsWithoutRef } from 'react'
import type { BusinessTableVariant } from './BusinessTable'
import classes from '@Shared/styles/RecordList.module.css'

/** Grid/list rendering of business records. Metrics and trees require native table columns. */
export function RecordList({ className, variant = 'plain', ...props }: ComponentPropsWithoutRef<'ul'> & {
  variant?: Extract<BusinessTableVariant, 'plain' | 'clickable'>
}) {
  return <ul {...props} data-business-table={variant} className={[classes.list, className].filter(Boolean).join(' ')} />
}

export function RecordListItem({ className, ...props }: ComponentPropsWithoutRef<'li'>) {
  return <li {...props} className={[classes.row, className].filter(Boolean).join(' ')} />
}

/** Use a real link for navigation, this button for a record dialog. Never nest row actions. */
export function RecordButton({ className, ...props }: ComponentPropsWithRef<'button'>) {
  return <button type="button" aria-haspopup="dialog" {...props} className={[classes.link, className].filter(Boolean).join(' ')} />
}
