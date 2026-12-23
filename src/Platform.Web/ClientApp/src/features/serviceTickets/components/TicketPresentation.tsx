import { ActionIcon, Badge, Button, Menu, Text, Title } from '@mantine/core'
import { mdiArrowTopRight, mdiCheckCircleOutline, mdiChevronDown, mdiClockOutline, mdiContentCopy, mdiDeleteOutline, mdiDotsHorizontal, mdiLockOutline, mdiPencilOutline, mdiRefresh } from '@mdi/js'
import { notifications } from '@mantine/notifications'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ProblemLevel, Ticket } from '../api/serviceTicketsApi'
import { TicketIcon, TicketPanel } from './TicketVisuals'
import styles from '../TicketWorkspace.module.css'
import detail from '../TicketDetails.module.css'

export const ticketTime = (date: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }).format(new Date(date))
export const customerPath = (id: string) => `/customers?${new URLSearchParams({ customer: id })}`

const headingBadge = { size: 'lg', radius: 'md', variant: 'light' } as const

export function TicketStatus({ completed, heading = false }: { completed: boolean; heading?: boolean }) {
  const { t } = useTranslation()
  return <Badge {...(heading ? headingBadge : { variant: 'light' })} className={completed ? styles.completed : undefined}
    leftSection={<TicketIcon path={completed ? mdiCheckCircleOutline : mdiClockOutline} size={.64} />}>
    {t(completed ? 'serviceTickets.completed' : 'serviceTickets.active')}
  </Badge>
}

export function TicketHeading({ ticket, back, actions }: { ticket: Ticket; back?: ReactNode; actions?: ReactNode }) {
  return <header className={detail.heading}>
    {back}
    <div className={detail.identity}>
      <div className={detail.nameRow}>
        <Title order={2} id="ticket-title">
          <Link className={styles.link} to={customerPath(ticket.customerId)}>
            {ticket.customerName}<TicketIcon path={mdiArrowTopRight} size={.76} />
          </Link>
        </Title>
        <div className={detail.badges}>
          <CopyTicketNumber value={ticket.displayNumber} />
          <TicketStatus completed={Boolean(ticket.completedAt)} heading />
        </div>
      </div>
      {ticket.customerName !== ticket.customerFullName && <Text c="dimmed" size="sm">{ticket.customerFullName}</Text>}
    </div>
    {actions && <div className={detail.actions}>{actions}</div>}
  </header>
}

export function TicketLevel({ value, levels, summary }: { value: string; levels?: ProblemLevel[]; summary?: boolean }) {
  const option = levels?.find((level) => level.value === value)
  if (!option) return null
  return <TicketLevelLabel option={option} summary={summary} />
}

export function TicketPriority({ priority, size = 'md' }: { priority: string; size?: 'md' | 'lg' }) {
  return <Badge className={styles.priority} data-priority={priority} variant="light" size={size}
    color={priority === 'P1' ? 'red' : 'gray'}>{priority}</Badge>
}

export function TicketLevelLabel({ option, singleLine, summary }: { option: ProblemLevel; singleLine?: boolean; summary?: boolean }) {
  return <div className={styles.levelInline}>
    <TicketPriority priority={option.priority} size={summary ? 'lg' : 'md'} />
    <Text className={singleLine ? styles.levelText : styles.wrap} {...(summary ? { inherit: true } : { size: 'sm', lh: 1.45 })}>
      {option.label.replace(/^[^-]+-/, '')}
    </Text>
  </div>
}

export function TicketSummary({ ticket, levels }: { ticket: Ticket; levels?: ProblemLevel[] }) {
  const { t } = useTranslation()
  const { contact, faultHandling, startDate } = ticket
  return <dl className={detail.summary} aria-label={t('serviceTickets.basic')}>
    <div><dt>{t('serviceTickets.type')}</dt><dd>{t('serviceTickets.fault')}</dd></div>
    <div><dt>{t('serviceTickets.product_line')}</dt><dd>{faultHandling.productLineName}</dd></div>
    <div className={detail.problem}><dt>{t('serviceTickets.problem_level')}</dt>
      <dd><TicketLevel value={faultHandling.problemLevel} levels={levels} summary /></dd>
    </div>
    <div><dt>{t('serviceTickets.start_date')}</dt><dd><time dateTime={startDate} className={styles.eventDate}>{startDate}</time></dd></div>
    <div><dt>{t('serviceTickets.contact')}</dt>
      <dd className={detail.contact}>{contact ? <>
        <span>{[contact.name, contact.salutation].filter(Boolean).join(' · ')}</span>
        {contact.phones.length > 0 && <span className={detail.phones}>
          {contact.phones.map((phone, index) => <span key={index}>{phone}</span>)}
        </span>}
      </> : <Text span inherit c="dimmed">{t('serviceTickets.no_contact')}</Text>}</dd>
    </div>
  </dl>
}

export function TicketStamp({ label, name, date }: { label?: string; name: string | null; date: string }) {
  const { t } = useTranslation()
  return <span>
    {label && `${label}: `}{name && <><strong>{name}</strong> · </>}
    <time dateTime={date}>{ticketTime(date)}</time> {t('serviceTickets.beijing')}
  </span>
}

export function TicketCompletion({ ticket, completedByName }: { ticket: Ticket; completedByName: string | null }) {
  const { t } = useTranslation()
  if (!ticket.completedAt) return null
  return <TicketPanel headingId="ticket-completion" icon={mdiLockOutline} title={t('serviceTickets.completion_details')}>
    <Text className={detail.prose}>{ticket.completionDetails}</Text>
    <div className={detail.metadata}>
      <TicketStamp name={completedByName} date={ticket.completedAt} />
      <span>{t('serviceTickets.read_only')}</span>
    </div>
  </TicketPanel>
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
  return <Badge {...headingBadge} component="button" type="button" className={detail.copyNumber} color="gray"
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
    <Menu.Target>{followUp ? (
      <ActionIcon size="md" variant="subtle" color="gray" disabled={disabled} aria-label={label} title={t('serviceTickets.follow_up_actions')}>
        <TicketIcon path={mdiDotsHorizontal} />
      </ActionIcon>
    ) : (
      <Button h="var(--app-toolbar-field-size)" variant="default" className={styles.secondaryAction} rightSection={<TicketIcon path={mdiChevronDown} size={.7} />}
        disabled={disabled}>{label}</Button>
    )}</Menu.Target>
    <Menu.Dropdown>
      {edit && <Menu.Item leftSection={<TicketIcon path={mdiPencilOutline} />} onClick={edit}>{t(followUp ? 'serviceTickets.edit_follow_up' : 'serviceTickets.edit_ticket')}</Menu.Item>}
      {refresh && <Menu.Item leftSection={<TicketIcon path={mdiRefresh} />} onClick={refresh}>{t('serviceTickets.refresh')}</Menu.Item>}
      {(edit || refresh) && <Menu.Divider />}
      <Menu.Item leftSection={<TicketIcon path={mdiDeleteOutline} />} color="red" onClick={remove}>{t(followUp ? 'serviceTickets.delete_follow_up' : 'serviceTickets.delete_ticket')}</Menu.Item>
    </Menu.Dropdown>
  </Menu>
}
