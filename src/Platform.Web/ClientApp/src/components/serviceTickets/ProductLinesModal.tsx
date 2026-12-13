import { Alert, Button, Group, ScrollArea, Skeleton, Spoiler, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiPackageVariantClosed, mdiPlus } from '@mdi/js'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { RowAction } from '@Components/ui/RowAction'
import geometry from '@Styles/FieldGeometry.module.css'
import classes from '@Styles/RecordList.module.css'
import { loadModule, moduleMutationOptions } from '@Utils/ModuleApi'
import { productLinesUrl } from './serviceTicketsApi'
import { TicketIcon } from './TicketVisuals'
import { useTicketFormFocus } from './useTicketFormFocus'

const pageSize = 30
const blank = { name: '', description: '' }
interface ProductLine { id: string; name: string; description: string }
interface CatalogPage { items: ProductLine[]; total: number; page: number; requestToken: string }
const finalPage = (total: number) => Math.max(1, Math.ceil(total / pageSize))

export function ProductLinesModal({ opened, onClose, onChanged }: {
  opened: boolean
  onClose: () => void
  onChanged: (deletedId?: string) => void
}) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const { data, error, isValidating, mutate } = useSWR(opened ? `${productLinesUrl}?page=${page}` : null,
    loadModule<CatalogPage>, {
      shouldRetryOnError: false,
      onSuccess: (result) => setPage((current) => current === result.page ? Math.min(current, finalPage(result.total)) : current),
    })
  const [editor, setEditor] = useState<{ id?: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const writes = useRef(false)
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const addButton = useRef<HTMLButtonElement>(null)
  const editorTriggerId = useRef('')
  const { formRef, focusInvalid } = useTicketFormFocus()
  const form = useForm({ initialValues: blank, validate: {
    name: (value) => value.trim() ? null : t('serviceTickets.required'),
  } })
  const refresh = () => { void mutate().catch(() => {}) }


  const edit = (item?: ProductLine) => {
    editorTriggerId.current = item ? `product-line-${item.id}` : ''
    form.setValues(item ? { name: item.name, description: item.description } : blank)
    form.clearErrors()
    setSaveError('')
    setEditor({ id: item?.id })
  }
  const back = () => {
    setEditor(null)
    requestAnimationFrame(() => {
      const target = document.getElementById(editorTriggerId.current)?.querySelector('button') ?? addButton.current
      target?.focus()
    })
  }
  const close = () => {
    if (writes.current) return
    if (editor) back()
    else onClose()
  }
  const submit = async (values: typeof blank) => {
    if (!data || !editor || writes.current) return
    writes.current = true
    setSaving(true)
    setSaveError('')
    const input = { name: values.name.trim(), description: values.description.trim() }
    const options = moduleMutationOptions(data.requestToken)
    try {
      if (editor.id) await axios.put(`${productLinesUrl}/${editor.id}`, input, options)
      else await axios.post(productLinesUrl, input, options)
      onChanged()
      notifications.show({ message: t('serviceTickets.catalog_saved'), color: 'teal' })
      back()
      if (!editor.id && page !== 1) setPage(1)
      else refresh()
    } catch (exception) {
      const status = axios.isAxiosError(exception) ? exception.response?.status : undefined
      if (status === 409) {
        form.setFieldError('name', t('serviceTickets.catalog_duplicate'))
        focusInvalid()
      } else setSaveError(t(status === 404 ? 'serviceTickets.catalog_missing' : 'serviceTickets.catalog_save_error'))
      if (status === 404) refresh()
    } finally {
      writes.current = false
      setSaving(false)
    }
  }
  const remove = async (item: ProductLine) => {
    if (!data || pending.current.has(item.id)) return
    pending.current.add(item.id)
    setDeleting(new Set(pending.current))
    try {
      await axios.delete(`${productLinesUrl}/${item.id}`, moduleMutationOptions(data.requestToken))
      onChanged(item.id)
      notifications.show({ message: t('serviceTickets.catalog_deleted'), color: 'teal' })
      await mutate().catch(() => {})
    } catch (exception) {
      const status = axios.isAxiosError(exception) ? exception.response?.status : undefined
      notifications.show({ message: t(status === 409 ? 'serviceTickets.catalog_referenced'
        : status === 404 ? 'serviceTickets.catalog_missing' : 'serviceTickets.catalog_delete_error'), color: 'red' })
      if (status === 404) {
        onChanged(item.id)
        refresh()
      }
    } finally {
      pending.current.delete(item.id)
      setDeleting(new Set(pending.current))
    }
  }

  return <DraggableModal opened={opened} onClose={close} size="lg" centered
    title={t(editor ? (editor.id ? 'serviceTickets.catalog_edit' : 'serviceTickets.catalog_add') : 'serviceTickets.product_line_management')}
    closeOnClickOutside={!editor} closeOnEscape={!saving} withCloseButton={!editor}
    closeButtonProps={{ 'aria-label': t('serviceTickets.catalog_close') }}>
    {editor ? <form ref={formRef} noValidate onSubmit={(event) => form.onSubmit(submit, focusInvalid)(event)} aria-busy={saving}>
      <Stack>
        <Stack inert={saving || undefined}>
          <TextInput autoFocus label={t('serviceTickets.catalog_name')} required maxLength={100} {...form.getInputProps('name')} />
          <Textarea label={t('serviceTickets.catalog_description')} maxLength={1000} autosize minRows={3} maxRows={8}
            {...form.getInputProps('description')} />
          {saveError && <Alert color="red" role="alert">{saveError}</Alert>}
        </Stack>
        <FormActions onCancel={back} cancelLabel={t('common.modal.cancel')} cancelDisabled={saving}
          submitLabel={t('customers.save')} saving={saving} />
      </Stack>
    </form> : <Stack>
      <Group gap="xs" justify="flex-end">
        <RefreshButton label={t('serviceTickets.refresh')} loading={isValidating} onClick={refresh} />
        <Button ref={addButton} className={geometry.toolbar} disabled={!data}
          leftSection={<TicketIcon path={mdiPlus} />} onClick={() => edit()}>
          {t('serviceTickets.catalog_add')}
        </Button>
      </Group>
      {error && <RetryNotice loading={isValidating} onRetry={refresh} retryLabel={t('customers.retry')}>
        {t('serviceTickets.catalog_load_error')}
      </RetryNotice>}
      {!data && !error && <Stack aria-busy="true" aria-label={t('serviceTickets.loading_options')}>
        {[1, 2, 3].map((row) => <Skeleton key={row} height={52} />)}
      </Stack>}
      {data && page <= finalPage(data.total) && <>
        {data.items.length ? <ScrollArea.Autosize key={page} mah="min(48dvh, 27rem)" offsetScrollbars>
          <RecordList aria-label={t('serviceTickets.product_line_management')}>
            {data.items.map((item) => <RecordListItem key={item.id} id={`product-line-${item.id}`} actions={
              <Group gap={4} wrap="nowrap" aria-busy={deleting.has(item.id)}>
                <RowAction action="edit" label={t('serviceTickets.catalog_edit')}
                  disabled={deleting.has(item.id)} onClick={() => edit(item)} />
                <ConfirmRowAction action="delete" label={t('serviceTickets.catalog_delete')} disabled={deleting.has(item.id)}
                  message={t('serviceTickets.catalog_delete_confirm', { name: item.name })} onConfirm={() => remove(item)} />
              </Group>
            }>
              <Stack gap={4} className={classes.name}>
                <Text fw={600} className={classes.primaryName}>{item.name}</Text>
                {item.description && (
                  <Spoiler maxHeight={63} showLabel={t('serviceTickets.catalog_expand')} hideLabel={t('serviceTickets.collapse')}>
                    <Text c="dimmed" size="sm" lh="21px" style={{ whiteSpace: 'pre-wrap' }}>{item.description}</Text>
                  </Spoiler>
                )}
              </Stack>
            </RecordListItem>)}
          </RecordList>
        </ScrollArea.Autosize> : <Empty appearance="compact" mdiPath={mdiPackageVariantClosed}
          description={t('serviceTickets.catalog_empty')} />}
        <ListFooter appearance="compact" total={data.total} page={page} pageSize={pageSize} onPageChange={setPage}>
          {t('serviceTickets.catalog_total', { count: data.total })}
        </ListFooter>
      </>}
    </Stack>}
  </DraggableModal>
}
