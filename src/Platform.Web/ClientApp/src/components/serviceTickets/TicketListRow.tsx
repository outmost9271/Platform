import { Button, Text } from '@mantine/core'
import type { MouseEventHandler, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { RecordListItem } from '@Components/ui/RecordList'
import { type ProblemLevel, type Ticket, ticketPath } from './serviceTicketsApi'
import { customerPath, TicketLevel, TicketStatus } from './TicketPresentation'
import styles from './TicketWorkspace.module.css'

const fields = ['customer', 'product_line', 'problem_level', 'start_date', 'status']
export function TicketListHeader() {
  const { t } = useTranslation()
  return <div aria-hidden="true" className={styles.listHeader}>
    <span>{t('serviceTickets.ticket')}</span>
    {fields.map((key) => <span key={key}>{t(`serviceTickets.${key}`)}</span>)}
    <span>{t('serviceTickets.view')}</span>
  </div>
}
export function TicketListRow({ item, levels, onOpen }: { item: Ticket; levels?: ProblemLevel[]; onOpen?: MouseEventHandler<HTMLAnchorElement> }) {
  const { t } = useTranslation()
  const linkProps = { to: ticketPath(item.id), onClick: onOpen }
  const cell = (key: string, children: ReactNode) => <div role="group" aria-label={t(`serviceTickets.${key}`)}>
    <Text className={styles.fieldLabel} size="xs" c="dimmed" aria-hidden="true">{t(`serviceTickets.${key}`)}</Text>{children}</div>
  return <RecordListItem className={styles.ticketRow}>
    <div><Text component={Link} fw={600} lineClamp={2} className={styles.link} title={item.title} {...linkProps}>{item.title}</Text>
      <Text size="xs" c="dimmed">{item.displayNumber}</Text></div>
    {cell('customer', <Text component={Link} to={customerPath(item.customerId)} size="sm" lineClamp={2} title={item.customerFullName} className={styles.link}>{item.customerName}</Text>)}
    {cell('product_line', <Text className={styles.wrap} size="sm">{item.faultHandling.productLineName}</Text>)}
    {cell('problem_level', <TicketLevel value={item.faultHandling.problemLevel} levels={levels} />)}
    {cell('start_date', <Text size="sm">{item.startDate}</Text>)}
    {cell('status', <TicketStatus completed={Boolean(item.completedAt)} />)}
    <Button component={Link} variant="subtle" size="compact-sm" {...linkProps} aria-label={`${t('serviceTickets.view')} ${item.displayNumber}`}>{t('serviceTickets.view')}</Button>
  </RecordListItem>
}
