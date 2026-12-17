import { Alert, Button, Group, ScrollArea, Skeleton, Spoiler, Stack, Text, Textarea, TextInput, UnstyledButton } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useDebouncedCallback, useDisclosure } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { mdiMagnify, mdiPackageVariantClosed, mdiPencilOutline, mdiPlus } from '@mdi/js'
import axios from 'axios'
import { useEffect, useRef, useState, type MouseEventHandler } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Components/Empty'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { useDelayedFlag } from '@Components/ui/PendingRegion'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { RowAction } from '@Components/ui/RowAction'
import { SearchInput } from '@Components/ui/SearchInput'
import { useExitSnapshot } from '@Hooks/useExitSnapshot'
import geometry from '@Styles/FieldGeometry.module.css'
import classes from '@Styles/RecordList.module.css'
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
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const addButton = useRef<HTMLButtonElement>(null)
  const editorTrigger = useRef<HTMLButtonElement>(null)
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
  const list = data && { items: data.items, total: data.total }
  const skeleton = useDelayedFlag(phase === 'pending')
  // Only presentation survives the exit, never the request token or the error response.
  const { display, onExitTransitionEnd } = useExitSnapshot(opened, {
    search, searching, term, page, url, list, deleting, skeleton, isValidating, failed: phase === 'failed' || phase === 'stale',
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
    if (!opened || editor) return
    // Reset together with closing; the exit snapshot keeps the last visible directory.
    filter('')
    editorTrigger.current = null
    onClose()
  }
  const edit = (trigger: HTMLButtonElement, item?: ProductLine) => {
    if (!opened || !data || searching || editor) return
    editorTrigger.current = trigger
    setEditor({ item, token: data.requestToken })
  }
  useEffect(() => {
    if (editor || !opened || !editorTrigger.current) return
    // Mantine queues initial focus when the catalog's focus trap resumes.
    const timer = window.setTimeout(() => {
      const trigger = editorTrigger.current
      editorTrigger.current = null
      const target = trigger?.isConnected ? trigger : addButton.current
      target?.focus({ preventScroll: true })
    })
    return () => window.clearTimeout(timer)
  }, [editor, opened])
  const saved = (line: ProductLine) => {
    onChanged()
    notifications.show({ message: t('serviceTickets.catalog_saved'), color: 'teal' })
    if (!editor?.item && !term && page === 1 && data?.total === 0) {
      // Keep the confirmed first record visible even if revalidation fails.
      void mutate({ ...data, items: [line], total: 1 }).catch(() => {})
    } else if (!editor?.item && page !== 1) setPage(1)
    else refresh()
  }
  const remove = async (item: ProductLine) => {
    if (!opened || !data || searching || pending.current.has(item.id)) return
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

  return <>
    <TicketDialog opened={opened} onClose={close} onExitTransitionEnd={onExitTransitionEnd} returnFocus={false} appearance="form" size="xl"
      title={t('serviceTickets.product_line_management')} icon={mdiPackageVariantClosed}
      trapFocus={!editor} closeOnClickOutside={!editor} closeOnEscape={!editor}
      attributes={{ content: { inert: !opened || !!editor || undefined } }}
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
              leftSection={<TicketIcon path={mdiPlus} />} onClick={(event) => edit(event.currentTarget)}>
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
              <RecordList aria-label={t('serviceTickets.product_line_management')} inert={display.searching || undefined}>
                {display.list.items.map((item) => <ProductLineRow key={item.id} item={item} deleting={display.deleting.has(item.id)}
                  onEdit={(event) => edit(event.currentTarget, item)} onDelete={() => remove(item)} />)}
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
    {editor && <ProductLineEditor editor={editor} onClosed={() => setEditor((current) => current === editor ? null : current)}
      onSaved={saved} onMissing={refresh} />}
  </>
}

function ProductLineEditor({ editor: { item, token }, onClosed, onSaved, onMissing }: {
  editor: Editor
  onClosed: () => void
  onSaved: (line: ProductLine) => void
  onMissing: () => void
}) {
  const { t } = useTranslation()
  const [opened, { close }] = useDisclosure(true)
  const [confirming, setConfirming] = useState(false)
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
      if (status === 404) onMissing()
      writes.current = false
      setSaving(false)
    }
  }

  return <>
    <TicketDialog opened={opened} onClose={requestClose} onExitTransitionEnd={onClosed} appearance="form" size="md"
      title={t(item ? 'serviceTickets.catalog_edit' : 'serviceTickets.catalog_add')} icon={item ? mdiPencilOutline : mdiPlus}
      overlayProps={{ backgroundOpacity: 0.25 }} busy={saving} returnFocus={false} trapFocus={!confirming}
      closeOnClickOutside={!saving && !confirming} closeOnEscape={!saving && !confirming} withCloseButton={!saving}
      attributes={{ content: { inert: !opened || confirming || undefined } }}>
      <form ref={formRef} noValidate onSubmit={(event) => form.onSubmit(submit, focusInvalid)(event)} aria-busy={saving}>
        <Stack>
          <TextInput data-autofocus label={t('serviceTickets.catalog_name')} placeholder={t('serviceTickets.catalog_name_example')}
            required maxLength={100} {...form.getInputProps('name')} />
          <div>
            <Textarea label={t('serviceTickets.catalog_description')} placeholder={t('serviceTickets.catalog_description_hint')}
              maxLength={1000} rows={4} {...form.getInputProps('description')} />
            <Text className={styles.counter} size="xs" c="dimmed">{form.values.description.length} / 1000</Text>
          </div>
          {saveError && <Alert color="red" role="alert">{saveError}</Alert>}
          <FormActions onCancel={requestClose} cancelLabel={t('common.modal.cancel')} saving={saving}
            submitDisabled={!!item && !form.isDirty()} submitLabel={t('customers.save')} />
        </Stack>
      </form>
    </TicketDialog>
    <TicketDiscardDialog opened={confirming} close={() => setConfirming(false)} discard={() => {
      setConfirming(false)
      close()
    }} />
  </>
}

function ProductLineRow({ item, deleting, onEdit, onDelete }: {
  item: ProductLine
  deleting: boolean
  onEdit: MouseEventHandler<HTMLButtonElement>
  onDelete: () => Promise<void>
}) {
  const { t } = useTranslation()
  const actions = <Group gap={4} wrap="nowrap" aria-busy={deleting}>
    <RowAction action="edit" label={t('serviceTickets.catalog_edit')} disabled={deleting} onClick={onEdit} />
    <ConfirmRowAction action="delete" label={t('serviceTickets.catalog_delete')} disabled={deleting}
      message={t('serviceTickets.catalog_delete_confirm', { name: item.name })} onConfirm={onDelete} />
  </Group>

  return <RecordListItem className={styles.row} actions={actions}>
    <Stack gap={2} className={classes.name} align="flex-start">
      <UnstyledButton className={`${classes.primaryName} ${styles.name}`} disabled={deleting} aria-haspopup="dialog"
        onClick={onEdit}>{item.name}</UnstyledButton>
      {item.description && <Spoiler maxHeight={42} showLabel={t('serviceTickets.catalog_expand')} hideLabel={t('serviceTickets.collapse')}>
        <Text c="dimmed" size="sm" lh="21px" className={styles.description}>{item.description}</Text>
      </Spoiler>}
    </Stack>
  </RecordListItem>
}
