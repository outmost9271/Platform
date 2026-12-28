import { Badge, Button } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RecordDialog, useRecordSelection } from '@Shared/ui/BusinessTable'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RowAction } from '@Shared/ui/RowAction'
import { cooperationFields, type Directory, type Partner } from './partners'
import styles from './PartnerList.module.css'

const colors = { Core: 'teal', HighValue: 'blue', Standard: 'gray', Unspecified: 'gray', NoValue: 'orange', Other: 'violet' }
const columns = {
  channels: ['scale', 'mainVendors'],
  suppliers: ['supplyScope', 'address'],
} as const

export function PartnerList({ kind, items, deleting, replaced, onContacts, onEdit, onDelete }: {
  kind: Directory
  items: Partner[]
  deleting: Set<string>
  replaced: boolean
  onContacts: (item: Partner) => void
  onEdit: (item: Partner) => void
  onDelete: (item: Partner) => void
}) {
  const { t } = useTranslation()
  const { selected: current, select, close } = useRecordSelection(items)
  const { modals } = useModals()
  const [returnTo, setReturnTo] = useState<'edit' | 'contacts'>('contacts')
  const line = `${styles.line} ${styles[kind]}`
  const fields = (item: Partner, detail = false) => {
    if ('channelType' in item) {
      const type = item.channelType
      return [
        { label: t('channels.channelType'), badge: true, value: (
          <Badge key="channelType" component="span" variant="light" color={colors[type]} tt="none">{t(`channels.types.${type}`)}</Badge>
        ) },
        ...[...columns.channels, ...(detail ? cooperationFields : [])].map((field) => ({
          label: t(`channels.${field}`), value: item[field] || '—',
        })),
      ]
    }
    return (detail ? [...columns.suppliers, 'phone', 'email', 'website', 'notes'] as const : columns.suppliers)
      .map((field) => ({ label: t(`suppliers.${field}`), value: item[field] || '—' }))
  }
  return (
    <div className={styles.directory}>
      <div className={`${styles.header} ${line}`} aria-hidden="true">
        <span>{t(`${kind}.fullName`)}</span>
        {kind === 'channels' && <span>{t('channels.channelType')}</span>}
        {columns[kind].map((field) => <span key={field}>{t(`${kind}.${field}`)}</span>)}
      </div>
      <RecordList variant="clickable" aria-label={t(`common.tab.${kind}`)}>
        {items.map((item) => (
          <li key={item.id}>
            <RecordButton className={line} aria-label={item.fullName} disabled={deleting.has(item.id)} onClick={() => {
              setReturnTo('contacts')
              select(item.id)
            }}>
              <span data-record-title>{item.fullName}</span>
              {fields(item).map((field) => 'badge' in field ? field.value : (
                <span key={field.label} role="group" aria-label={field.label}>{field.value}</span>
              ))}
            </RecordButton>
          </li>
        ))}
      </RecordList>
      {current && <RecordDialog title={current.fullName} onClose={close} replaced={replaced} paused={modals.length > 0}
        busy={deleting.has(current.id)} fields={fields(current, true)} actions={<>
          <RowAction action="edit" label={t(`${kind}.edit`)} returnTarget={returnTo === 'edit'} onClick={() => {
            setReturnTo('edit')
            onEdit(current)
          }} />
          <ConfirmRowAction action="delete" label={t(`${kind}.delete`)} loading={deleting.has(current.id)}
            message={t(`${kind}.deleteConfirm`, { name: current.fullName })} onConfirm={() => onDelete(current)} />
          <Button variant="default" data-autofocus={returnTo === 'contacts' || undefined} aria-haspopup="dialog" onClick={() => {
            setReturnTo('contacts')
            onContacts(current)
          }}>
            {t('customerModules.contacts')}
          </Button>
        </>} />}
    </div>
  )
}
