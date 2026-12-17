import { Group, Stack, Text } from '@mantine/core'
import { showNotification } from '@mantine/notifications'
import { isAxiosError } from 'axios'
import { type FormEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DraggableModal } from '@Components/DraggableModal'
import { FormActions } from '@Components/ui/FormActions'
import { RowAction } from '@Components/ui/RowAction'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import { formatReportDate, formatReportRange } from '../model/reportDates'
import { deleteReport, reportAccessDenied, type ReportEntry } from '../api/reportsApi'

export function ReportActions({
  report, disabled, editDisabled, onEdit, onDelete,
}: {
  report: ReportEntry
  disabled: boolean
  editDisabled: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const actions = report.mode === 'weekly' ? 'reports.weekly' : 'reports.actions'
  return (
    <Group gap={4} justify="flex-end">
      <RowAction action="edit" label={t(`${actions}.edit`)} disabled={disabled || editDisabled} onClick={onEdit} />
      <RowAction action="delete" label={t(`${actions}.delete`)} disabled={disabled} onClick={onDelete} />
    </Group>
  )
}

// A new first row can split or remount an author group. The dialog belongs to the report, not the group.
export function ReportDeleteDialog({
  report, requestToken, writeIssue, onClose, onDeleted, onDenied,
}: {
  report?: ReportEntry
  requestToken: string
  writeIssue?: string
  onClose: () => void
  onDeleted: (report: ReportEntry) => Promise<unknown>
  onDenied: () => void
}) {
  const { t } = useTranslation()
  const actions = report?.mode === 'weekly' ? 'reports.weekly' : 'reports.actions'
  const [error, setError] = useState<string>()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  if (!report && error) setError(undefined)
  const { display, onExitTransitionEnd } = useExitSnapshot(Boolean(report), {
    title: t(`${actions}.delete`),
    message: report && t(`${actions}.confirm_delete`, {
      date: report.mode === 'weekly' ? formatReportRange(report.date, report.endDate) : formatReportDate(report.date),
    }),
    error: writeIssue ?? (error && t(`${actions}.${error}`)),
    busy,
    disabled: writeIssue !== undefined,
  })
  const close = () => {
    if (!pending.current) onClose()
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!report || writeIssue !== undefined || pending.current) return
    pending.current = true
    setBusy(true)
    setError(undefined)
    try {
      await deleteReport(report, requestToken)
      await onDeleted(report)
      onClose()
      showNotification({ color: 'teal', message: t(`${actions}.deleted`) })
    } catch (failure) {
      if (reportAccessDenied(failure)) return onDenied()
      const missing = isAxiosError(failure) && failure.response?.status === 404
      setError(missing ? 'not_found' : 'delete_failed')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return (
    <DraggableModal
      appearance="compact"
      centered
      opened={Boolean(report)}
      onClose={close}
      onExitTransitionEnd={onExitTransitionEnd}
      title={display.title}
      busy={display.busy}
      withCloseButton={!display.busy}
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          <Text size="sm">{display.message}</Text>
          {display.error && <Text size="sm" role="alert" c="red">{display.error}</Text>}
          <FormActions onCancel={close} cancelLabel={t('common.modal.cancel')} submitLabel={display.title}
            submitColor="red" saving={display.busy} submitDisabled={display.busy || display.disabled} />
        </Stack>
      </form>
    </DraggableModal>
  )
}
