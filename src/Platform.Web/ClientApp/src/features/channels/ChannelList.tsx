import { Badge, Button } from '@mantine/core'
import { useModals } from '@mantine/modals'
import { useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { RecordDialog, useRecordSelection } from '@Shared/ui/BusinessTable'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RowAction } from '@Shared/ui/RowAction'
import { cooperationFields, type Channel } from './channels'
import styles from './ChannelList.module.css'

const colors = { Core: 'teal', HighValue: 'blue', Standard: 'gray' }

export function ChannelList({ items, deleting, replaced, onFollowUps, onEdit, onDelete }: {
  items: Channel[]
  deleting: Set<string>
  replaced: boolean
  onFollowUps: (id: string) => void
  onEdit: (channel: Channel) => void
  onDelete: (channel: Channel) => void
}) {
  const { t } = useTranslation()
  const { selected: current, select, close } = useRecordSelection(items)
  const { modals } = useModals()
  const source = useRef<{ action: 'edit' | 'followUps'; top: number } | null>(null)
  const remember = (button: HTMLButtonElement, action: 'edit' | 'followUps') => {
    source.current = { action, top: button.closest('[role="dialog"]')?.scrollTop ?? 0 }
  }
  // Both actions are recreated on return. RowAction does not forward a ref or data-autofocus.
  const restore = useCallback((followUps: HTMLButtonElement | null) => {
    if (!followUps) return
    const dialog = followUps.closest('[role="dialog"]')
    if (dialog && source.current) dialog.scrollTop = source.current.top
    const edit = source.current?.action === 'edit' && dialog?.querySelector(`button[aria-label="${CSS.escape(t('channels.edit'))}"]`)
    const target = edit || followUps
    target.setAttribute('data-autofocus', 'true')
  }, [t])
  const badge = (type: Channel['channelType']) => <Badge component="span" variant="light" color={colors[type]} tt="none">{t(`channels.types.${type}`)}</Badge>
  return (
    <div className={styles.directory}>
      <div className={`${styles.header} ${styles.line}`} aria-hidden="true">
        <span>{t('channels.fullName')}</span>
        <span>{t('channels.channelType')}</span>
        <span>{t('channels.scale')}</span>
        <span>{t('channels.mainVendors')}</span>
      </div>
      <RecordList variant="clickable" aria-label={t('common.tab.channels')}>
        {items.map(({ id, fullName, channelType, scale, mainVendors }) => (
          <li key={id}>
            <RecordButton className={styles.line} aria-label={fullName} disabled={deleting.has(id)} onClick={() => {
              source.current = null
              select(id)
            }}>
              <span data-record-title>{fullName}</span>
              {badge(channelType)}
              <span role="group" aria-label={t('channels.scale')}>{scale || '—'}</span>
              <span role="group" aria-label={t('channels.mainVendors')}>{mainVendors || '—'}</span>
            </RecordButton>
          </li>
        ))}
      </RecordList>
      {current && <RecordDialog title={current.fullName} onClose={close} replaced={replaced} paused={modals.length > 0}
        busy={deleting.has(current.id)} fields={[
          { label: t('channels.channelType'), value: badge(current.channelType) },
          ...(['scale', 'mainVendors', ...cooperationFields] as const).map((field) => ({
            label: t(`channels.${field}`), value: current[field] || '—',
          })),
        ]} actions={<>
          <RowAction action="edit" label={t('channels.edit')} onClick={(event) => {
            remember(event.currentTarget, 'edit')
            onEdit(current)
          }} />
          <ConfirmRowAction action="delete" label={t('channels.delete')} loading={deleting.has(current.id)}
            message={t('channels.deleteConfirm', { name: current.fullName })} onConfirm={() => onDelete(current)} />
          <Button ref={restore} aria-haspopup="dialog" onClick={(event) => {
            remember(event.currentTarget, 'followUps')
            onFollowUps(current.id)
          }}>
            {t('channels.followUps')}
          </Button>
        </>} />}
    </div>
  )
}
