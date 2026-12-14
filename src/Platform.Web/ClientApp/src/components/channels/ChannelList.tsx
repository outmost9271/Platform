import { Badge, Button, Group, Text, UnstyledButton } from '@mantine/core'
import { mdiChevronDown, mdiChevronRight } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RowAction } from '@Components/ui/RowAction'
import { cooperationFields, type Channel } from './channels'
import styles from './ChannelList.module.css'

const colors = { Core: 'teal', HighValue: 'blue', Standard: 'gray' }

export function ChannelList({ items, deleting, onFollowUps, onEdit, onDelete }: {
  items: Channel[]
  deleting: Set<string>
  onFollowUps: (id: string, button: HTMLButtonElement) => void
  onEdit: (channel: Channel) => void
  onDelete: (channel: Channel) => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState<string>()
  return (
    <div className={styles.directory}>
      <div className={styles.header} aria-hidden="true">
        <span>{t('channels.fullName')}</span>
        <span>{t('channels.channelType')}</span>
        <span>{t('channels.scale')}</span>
        <span>{t('channels.mainVendors')}</span>
        <span>{t('common.label.actions')}</span>
      </div>
      <RecordList aria-label={t('common.tab.channels')}>
        {items.map((channel) => {
          const { id, fullName, channelType } = channel
          const open = expanded === id
          const busy = deleting.has(id)
          return (
            <RecordListItem className={styles.row} key={id} aria-busy={busy}>
              <UnstyledButton
                className={styles.name}
                aria-expanded={open}
                aria-controls={open ? `channel-${id}` : undefined}
                onClick={() => setExpanded(open ? undefined : id)}
              >
                <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.8} aria-hidden />
                {fullName}
              </UnstyledButton>
              <Badge variant="light" color={colors[channelType]} tt="none">{t(`channels.types.${channelType}`)}</Badge>
              <Text size="sm" role="group" aria-label={t('channels.scale')}>{channel.scale || '—'}</Text>
              <Text size="sm" role="group" aria-label={t('channels.mainVendors')} style={{ whiteSpace: 'pre-wrap' }}>
                {channel.mainVendors || '—'}
              </Text>
              <Group justify="center" wrap="nowrap" gap={4}>
                <Button variant="subtle" size="compact-sm" h="1.75rem" aria-haspopup="dialog"
                  disabled={busy} onClick={(event) => onFollowUps(id, event.currentTarget)}>{t('channels.followUps')}</Button>
                <RowAction action="edit" label={t('channels.edit')} disabled={busy} onClick={() => onEdit(channel)} />
                <ConfirmRowAction
                  action="delete"
                  label={t('channels.delete')}
                  message={t('channels.deleteConfirm', { name: fullName })}
                  loading={busy}
                  disabled={busy}
                  onConfirm={() => onDelete(channel)}
                />
              </Group>
              {open && (
                <dl id={`channel-${id}`} className={styles.details}>
                  {cooperationFields.map((field) => (
                    <div key={field}>
                      <dt>{t(`channels.${field}`)}</dt>
                      <dd>{channel[field] || '—'}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </RecordListItem>
          )
        })}
      </RecordList>
    </div>
  )
}
