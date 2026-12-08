import { Button, Text } from '@mantine/core'
import { mdiEyeOutline } from '@mdi/js'
import type { MouseEventHandler, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { type ProblemLevel, type Ticket, ticketPath } from './serviceTicketsApi'
import { customerPath, TicketLevel, TicketStatus } from './TicketPresentation'
import { TicketIcon } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'

const fields = ['customer', 'product_line', 'problem_level', 'start_date', 'status']
export function TicketListHeader() {
  const { t } = useTranslation()
  return <div aria-hidden="true" className={styles.listHeader}>
    <span>{t('serviceTickets.ticket')}</span>
    {fields.map((key) => <span key={key}>{t(`serviceTickets.${key}`)}</span>)}
    <span>{t('serviceTickets.actions')}</span>
  </div>
}
export function TicketListRow({ item, levels, onOpen }: { item: Ticket; levels?: ProblemLevel[]; onOpen?: MouseEventHandler<HTMLAnchorElement> }) {
  const { t } = useTranslation()
  const linkProps = { to: ticketPath(item.id), onClick: onOpen }
  const cell = (key: string, children: ReactNode) => <div role="group" aria-label={t(`serviceTickets.${key}`)}>
    <Text className={styles.fieldLabel} size="xs" c="dimmed" aria-hidden="true">{t(`serviceTickets.${key}`)}</Text>{children}</div>
  return <li className={styles.ticketRow}>
    <div className={styles.rowIdentity}>
      <Text className={styles.ticketNumber} size="xs" c="dimmed" fw={600}>{item.displayNumber}</Text>
      <Text component={Link} fw={650} size="sm" lineClamp={2} className={styles.link} title={item.title} {...linkProps}>{item.title}</Text>
    </div>
    {cell('customer', <Text component={Link} to={customerPath(item.customerId)} size="sm" lineClamp={2} title={item.customerFullName}
      className={`${styles.link} ${styles.customerLink}`}>{item.customerName}</Text>)}
    {cell('product_line', <Text className={styles.wrap} size="sm">{item.faultHandling.productLineName}</Text>)}
    {cell('problem_level', <TicketLevel value={item.faultHandling.problemLevel} levels={levels} compact />)}
    {cell('start_date', <Text size="sm" className={styles.eventDate}>{item.startDate}</Text>)}
    {cell('status', <TicketStatus completed={Boolean(item.completedAt)} />)}
    <Button className={styles.rowAction} component={Link} leftSection={<TicketIcon path={mdiEyeOutline} size={.72} />} variant="subtle" size="compact-sm"
      {...linkProps} aria-label={`${t('serviceTickets.view')} ${item.displayNumber}`}>{t('serviceTickets.view')}</Button>
  </li>
}
