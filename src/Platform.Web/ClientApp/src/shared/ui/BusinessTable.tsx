import { Group, Stack, Table, type ModalProps, type TableProps } from '@mantine/core'
import { mdiChevronDown, mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useCallback, useLayoutEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode } from 'react'
import { DraggableModal } from './DraggableModal'
import classes from '@Shared/styles/Table.module.css'

export type BusinessTableVariant = 'plain' | 'clickable' | 'metrics' | 'tree'

/** Keep table headers, cells and column sizing native. The surface owns spacing and interaction. */
export function BusinessTable({ variant = 'plain', className, ...props }: Omit<TableProps, 'variant'> & {
  variant?: BusinessTableVariant
}) {
  return (
    <Table
      horizontalSpacing="md"
      verticalSpacing={variant === 'metrics' ? 'xs' : 'sm'}
      {...props}
      withRowBorders={false}
      striped="odd"
      stripedColor="var(--app-list-stripe)"
      highlightOnHover={false}
      data-business-table={variant}
      className={[classes.records, className].filter(Boolean).join(' ')}
    />
  )
}

/** A single native focus target, stretched over the row without replacing its table semantics. */
export function TableTrigger({ className, ...props }: ComponentPropsWithRef<'button'>) {
  return <button type="button" aria-haspopup="dialog" {...props} className={[classes.trigger, className].filter(Boolean).join(' ')} />
}

interface TreeTableNodeProps {
  depth: number
  /** Omit for a leaf. Only the caller knows which child rows are visible. */
  expanded?: boolean
  toggleLabel: string
  onToggle: () => void
  action?: ReactNode
  children: ReactNode
}

/** First cell content only. The disclosure and add action are siblings of the stretched link. */
export function TreeTableNode({ depth, expanded, toggleLabel, onToggle, action, children }: TreeTableNodeProps) {
  return <div className={classes.treeNode} style={{ paddingInlineStart: depth * 18 }}>
    {expanded === undefined ? <span className={classes.treeToggle} aria-hidden="true" /> : (
      <button type="button" className={classes.treeToggle} aria-expanded={expanded} aria-label={toggleLabel}
        onClick={() => onToggle()}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          const shouldExpand = event.key === 'ArrowRight'
          if (expanded !== shouldExpand) onToggle()
        }}>
        <Icon path={expanded ? mdiChevronDown : mdiChevronRight} size={0.85} aria-hidden="true" />
      </button>
    )}
    <div className={classes.treeLabel}>
      {children}
      {action && <div className={classes.treeAction}>{action}</div>}
    </div>
  </div>
}

/** Resolve the selection against the current page. Never reopen stale data on a later refresh. */
export function useRecordSelection<T extends { id: string }>(items: readonly T[] | undefined) {
  const [id, select] = useState<string>()
  const selected = id === undefined ? undefined : items?.find((item) => item.id === id)
  if (id !== undefined && !selected) select(undefined)
  return { selected, select, close: () => select(undefined) }
}

interface RecordDialogProps {
  title: ReactNode
  onClose: () => void
  size?: ModalProps['size']
  fields?: readonly { label: string; value: ReactNode }[]
  children?: ReactNode
  actions?: ReactNode
  paused?: boolean
  /** Swap the detail for a form that may need its own discard confirmation. */
  replaced?: boolean
  busy?: boolean
}

/** Mount only for the current record. Data, permissions and any nested editor stay with the caller. */
export function RecordDialog({ title, onClose, size = 'lg', fields, children, actions, paused = false, replaced, busy = false }: RecordDialogProps) {
  // Conditional dialogs unmount without an `opened=false` render. Restore the actual row, not its index.
  useLayoutEffect(() => {
    const trigger = document.activeElement
    if (!(trigger instanceof HTMLElement)) return
    return () => {
      // Wait for DOM removal, not a paint: background tabs may never receive an animation frame.
      queueMicrotask(() => {
        if (trigger.isConnected && document.activeElement === document.body) trigger.focus({ preventScroll: true })
      })
    }
  }, [])
  const top = useRef(0)
  const restorePosition = useCallback((body: HTMLDivElement | null) => {
    const dialog = body?.closest<HTMLElement>('[role="dialog"]')
    if (!dialog) return
    dialog.scrollTop = top.current
    return () => { top.current = dialog.scrollTop }
  }, [])
  // Keep the original return target across steps without retaining another portal or focus trap.
  if (replaced) return null
  const locked = paused || busy
  return <DraggableModal opened title={<span className={classes.title}>{title}</span>} size={size} busy={busy}
    withCloseButton={!busy}
    onClose={() => { if (!locked) onClose() }} closeOnEscape={!locked} closeOnClickOutside={!locked}
    trapFocus={!paused} returnFocus={false} attributes={{ content: { inert: paused || undefined } }}>
    <Stack gap="md" ref={restorePosition}>
      {!!fields?.length && <dl className={classes.details}>
        {fields.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
      </dl>}
      {children}
      {actions && <Group justify="flex-end" gap="sm" data-form-actions>{actions}</Group>}
    </Stack>
  </DraggableModal>
}
