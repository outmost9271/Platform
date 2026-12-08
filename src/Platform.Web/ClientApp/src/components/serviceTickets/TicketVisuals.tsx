import { Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCheckCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { DraggableModal } from '@Components/DraggableModal'
import styles from './TicketWorkspace.module.css'

export const TicketIcon = ({ path, size = .85 }: { path: string; size?: number }) => <Icon path={path} size={size} aria-hidden="true" />

export function showTicketSuccess(message: string) {
  const id = 'service-ticket-success'
  notifications.hide(id)
  notifications.show({ id, message, color: 'teal', icon: <TicketIcon path={mdiCheckCircleOutline} />, position: 'top-right', autoClose: 3000 })
}

export function TicketPageHeader({ title, icon, actions }: { title: string; icon: string; actions: ReactNode }) {
  return <header className={styles.pageHeader}>
    <div className={styles.pageIdentity}>
      <span className={styles.pageMark}><TicketIcon path={icon} size={1.2} /></span>
      <Title order={1} size="h2">{title}</Title>
    </div>
    <div className={styles.detailActions}>{actions}</div>
  </header>
}

export function TicketPanel({ title, headingId, icon, aside, description, children, className, focusable = false }: {
  title: string; headingId?: string; icon: string; aside?: ReactNode; description?: ReactNode; children?: ReactNode; className?: string; focusable?: boolean
}) {
  const generatedId = useId()
  const id = headingId ?? generatedId
  return <section className={`${styles.panel}${className ? ` ${className}` : ''}`} aria-labelledby={id}>
    <header className={styles.panelHeader}>
      <div className={styles.sectionIdentity}><span className={styles.sectionMark}><TicketIcon path={icon} /></span>
        <div><Title order={2} size="h4" id={id} tabIndex={focusable ? -1 : undefined}>{title}</Title>
          {description && <Text size="xs" c="dimmed">{description}</Text>}</div>
      </div>
      {aside}
    </header>
    {children && <div className={styles.panelBody}>{children}</div>}
  </section>
}

export function TicketEmpty({ icon, title, description, action, compact }: {
  icon: string; title: string; description?: string; action?: ReactNode; compact?: boolean
}) {
  return <div className={styles.emptyState} data-compact={compact || undefined}>
    <span className={styles.emptyIcon}><TicketIcon path={icon} size={1.15} /></span>
    <div><Text fw={650}>{title}</Text>{description && <Text size="sm" c="dimmed" mt={3}>{description}</Text>}</div>
    {action}
  </div>
}

export function TicketDialog({ title, icon, tone, editorAppearance, ...props }: Omit<ComponentProps<typeof DraggableModal>, 'title'> & {
  title: string; icon: string; tone?: 'warning' | 'danger' | 'success'; editorAppearance?: boolean
}) {
  return <DraggableModal {...props} classNames={{ content: editorAppearance ? styles.editorDialog : undefined, header: styles.dialogHeader, body: styles.dialogBody }} title={
    <span className={styles.dialogIdentity}><span className={styles.dialogMark} data-tone={tone}><TicketIcon path={icon} /></span>{title}</span>
  } />
}
