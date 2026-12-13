import { Badge, Box, Button, Menu, Text, Title } from '@mantine/core'
import { mdiCheckCircleOutline, mdiChevronDown, mdiClockOutline, mdiContentCopy, mdiDeleteOutline, mdiPencilOutline, mdiRefresh } from '@mdi/js'
import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ProblemLevel, Ticket } from './serviceTicketsApi'
import { TicketIcon } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'

export const ticketTime = (date: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(date))
export const customerPath = (id: string) => `/customers?${new URLSearchParams({ customer: id })}`

const headingBadge = { size: 'lg', radius: 'md', variant: 'light' } as const

export function TicketStatus({ completed, heading = false }: { completed: boolean; heading?: boolean }) {
  const { t } = useTranslation()
  return <Badge {...(heading ? headingBadge : { variant: 'light' })} color={completed ? 'green' : undefined}
    leftSection={<TicketIcon path={completed ? mdiCheckCircleOutline : mdiClockOutline} size={.64} />}>
    {t(completed ? 'serviceTickets.completed' : 'serviceTickets.active')}
  </Badge>
}

export function TicketHeading({ ticket }: { ticket: Ticket }) {
  return <div className={styles.detailHeading}>
    <Title order={1} size="h2" id="ticket-title">{ticket.customerName}</Title>
    <div className={styles.identityBadges}>
      <CopyTicketNumber value={ticket.displayNumber} />
      <TicketStatus completed={Boolean(ticket.completedAt)} heading />
    </div>
  </div>
}

export function TicketLevel({ value, levels, compact }: { value: string; levels?: ProblemLevel[]; compact?: boolean }) {
  const option = levels?.find((level) => level.value === value)
  if (!option) return null
  return <TicketLevelLabel option={option} singleLine={compact} compact={compact} />
}

export function TicketLevelLabel({ option, singleLine, compact }: { option: ProblemLevel; singleLine?: boolean; compact?: boolean }) {
  const color = ({ P1: 'red', P2: 'orange', P3: 'blue', P4: 'gray' } as Record<string, string>)[option.priority]
  return <div className={styles.levelInline}><Badge className={styles.priority} variant="light" size="md" color={color}>{option.priority}</Badge>
    <Text size={compact ? 'xs' : 'sm'} className={singleLine ? styles.levelText : styles.wrap} lh={1.45}>{option.label.replace(/^[^-]+-/, '')}</Text></div>
}

export function TicketSummary({ ticket, levels }: { ticket: Ticket; levels?: ProblemLevel[] }) {
  const { t } = useTranslation()
  const audit = (name: string | null, date: string) => name ? <>
    <div>{name}</div>
    <time className={styles.eventDate} dateTime={date}>{ticketTime(date)}</time> {t('serviceTickets.beijing')}
  </> : '—'
  return <dl className={styles.summary}>
      <Box className={styles.summaryCustomer}><dt>{t('serviceTickets.customer')}</dt><dd><Link className={`${styles.link} ${styles.customerLink}`} to={customerPath(ticket.customerId)}>{ticket.customerName}</Link>
        {ticket.customerName !== ticket.customerFullName && <Text size="sm" c="dimmed">{ticket.customerFullName}</Text>}</dd></Box>
      <Box><dt>{t('serviceTickets.contact')}</dt><dd>{ticket.contact ? <>
        {[ticket.contact.name, ticket.contact.salutation].filter(Boolean).join(' · ')}
        {ticket.contact.phones.map((phone, index) => <Text size="sm" key={index}>{phone}</Text>)}
      </> : t('serviceTickets.no_contact')}</dd></Box>
      <Box><dt>{t('serviceTickets.product_line')}</dt><dd>{ticket.faultHandling.productLineName}</dd></Box>
      <Box className={styles.summaryLevel}><dt>{t('serviceTickets.problem_level')}</dt><dd><TicketLevel value={ticket.faultHandling.problemLevel} levels={levels} /></dd></Box>
      <Box><dt>{t('serviceTickets.start_date')}</dt><dd>{ticket.startDate}</dd></Box>
      <Box><dt>{t('serviceTickets.type')}</dt><dd>{t('serviceTickets.fault')}</dd></Box>
      <Box className={styles.summaryAudit}><dt>{t('serviceTickets.created')}</dt><dd>{audit(ticket.creatorName, ticket.createdAt)}</dd></Box>
      <Box className={styles.summaryAudit}><dt>{t('serviceTickets.modified')}</dt><dd>{audit(ticket.modifiedByName, ticket.modifiedAt)}</dd></Box>
  </dl>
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

function CopyTicketNumber({ value }: { value: string }) {
  const { t } = useTranslation()
  return <Badge {...headingBadge} component="button" type="button" className={styles.copyNumber}
    rightSection={<TicketIcon path={mdiContentCopy} size={.64} />} aria-label={`${t('serviceTickets.copy_number')} ${value}`} onClick={() => {
    void copyNumber(value).then(() => notifications.show({ message: t('serviceTickets.copied') }),
      () => notifications.show({ color: 'red', message: t('serviceTickets.copy_failed') }))
  }}>{value}</Badge>
}

export function TicketMore({ label, edit, remove, refresh, disabled, scope = 'ticket' }: {
  label: string; edit?: () => void; remove: () => void; refresh?: () => void; disabled: boolean; scope?: 'ticket' | 'follow-up'
}) {
  const { t } = useTranslation()
  const followUp = scope === 'follow-up'
  return <Menu withinPortal position="bottom-end">
    <Menu.Target><Button variant="default" size={followUp ? 'compact-sm' : 'sm'} rightSection={<TicketIcon path={mdiChevronDown} size={.7} />}
      disabled={disabled} aria-label={label}>{t(followUp ? 'serviceTickets.follow_up_actions' : 'serviceTickets.ticket_actions')}</Button></Menu.Target>
    <Menu.Dropdown>
      {edit && <Menu.Item leftSection={<TicketIcon path={mdiPencilOutline} />} onClick={edit}>{t(followUp ? 'serviceTickets.edit_follow_up' : 'serviceTickets.edit_ticket')}</Menu.Item>}
      {refresh && <Menu.Item leftSection={<TicketIcon path={mdiRefresh} />} onClick={refresh}>{t('serviceTickets.refresh')}</Menu.Item>}
      {(edit || refresh) && <Menu.Divider />}
      <Menu.Item leftSection={<TicketIcon path={mdiDeleteOutline} />} color="red" onClick={remove}>{t(followUp ? 'serviceTickets.delete_follow_up' : 'serviceTickets.delete_ticket')}</Menu.Item>
    </Menu.Dropdown>
  </Menu>
}
