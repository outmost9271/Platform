import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { mdiDeleteOutline, mdiPencilOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { isAxiosError } from 'axios'
import { type FormEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { formatReportDate, formatReportRange } from './reportDates'
import { deleteReport, type ReportEntry } from './reportsApi'

export function ReportActions({
  report,
  requestToken,
  editDisabled,
  onEdit,
  onDeleted,
}: {
  report: ReportEntry
  requestToken: string
  editDisabled: boolean
  onEdit: () => void
  onDeleted: (report: ReportEntry) => Promise<unknown>
}) {
  const { t } = useTranslation()
  const weekly = report.mode === 'weekly'
  const actions = weekly ? 'reports.weekly' : 'reports.actions'
  const dateLabel = weekly ? formatReportRange(report.date, report.endDate) : formatReportDate(report.date)
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)

  const close = () => {
    if (!pending.current) setOpened(false)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(undefined)
    try {
      await deleteReport(report, requestToken)
      await onDeleted(report)
      setOpened(false)
      showNotification({ color: 'teal', message: t(`${actions}.deleted`) })
    } catch (failure) {
      const missing = isAxiosError(failure) && failure.response?.status === 404
      setError(missing ? 'not_found' : 'delete_failed')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <>
      <Group gap={4} justify="flex-end">
        <Tooltip label={t(`${actions}.edit`)}>
          <ActionIcon aria-label={t(`${actions}.edit`)} disabled={editDisabled} onClick={onEdit}>
            <Icon path={mdiPencilOutline} size={0.85} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t(`${actions}.delete`)}>
          <ActionIcon
            color="red"
            aria-label={t(`${actions}.delete`)}
            onClick={() => {
              setError(undefined)
              setOpened(true)
            }}
          >
            <Icon path={mdiDeleteOutline} size={0.85} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      </Group>
      <DraggableModal
        appearance="compact"
        centered
        opened={opened}
        onClose={close}
        title={t(`${actions}.delete`)}
        busy={busy}
        withCloseButton={!busy}
      >
        <form onSubmit={submit}>
          <Stack gap="md">
            <Text size="sm">{t(`${actions}.confirm_delete`, { date: dateLabel })}</Text>
            {error && (
              <Text size="sm" role="alert" c="red">
                {t(`${actions}.${error}`)}
              </Text>
            )}
            <Group justify="flex-end">
              <Button type="button" variant="default" onClick={close}>
                {t('common.modal.cancel')}
              </Button>
              <Button type="submit" color="red" loading={busy} disabled={busy}>
                {t(`${actions}.delete`)}
              </Button>
            </Group>
          </Stack>
        </form>
      </DraggableModal>
    </>
  )
}
