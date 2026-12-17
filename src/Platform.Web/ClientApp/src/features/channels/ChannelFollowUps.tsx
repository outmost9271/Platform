import { Alert, Button, Group, ScrollArea, Stack, Text, Textarea } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { formatDateTime, getBusinessToday } from '@Shared/utils/businessDate'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RecordEditor } from '@Shared/ui/RecordEditor'
import { RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { readPhase } from '@Shared/utils/readPhase'
import { channelFollowUpsUrl, isChannelId, responseStatus, withFollowUp, type ChannelFollowUp, type ChannelHistory } from './channels'

export function ChannelFollowUps({ channelId, onClose, onDenied, onMissing }: {
  channelId: string
  onClose: () => void
  onDenied: () => void
  onMissing: (id: string) => void
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const historyTop = useRef(0)
  const restoreHistory = useCallback((viewport: HTMLDivElement | null) => {
    if (viewport) viewport.scrollTop = historyTop.current
  }, [])
  const validId = isChannelId(channelId)
  const [missing, setMissing] = useState(!validId)
  const url = channelFollowUpsUrl(channelId)
  const handleUnavailable = (error: unknown) => {
    const status = responseStatus(error)
    if (status === 401 || status === 403) onDenied()
    else if (status === 404) {
      setMissing(true)
      onMissing(channelId)
    } else return false
    return true
  }
  const { data, error, mutate, isValidating } = useSWR(missing ? null : url, async (key) => {
    const history = await loadModule<ChannelHistory>(key)
    if (history.channelId !== channelId) throw new Error('Unexpected channel in follow-up response')
    return history
  }, { keepPreviousData: false, shouldRetryOnError: false, dedupingInterval: 0, onError: handleUnavailable })
  const phase = readPhase({ enabled: !missing, hasData: !!data, empty: data?.items.length === 0, error, validating: isValidating })
  const refresh = () => { void mutate() }
  const saved = (entry: ChannelFollowUp) => {
    void mutate((current) => current && withFollowUp(current, entry))
    setEditing(false)
    notifications.show({ color: 'teal', message: t('channels.followUpSaved') })
  }

  if (editing) return <AddChannelFollowUp url={url} token={data?.requestToken} missing={missing}
    onClose={() => setEditing(false)} onSaved={saved} onUnavailable={handleUnavailable} />

  return (
    <DraggableModal opened title={t('channels.followUps')} size="xl" onClose={onClose} returnFocus={false}>
      <Stack>
        {missing && <Alert color="orange">{t(validId ? 'channels.missing' : 'channels.invalidLink')}</Alert>}
        {phase === 'pending' && <PendingRegion minHeight={160}>
          <Text c="dimmed" role="status">{t('channels.followUpsLoading')}</Text>
        </PendingRegion>}
        {(phase === 'failed' || phase === 'stale') && (
          <RetryNotice appearance={data ? 'quiet' : 'default'} retryLabel={t('common.button.retry')}
            loading={isValidating} onRetry={refresh}>
            {t(data ? 'channels.refreshError' : 'channels.followUpsLoadError')}
          </RetryNotice>
        )}
        {data && !missing && <>
          <Group wrap="nowrap" gap="xs">
            <Text fw={600} flex={1} miw={0} style={{ overflowWrap: 'anywhere' }}>{data.fullName}</Text>
            <RefreshButton label={t('common.button.refresh')} loading={isValidating} onClick={refresh} />
            <Button h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.8} aria-hidden />}
              data-autofocus aria-haspopup="dialog" disabled={!data.requestToken || !!error} onClick={() => setEditing(true)}>
              {t('channels.addFollowUp')}
            </Button>
          </Group>
          {data.items.length ? (
            <ScrollArea.Autosize mah="min(56dvh, 32rem)" offsetScrollbars="present" scrollbars="y"
              viewportRef={restoreHistory} onScrollPositionChange={({ y }) => { historyTop.current = y }}>
              <RecordList aria-label={t('channels.followUps')}>
                {data.items.map((entry) => <RecordListItem key={entry.id}>
                  <Stack gap="xs" w="100%" miw={0} style={{ overflowWrap: 'anywhere' }}>
                    <Group gap="sm">
                      <Text component="time" dateTime={entry.date} fw={600}>{entry.date}</Text>
                      <Text size="sm" c="dimmed">{entry.userName} · {t('channels.recordedAt', { time: formatDateTime(entry.createdAt) })}</Text>
                    </Group>
                    <Text style={{ whiteSpace: 'pre-wrap' }}>{entry.content}</Text>
                  </Stack>
                </RecordListItem>)}
              </RecordList>
            </ScrollArea.Autosize>
          ) : <Empty appearance="panel" title={t('channels.noFollowUps')} />}
        </>}
      </Stack>
    </DraggableModal>
  )
}

function AddChannelFollowUp({ url, token, missing, onClose, onSaved, onUnavailable }: {
  url: string
  token?: string
  missing: boolean
  onClose: () => void
  onSaved: (entry: ChannelFollowUp) => void
  onUnavailable: (error: unknown) => boolean
}) {
  const { t, i18n } = useTranslation()
  const [failed, setFailed] = useState(false)
  const writing = useRef(false)
  const [today] = useState(getBusinessToday)
  const form = useForm<{ date: string | null; content: string }>({
    name: 'channel-follow-up',
    initialValues: { date: today, content: '' },
    validate: {
      date: (date) => date ? null : t('channels.requiredFollowUpDate'),
      content: (content) => content.trim() ? null : t('channels.requiredFollowUpContent'),
    },
  })
  const submit = async ({ date, content }: typeof form.values) => {
    if (!token || missing) return
    writing.current = true
    setFailed(false)
    try {
      const { data } = await axios.post<ChannelFollowUp>(url, { date, content: content.trim() }, moduleMutationOptions(token))
      onSaved(data)
    } catch (error) {
      if (!onUnavailable(error)) setFailed(true)
    } finally {
      writing.current = false
    }
  }
  return (
    <RecordEditor opened title={t('channels.addFollowUp')} recordParam="channelId" onClose={onClose}
      saving={form.submitting} isDirty={form.isDirty} error={missing ? t('channels.missing') : failed ? t('channels.saveError') : ''}
      onSubmit={(event) => {
        if (writing.current) return event.preventDefault()
        form.onSubmit(submit, (errors) => form.getInputNode(Object.keys(errors)[0])?.focus())(event)
      }}>
      <WorkDatePickerInput inDialog required clearable label={t('channels.followUpDate')}
        valueFormatter={i18n.language.startsWith('zh') ? undefined : ({ date }) => String(date ?? '')}
        {...form.getInputProps('date')} />
      <Textarea required data-autofocus autosize minRows={4} maxRows={10} maxLength={4000}
        label={t('channels.followUpContent')} {...form.getInputProps('content')} />
    </RecordEditor>
  )
}
