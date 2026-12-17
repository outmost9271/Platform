import { Alert, Button, ScrollArea, Skeleton, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useDebouncedCallback, useDisclosure } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { mdiDeleteOutline, mdiMagnify, mdiPackageVariantClosed, mdiPencilOutline, mdiPlus } from '@mdi/js'
import axios from 'axios'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload } from 'react-router'
import useSWR from 'swr'
import { RecordDialog, useRecordSelection } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { ListFooter } from '@Shared/ui/ListFooter'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { RecordButton, RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { useExitSnapshot } from '@Shared/hooks/useExitSnapshot'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import styles from './ProductLinesModal.module.css'
import { productLinesUrl } from '../api/serviceTicketsApi'
import { ticketListResult } from '../model/ticketReads'
import { TicketDiscardDialog } from './TicketFeedback'
import { TicketDialog, TicketIcon } from './TicketVisuals'
import { useTicketFormFocus } from '../hooks/useTicketFormFocus'

const pageSize = 30
interface ProductLine { id: string; name: string; description: string }
interface CatalogPage { items: ProductLine[]; total: number; page: number; requestToken: string }
interface Editor { item?: ProductLine; token: string }
const finalPage = (total: number) => Math.max(1, Math.ceil(total / pageSize))

export function ProductLinesModal({ opened, onClose, onChanged }: {
  opened: boolean
  onClose: () => void
  onChanged: (deletedId?: string) => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(1)
  const applySearch = useDebouncedCallback((value: string) => {
    setTerm(value)
    setPage(1)
  }, 250)
  const searching = term !== search.trim()
  const url = `${productLinesUrl}?page=${page}${term ? `&search=${encodeURIComponent(term)}` : ''}`
  const [editor, setEditor] = useState<Editor | null>(null)
  const pending = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const catalogTrigger = useRef<HTMLButtonElement>(null)
  const { data: response, error, isValidating, mutate } = useSWR(opened ? url : null, loadModule<CatalogPage>, {
    keepPreviousData: false,
    shouldRetryOnError: false,
    dedupingInterval: 0,
    onSuccess: (result, key) => {
      // A response finishing after close must not move the next visit off page one.
      if (opened && key === url && result.page > finalPage(result.total)) setPage(finalPage(result.total))
    },
  })
  const current = opened && response?.page === page && page <= finalPage(response.total) ? response : undefined
  const { data, phase } = ticketListResult(current, { enabled: opened, error, validating: isValidating })
  const { selected, select, close: closeDetails } = useRecordSelection(data?.items)
  const paused = !!selected || !!editor || deleting
  const list = data && { items: data.items, total: data.total }
  const skeleton = useDelayedFlag(phase === 'pending')
  // Only presentation survives the exit, never the request token or the error response.
  const { display, onExitTransitionEnd } = useExitSnapshot(opened, {
    search, searching, term, page, url, list, skeleton, isValidating, failed: phase === 'failed' || phase === 'stale',
  })
  const refresh = () => { void mutate().catch(() => {}) }
  const filter = (value: string) => {
    setSearch(value)
    const next = value.trim()
    if (next && next !== term) return applySearch(next)
    applySearch.cancel()
    if (!next) {
      setTerm('')
      setPage(1)
    }
  }
  const close = () => {
    if (!opened || paused) return
    // Reset together with closing; the exit snapshot keeps the last visible directory.
    filter('')
    catalogTrigger.current = null
    onClose()
  }
  const edit = (item?: ProductLine) => {
    if (!opened || !data || searching || editor || deleting) return
    if (!item) catalogTrigger.current = addButton.current
    setEditor({ item, token: data.requestToken })
  }
  useEffect(() => {
    if (paused || !opened || !catalogTrigger.current) return
    // Mantine queues initial focus when the catalog's focus trap resumes.
    const timer = window.setTimeout(() => {
      const trigger = catalogTrigger.current
      catalogTrigger.current = null
      const target = trigger?.isConnected ? trigger : addButton.current
      target?.focus({ preventScroll: true })
    })
    return () => window.clearTimeout(timer)
  }, [paused, opened])
  const saved = (line: ProductLine) => {
    onChanged()
    notifications.show({ message: t('serviceTickets.catalog_saved'), color: 'teal' })
    if (editor?.item) {
      // Show the confirmed edit while revalidating the sort order and search membership.
      void mutate((current) => current && { ...current, items: current.items.map((item) => item.id === line.id ? line : item) }).catch(() => {})
    } else if (!term && page === 1 && data?.total === 0) {
      // Keep the confirmed first record visible even if revalidation fails.
      void mutate({ ...data, items: [line], total: 1 }).catch(() => {})
    } else if (page !== 1) setPage(1)
    else refresh()
  }
  const removed = (id: string) => {
    closeDetails()
    catalogTrigger.current = addButton.current
    onChanged(id)
    // A failed refresh must not reopen a record the server confirmed is gone.
    void mutate((current) => {
      if (!current || !current.items.some((item) => item.id === id)) return current
      return { ...current, items: current.items.filter((item) => item.id !== id), total: current.total - 1 }
    }).catch(() => {})
  }
  const remove = async (item: ProductLine) => {
    if (!opened || !data || searching || editor || pending.current) return
    pending.current = true
    setDeleting(true)
    try {
      await axios.delete(`${productLinesUrl}/${item.id}`, moduleMutationOptions(data.requestToken))
      removed(item.id)
      notifications.show({ message: t('serviceTickets.catalog_deleted'), color: 'teal' })
    } catch (exception) {
      const status = axios.isAxiosError(exception) ? exception.response?.status : undefined
      notifications.show({ message: t(status === 409 ? 'serviceTickets.catalog_referenced'
        : status === 404 ? 'serviceTickets.catalog_missing' : 'serviceTickets.catalog_delete_error'), color: 'red' })
      if (status === 404) removed(item.id)
    } finally {
      pending.current = false
      setDeleting(false)
    }
  }

  return <>
    <TicketDialog opened={opened} onClose={close} onExitTransitionEnd={onExitTransitionEnd} returnFocus={false} appearance="form" size="xl"
      title={t('serviceTickets.product_line_management')} icon={mdiPackageVariantClosed}
      trapFocus={!paused} closeOnClickOutside={!paused} closeOnEscape={!paused}
      attributes={{ content: { inert: !opened || paused || undefined } }}
      closeButtonProps={{ 'aria-label': t('serviceTickets.catalog_close') }}>
        <div className={styles.directory}>
          <div className={styles.toolbar}>
            <SearchInput type="search" placeholder={t('serviceTickets.catalog_search')}
              value={display.search} maxLength={200} loading={display.searching} onChange={(event) => filter(event.currentTarget.value)}
              data-mantine-stop-propagation={display.search ? 'true' : undefined}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || !search || event.nativeEvent.isComposing) return
                event.preventDefault()
                filter('')
              }} />
            <RefreshButton label={t('serviceTickets.refresh')} loading={display.isValidating} onClick={refresh} />
            <Button ref={addButton} className={geometry.toolbar} disabled={!display.list || display.searching} aria-haspopup="dialog"
              leftSection={<TicketIcon path={mdiPlus} />} onClick={() => edit()}>
              {t('serviceTickets.catalog_add')}
            </Button>
          </div>
          {display.failed && <RetryNotice loading={display.isValidating} onRetry={refresh} retryLabel={t('customers.retry')}>
            {t('serviceTickets.catalog_load_error')}
          </RetryNotice>}
          {!display.list && !display.failed && <Stack aria-busy="true" aria-label={t('serviceTickets.loading_options')}>
            {display.skeleton && [1, 2, 3].map((row) => <Skeleton key={row} height={52} />)}
          </Stack>}
          {display.list && (display.list.items.length ? <>
            <ScrollArea.Autosize key={display.url} className={styles.list} offsetScrollbars="present" scrollbars="y">
              <div className={styles.header} aria-hidden="true">
                <span>{t('serviceTickets.catalog_name')}</span><span>{t('serviceTickets.catalog_description')}</span>
              </div>
              <RecordList variant="clickable" aria-label={t('serviceTickets.product_line_management')} inert={display.searching || undefined}>
                {display.list.items.map((item) => <li key={item.id}>
                  <RecordButton className={styles.row} aria-label={item.name} onClick={(event) => {
                    catalogTrigger.current = event.currentTarget
                    select(item.id)
                  }}>
                    <Text span data-record-title size="sm" fw={600} lineClamp={2}>{item.name}</Text>
                    <Text span size="sm" lineClamp={2}>{item.description || '—'}</Text>
                  </RecordButton>
                </li>)}
              </RecordList>
            </ScrollArea.Autosize>
            <ListFooter appearance="compact" className={styles.footer} total={display.list.total} page={display.page} pageSize={pageSize}
              inert={display.searching || undefined} onPageChange={setPage}>
              {t(display.term ? 'serviceTickets.catalog_matches' : 'serviceTickets.catalog_total', { count: display.list.total })}
            </ListFooter>
          </> : <Empty appearance="compact" className={styles.empty} mdiPath={display.term ? mdiMagnify : mdiPackageVariantClosed}
            title={t(display.term ? 'serviceTickets.catalog_no_matches' : 'serviceTickets.catalog_empty')}
            action={display.term ? <Button variant="subtle" onClick={() => filter('')}>{t('serviceTickets.catalog_clear')}</Button> : undefined} />)}
        </div>
    </TicketDialog>
    {selected && <ProductLineDetails key={selected.id} item={selected} editing={!!editor} deleting={deleting}
      onClose={closeDetails} onEdit={() => edit(selected)} onDelete={() => remove(selected)} />}
    {editor && <ProductLineEditor editor={editor} onClosed={() => setEditor((current) => current === editor ? null : current)}
      onSaved={saved} onMissing={removed} />}
  </>
}

