import { Button, Text } from '@mantine/core'
import { mdiEyeOutline } from '@mdi/js'
import type { MouseEventHandler, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { type ProblemLevel, type Ticket, ticketPath } from './serviceTicketsApi'
import { TicketLevel, TicketStatus } from './TicketPresentation'
import { TicketIcon } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'

const fields = ['customer_column', 'product_line', 'start_date', 'status', 'problem_level']
export function TicketListHeader() {
  const { t } = useTranslation()
  return <div aria-hidden="true" className={styles.listHeader}>
    {fields.map((key) => <span key={key}>{t(`serviceTickets.${key}`)}</span>)}
    <span>{t('serviceTickets.actions')}</span>
  </div>
}
export function TicketListRow({ item, levels, onOpen }: { item: Ticket; levels?: ProblemLevel[]; onOpen?: MouseEventHandler<HTMLAnchorElement> }) {
  const { t } = useTranslation()
  const linkProps = { to: ticketPath(item.id), onClick: onOpen }
  const cell = (key: string, children: ReactNode, className?: string) => <div className={className} role="group" aria-label={t(`serviceTickets.${key}`)}>
    <Text className={styles.fieldLabel} size="xs" c="dimmed" aria-hidden="true">{t(`serviceTickets.${key}`)}</Text>{children}</div>
  return <li className={styles.ticketRow}>
    {cell('customer_column', <>
      <Text component={Link} fw={650} size="sm" lineClamp={2} className={styles.link} title={item.customerFullName} {...linkProps}>{item.customerName}</Text>
      <Text className={styles.ticketNumber} size="xs" c="dimmed" fw={600}>{item.displayNumber}</Text>
    </>, styles.rowIdentity)}
    {cell('product_line', <Text className={styles.wrap} size="sm">{item.faultHandling.productLineName}</Text>, styles.rowProduct)}
    {cell('start_date', <Text size="sm" className={styles.eventDate}>{item.startDate}</Text>)}
    {cell('status', <TicketStatus completed={Boolean(item.completedAt)} />, styles.rowStatus)}
    {cell('problem_level', <div role="region" aria-label={t('serviceTickets.problem_level')} tabIndex={0} className={styles.rowLevelContent}>
      <TicketLevel value={item.faultHandling.problemLevel} levels={levels} compact />
    </div>, styles.rowLevel)}
    <Button className={styles.rowAction} component={Link} leftSection={<TicketIcon path={mdiEyeOutline} size={.72} />} variant="subtle" size="compact-sm"
      {...linkProps} aria-label={`${t('serviceTickets.view')} ${item.displayNumber}`}>{t('serviceTickets.view')}</Button>
  </li>
}
