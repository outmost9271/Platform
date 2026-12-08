import { Group, Stack, Text } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { isAxiosError } from 'axios'
import { type FormEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'
import { RowAction } from '@Components/ui/RowAction'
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
        <RowAction action="edit" label={t(`${actions}.edit`)} disabled={editDisabled} onClick={onEdit} />
        <RowAction action="delete" label={t(`${actions}.delete`)} onClick={() => {
          setError(undefined)
          setOpened(true)
        }} />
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
            <FormActions onCancel={close} cancelLabel={t('common.modal.cancel')} submitLabel={t(`${actions}.delete`)}
              submitColor="red" saving={busy} submitDisabled={busy} />
          </Stack>
        </form>
      </DraggableModal>
    </>
  )
}
