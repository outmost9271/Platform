import { Group, Stack, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiCheckCircleOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import type { ComponentProps, ReactNode } from 'react'
import { DraggableModal } from '@Components/DraggableModal'
import styles from './TicketWorkspace.module.css'
import detail from './TicketDetails.module.css'

export const TicketIcon = ({ path, size = .85 }: { path: string; size?: number }) => <Icon path={path} size={size} aria-hidden="true" />

export function showTicketSuccess(message: string) {
  const id = 'service-ticket-success'
  notifications.hide(id)
  notifications.show({ id, message, color: 'teal', icon: <TicketIcon path={mdiCheckCircleOutline} />, position: 'top-right', autoClose: 3000 })
}

export function TicketPanel({ title, headingId, icon, aside, children }: {
  title: string; headingId: string; icon: string; aside?: ReactNode; children: ReactNode
}) {
  return <Stack component="section" gap="sm" className={detail.panel} aria-labelledby={headingId}>
    <Group justify="space-between" gap="xs">
      <Group gap={8} wrap="nowrap">
        <TicketIcon path={icon} />
        <Title order={2} size="h4" id={headingId} tabIndex={-1}>{title}</Title>
      </Group>
      {aside}
    </Group>
    {children}
  </Stack>
}

export function TicketDialog({ title, icon, tone, appearance = 'compact', ...props }: Omit<ComponentProps<typeof DraggableModal>, 'title'> & {
  title: string; icon: string; tone?: 'warning' | 'danger' | 'success'
}) {
  return <DraggableModal {...props} appearance={appearance} title={
    <span className={styles.dialogIdentity}><span className={styles.dialogMark} data-tone={tone}><TicketIcon path={icon} /></span>{title}</span>
  } />
}
