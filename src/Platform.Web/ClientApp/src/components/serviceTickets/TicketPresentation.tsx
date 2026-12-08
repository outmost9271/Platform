import { Badge, Box, Button, Group, Menu, Stack, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ProblemLevel, Ticket } from './serviceTicketsApi'
import styles from './TicketWorkspace.module.css'

export const ticketTime = (date: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(date))
export const customerPath = (id: string) => `/customers?${new URLSearchParams({ customer: id })}`

export function TicketStatus({ completed }: { completed: boolean }) {
  const { t } = useTranslation()
  return <Badge variant="light" color={completed ? 'green' : undefined}><span aria-hidden="true">{completed ? '✓' : '•'} </span>{t(completed ? 'serviceTickets.completed' : 'serviceTickets.active')}</Badge>
}

export function TicketLevel({ value, levels }: { value: string; levels?: ProblemLevel[] }) {
  const option = levels?.find((level) => level.value === value)
  if (!option) return null
  const color = ({ P1: 'red', P2: 'orange', P3: 'blue', P4: 'gray' } as Record<string, string>)[option.priority]
  return <Group gap="xs" wrap="wrap"><Badge variant="light" color={color}>{option.groupLabel}</Badge>
    <Text size="sm" className={styles.wrap}>{option.label.replace(/^[^-]+-/, '')}</Text></Group>
}

export function TicketSummary({ ticket, levels }: { ticket: Ticket; levels?: ProblemLevel[] }) {
  const { t } = useTranslation()
  return <Stack gap="md">
    <dl className={styles.summary}>
      <Box><dt>{t('serviceTickets.customer')}</dt><dd><Link className={styles.link} to={customerPath(ticket.customerId)}>{ticket.customerName}</Link>
        {ticket.customerName !== ticket.customerFullName && <Text size="sm" c="dimmed">{ticket.customerFullName}</Text>}</dd></Box>
      <Box><dt>{t('serviceTickets.contact')}</dt><dd>{ticket.contact ? <>
        {[ticket.contact.name, ticket.contact.salutation].filter(Boolean).join(' · ')}
        {ticket.contact.phones.map((phone, index) => <Text size="sm" key={index}>{phone}</Text>)}
      </> : t('serviceTickets.no_contact')}</dd></Box>
      <Box><dt>{t('serviceTickets.product_line')}</dt><dd>{ticket.faultHandling.productLineName}</dd></Box>
      <Box><dt>{t('serviceTickets.problem_level')}</dt><dd><TicketLevel value={ticket.faultHandling.problemLevel} levels={levels} /></dd></Box>
      <Box><dt>{t('serviceTickets.start_date')}</dt><dd>{ticket.startDate}</dd></Box>
      <Box><dt>{t('serviceTickets.type')}</dt><dd>{t('serviceTickets.fault')}</dd></Box>
      <Box><dt>{t('serviceTickets.created')}</dt><dd>{ticket.creatorName} · {ticketTime(ticket.createdAt)} {t('serviceTickets.beijing')}</dd></Box>
      {ticket.modifiedByName && <Box><dt>{t('serviceTickets.modified')}</dt><dd>{ticket.modifiedByName} · {ticketTime(ticket.modifiedAt)} {t('serviceTickets.beijing')}</dd></Box>}
    </dl>
    {ticket.description && <div><Text size="sm" fw={600}>{t('serviceTickets.description')}</Text><Text className={styles.prose}>{ticket.description}</Text></div>}
  </Stack>
}

async function copyNumber(value: string) {
  if (navigator.clipboard) { await navigator.clipboard.writeText(value); return }
  const focus = document.activeElement
  const field = document.createElement('textarea')
  field.value = value
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none'
  document.body.append(field)
  try {
    field.select()
    if (!document.execCommand('copy')) throw new Error('clipboard unavailable')
  } finally {
    field.remove()
    if (focus instanceof HTMLElement) focus.focus({ preventScroll: true })
  }
}

export function CopyTicketNumber({ value }: { value: string }) {
  const { t } = useTranslation()
  return <Button variant="subtle" size="compact-sm" aria-label={`${t('serviceTickets.copy_number')} ${value}`} onClick={() => {
    void copyNumber(value).then(() => notifications.show({ message: t('serviceTickets.copied') }),
      () => notifications.show({ color: 'red', message: t('serviceTickets.copy_failed') }))
  }}>{value}</Button>
}

export function TicketMore({ label, edit, remove, disabled }: { label: string; edit?: () => void; remove: () => void; disabled: boolean }) {
  const { t } = useTranslation()
  return <Menu withinPortal position="bottom-end">
    <Menu.Target><Button variant="default" size="compact-sm" disabled={disabled} aria-label={label}>{t('serviceTickets.more')}</Button></Menu.Target>
    <Menu.Dropdown>
      {edit && <><Menu.Item onClick={edit}>{t('serviceTickets.edit_follow_up')}</Menu.Item><Menu.Divider /></>}
      <Menu.Item color="red" onClick={remove}>{t(edit ? 'serviceTickets.delete_follow_up' : 'serviceTickets.delete_ticket')}</Menu.Item>
    </Menu.Dropdown>
  </Menu>
}