function ProductLineEditor({ editor: { item, token }, onClosed, onSaved, onMissing }: {
  editor: Editor
  onClosed: () => void
  onSaved: (line: ProductLine) => void
  onMissing: (id: string) => void
}) {
  const { t } = useTranslation()
  const [opened, { close }] = useDisclosure(true)
  const [confirming, setConfirming] = useState(false)
  const [focusedField, setFocusedField] = useState<'name' | 'description'>('name')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const writes = useRef(false)
  const { formRef, focusInvalid } = useTicketFormFocus()
  const form = useForm({
    initialValues: { name: item?.name ?? '', description: item?.description ?? '' },
    validate: { name: (value) => value.trim() ? null : t('serviceTickets.required') },
  })
  // A duplicate name comes back while the form is inert. Focus only after React unlocks it.
  useEffect(() => {
    if (opened && !saving && form.errors.name) focusInvalid()
  }, [opened, saving, form.errors.name, focusInvalid])
  useBeforeUnload((event) => {
    if (opened && (saving || form.isDirty())) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  const requestClose = () => {
    if (!opened || writes.current || confirming) return
    if (form.isDirty()) setConfirming(true)
    else close()
  }
  const submit = async (values: typeof form.values) => {
    if (!opened || confirming || writes.current || (item && !form.isDirty())) return
    writes.current = true
    setSaving(true)
    setSaveError('')
    const input = { name: values.name.trim(), description: values.description.trim() }
    const options = moduleMutationOptions(token)
    try {
      const result = item
        ? await axios.put<ProductLine>(`${productLinesUrl}/${item.id}`, input, options)
        : await axios.post<ProductLine>(productLinesUrl, input, options)
      onSaved(result.data)
      close()
    } catch (exception) {
      const status = axios.isAxiosError(exception) ? exception.response?.status : undefined
      if (status === 409) {
        form.setFieldError('name', t('serviceTickets.catalog_duplicate'))
      } else setSaveError(t(status === 404 ? 'serviceTickets.catalog_missing' : 'serviceTickets.catalog_save_error'))
      if (status === 404 && item) onMissing(item.id)
      writes.current = false
      setSaving(false)
    }
  }

  // Replace the dialog, not the draft: continuing restores values, errors and field focus.
  if (confirming) return <TicketDiscardDialog opened close={() => setConfirming(false)} discard={onClosed} />
  return <TicketDialog opened={opened} onClose={requestClose} onExitTransitionEnd={onClosed} appearance="form" size="md"
    title={t(item ? 'serviceTickets.catalog_edit' : 'serviceTickets.catalog_add')} icon={item ? mdiPencilOutline : mdiPlus}
    overlayProps={{ backgroundOpacity: 0.25 }} busy={saving} returnFocus={false}
    closeOnClickOutside={!saving} closeOnEscape={!saving} withCloseButton={!saving}
    attributes={{ content: { inert: !opened || undefined } }}>
    <form ref={formRef} noValidate onSubmit={(event) => form.onSubmit(submit, focusInvalid)(event)} aria-busy={saving}>
      <Stack>
        <TextInput data-autofocus={focusedField === 'name' || undefined} onFocusCapture={() => setFocusedField('name')}
          label={t('serviceTickets.catalog_name')} placeholder={t('serviceTickets.catalog_name_example')}
          required maxLength={100} {...form.getInputProps('name')} />
        <div>
          <Textarea data-autofocus={focusedField === 'description' || undefined} onFocusCapture={() => setFocusedField('description')}
            label={t('serviceTickets.catalog_description')} placeholder={t('serviceTickets.catalog_description_hint')}
            maxLength={1000} rows={4} {...form.getInputProps('description')} />
          <Text className={styles.counter} size="xs" c="dimmed">{form.values.description.length} / 1000</Text>
        </div>
        {saveError && <Alert color="red" role="alert">{saveError}</Alert>}
        <FormActions onCancel={requestClose} cancelLabel={t('common.modal.cancel')} saving={saving}
          submitDisabled={!!item && !form.isDirty()} submitLabel={t('customers.save')} />
      </Stack>
    </form>
  </TicketDialog>
}

function ProductLineDetails({ item, editing, deleting, onClose, onEdit, onDelete }: {
  item: ProductLine
  editing: boolean
  deleting: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => Promise<void>
}) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const [returnTo, setReturnTo] = useState<'edit' | 'delete'>()
  const closeConfirmation = () => setConfirming(false)
  // Keep the return target while the editor or delete confirmation occupies the second layer.
  if (editing) return null
  if (confirming || deleting) return <TicketDialog opened onClose={closeConfirmation} returnFocus={false}
    title={t('serviceTickets.catalog_delete')} icon={mdiDeleteOutline} tone="danger" busy={deleting}
    closeOnClickOutside={!deleting} closeOnEscape={!deleting} withCloseButton={!deleting}>
    <Stack>
      <Text size="sm" className={styles.description}>{t('serviceTickets.catalog_delete_confirm', { name: item.name })}</Text>
      <FormActions onCancel={closeConfirmation} cancelLabel={t('common.modal.cancel')} submitColor="red" submitLabel={t('common.modal.confirm')}
        saving={deleting} onSubmitClick={() => { closeConfirmation(); void onDelete() }} />
    </Stack>
  </TicketDialog>
  return <RecordDialog title={t('serviceTickets.product_line')} onClose={onClose}
    fields={[
      { label: t('serviceTickets.catalog_name'), value: item.name },
      { label: t('serviceTickets.catalog_description'), value: <span className={styles.description}>{item.description || '—'}</span> },
    ]}
    actions={<>
      <Button color="red" variant="light" aria-haspopup="dialog" leftSection={<TicketIcon path={mdiDeleteOutline} />}
        data-autofocus={returnTo === 'delete' || undefined}
        onClick={() => { setReturnTo('delete'); setConfirming(true) }}>{t('serviceTickets.catalog_delete')}</Button>
      <Button aria-haspopup="dialog" leftSection={<TicketIcon path={mdiPencilOutline} />} data-autofocus={returnTo === 'edit' || undefined}
        onClick={() => { setReturnTo('edit'); onEdit() }}>{t('serviceTickets.catalog_edit')}</Button>
    </>} />
}
