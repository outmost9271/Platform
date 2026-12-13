import { Badge, Group, Stack, Table, Text } from '@mantine/core'
import { mdiCompare } from '@mdi/js'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { FormActions } from '@Components/ui/FormActions'
import { TicketDialog } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'

export interface ComparisonRow {
  field: string
  mine: ReactNode
  latest: ReactNode
  changed: boolean
}

export function TicketComparisonActions({ changeBaseline }: { changeBaseline: (keep: boolean) => void }) {
  const { t } = useTranslation()
  return <FormActions className={styles.comparisonActions} cancelLabel={t('serviceTickets.load_latest')} onCancel={() => changeBaseline(false)}
    submitLabel={t('serviceTickets.keep_latest')} onSubmitClick={() => changeBaseline(true)} />
}

export function TicketComparison({ rows, onClose, changeBaseline }: {
  rows?: ComparisonRow[]; onClose: () => void; changeBaseline: (keep: boolean) => void
}) {
  const { t } = useTranslation()
  const mine = t('serviceTickets.your_input')
  const latest = t('serviceTickets.latest_record')
  return <TicketDialog icon={mdiCompare} opened={Boolean(rows)} onClose={onClose} title={t('serviceTickets.compare')} size="xl">
    {rows && <Stack>
      <div className={styles.comparison}>
        <Table layout="fixed" verticalSpacing="sm">
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="22%">{t('serviceTickets.field')}</Table.Th>
            <Table.Th scope="col">{mine}</Table.Th>
            <Table.Th scope="col">{latest}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>{rows.map((row) => <Table.Tr key={row.field} data-changed={row.changed || undefined}>
            <Table.Th scope="row">
              <Group gap={6}>{row.field}{row.changed && <Badge variant="light">{t('serviceTickets.different')}</Badge>}</Group>
            </Table.Th>
            <Table.Td><Text className={styles.comparisonLabel} size="xs" aria-hidden="true">{mine}</Text>{row.mine}</Table.Td>
            <Table.Td><Text className={styles.comparisonLabel} size="xs" aria-hidden="true">{latest}</Text>{row.latest}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </Table>
      </div>
      <TicketComparisonActions changeBaseline={changeBaseline} />
    </Stack>}
  </TicketDialog>
}
