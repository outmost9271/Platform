import { Alert, Button, Group } from '@mantine/core'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteTicketDraft, getTicketDraft, putTicketDraft } from '../model/ticketDrafts'

export interface DraftControl { keep: () => void; discard: () => void; text: () => string }
export type DraftRegistration = (key: string, control: DraftControl | null) => void

export function useTicketDraft<T>(owner: string, key: string, dirty: boolean, values: T, text: () => string,
  restore: (value: T) => void, register: DraftRegistration) {
  const [saved, setSaved] = useState(() => getTicketDraft<T>(owner, key))
  const latest = useRef({ values, text })
  useLayoutEffect(() => { latest.current = { values, text } }, [values, text])
  useEffect(() => {
    if (!dirty) return
    register(key, {
      keep: () => putTicketDraft(owner, key, latest.current.values),
      discard: () => deleteTicketDraft(key),
      text: () => latest.current.text(),
    })
    return () => register(key, null)
  }, [dirty, key, owner, register])
  const forget = () => { deleteTicketDraft(key); setSaved(undefined) }
  const banner = saved === undefined ? null : <DraftBanner onRestore={() => { restore(saved); forget() }} forget={forget} />
  return { banner, forget }
}

function DraftBanner({ onRestore, forget }: { onRestore: () => void; forget: () => void }) {
  const { t } = useTranslation()
  return <Alert color="blue" title={t('serviceTickets.saved_draft')}>
    <Group>
      <Button variant="light" onClick={onRestore}>{t('serviceTickets.restore_draft')}</Button>
      <Button variant="default" onClick={forget}>{t('serviceTickets.discard')}</Button>
    </Group>
  </Alert>
}
