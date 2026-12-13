import { Badge, Group, Stack, Table } from '@mantine/core'
import { mdiCompare } from '@mdi/js'
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormActions } from '@Components/ui/FormActions'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import { TicketDialog } from './TicketVisuals'
import type { TicketError } from './serviceTicketsApi'
import styles from './TicketWorkspace.module.css'

export interface ComparisonRow {
  field: string
  mine: ReactNode
  latest: ReactNode
  changed: boolean
}

// A slow read belongs only to the conflict that requested it. Closing or submitting again revokes it.
export function useTicketComparison<T>(error: TicketError | null, reload?: () => Promise<T | undefined>) {
  const [result, setResult] = useState<T | null>()
  const generation = useRef(0)
  const closeComparison = useCallback(() => { generation.current++; setResult(undefined) }, [])
  useLayoutEffect(() => {
    closeComparison()
    return () => { generation.current++ }
  }, [error, closeComparison])
  const compare = reload && (async () => {
    const current = ++generation.current
    setResult(undefined)
    const fresh = await reload().catch(() => undefined)
    if (current === generation.current) setResult(fresh ?? null)
  })
  return { latest: result ?? undefined, compareError: result === null, compare, closeComparison }
}

export function TicketComparisonDialog({ opened, onClose, changeBaseline, children, wide }: {
  opened: boolean; onClose: () => void; changeBaseline: (keep: boolean) => void; children: ReactNode; wide?: boolean
}) {
  const { t } = useTranslation()
  // Only the rendered comparison leaves with the dialog, never the version or its actions.
  const { display, onExitTransitionEnd } = useExitSnapshot(opened, children)
  return <TicketDialog icon={mdiCompare} opened={opened} onClose={onClose} onExitTransitionEnd={onExitTransitionEnd}
    title={t('serviceTickets.compare')} size={wide ? 'xl' : undefined}>
    <Stack>
      {display}
      <FormActions className={styles.comparisonActions} cancelLabel={t('serviceTickets.load_latest')} onCancel={() => opened && changeBaseline(false)}
        submitLabel={t('serviceTickets.keep_latest')} onSubmitClick={() => opened && changeBaseline(true)} />
    </Stack>
  </TicketDialog>
}

export function TicketComparison({ rows, onClose, changeBaseline }: {
  rows?: ComparisonRow[]; onClose: () => void; changeBaseline: (keep: boolean) => void
}) {
  const { t } = useTranslation()
  const mine = t('serviceTickets.your_input')
  const latest = t('serviceTickets.latest_record')
  return <TicketComparisonDialog wide opened={Boolean(rows)} onClose={onClose} changeBaseline={changeBaseline}>
    {rows && (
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
            <Table.Td>{row.mine}</Table.Td>
            <Table.Td>{row.latest}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </Table>
      </div>
    )}
  </TicketComparisonDialog>
}
