import { ActionIcon, Alert, Button, Group, ScrollArea, Skeleton, Spoiler, Stack, Text, Textarea, TextInput, Tooltip, UnstyledButton } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useDebouncedCallback } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { mdiMagnify, mdiPackageVariantClosed, mdiPlus } from '@mdi/js'
import axios from 'axios'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload } from 'react-router'
import useSWR from 'swr'
import { Empty } from '@Components/Empty'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { RowAction } from '@Components/ui/RowAction'
import { SearchInput } from '@Components/ui/SearchInput'
import geometry from '@Styles/FieldGeometry.module.css'
import classes from '@Styles/RecordList.module.css'
import { loadModule, moduleMutationOptions } from '@Utils/ModuleApi'
import styles from './ProductLinesModal.module.css'
import { productLinesUrl } from './serviceTicketsApi'
import { TicketDiscardDialog } from './TicketFeedback'
import { TicketDialog, TicketIcon } from './TicketVisuals'
import { useTicketFormFocus } from './useTicketFormFocus'

const pageSize = 30
const blank = { name: '', description: '' }
interface ProductLine { id: string; name: string; description: string }
interface CatalogPage { items: ProductLine[]; total: number; page: number; requestToken: string }
interface Editor { id?: string; first?: boolean; token: string }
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
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const writes = useRef(false)
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const addButton = useRef<HTMLButtonElement>(null)
  const { formRef, focusInvalid } = useTicketFormFocus()
  const form = useForm({ initialValues: blank, validate: {
    name: (value) => value.trim() ? null : t('serviceTickets.required'),
  } })
  const { data, error, isValidating, mutate } = useSWR(opened ? url : null, loadModule<CatalogPage>, {
    keepPreviousData: false,
    shouldRetryOnError: false,
    dedupingInterval: 0,
    onSuccess: (result) => {
      if (result.page > finalPage(result.total)) setPage(finalPage(result.total))
      // Never start first-time entry from a cached empty page or an empty search result.
      if (term || searching || writes.current) return
      if (!editor && result.total === 0) setEditor({ first: true, token: result.requestToken })
      if (editor?.first && result.total > 0) {
        setEditor(form.isDirty() ? { token: result.requestToken } : null)
      }
    },
  })
  const refresh = () => { void mutate().catch(() => {}) }
  const filter = (value: string) => {
    setSearch(value)
    if (value.trim()) applySearch(value.trim())
    else {
      applySearch.cancel()
      setTerm('')
      setPage(1)
    }
  }

  useEffect(() => {
    if (editor) formRef.current?.querySelector('input')?.focus()
  }, [editor, formRef])
  useBeforeUnload((event) => {
    if (editor && (saving || form.isDirty())) {
      event.preventDefault()
      event.returnValue = ''
    }
  })
  const guard = (action: () => void) => {
    if (writes.current || discardAction) return
    if (editor && form.isDirty()) setDiscardAction(() => action)
    else action()
  }
  const edit = (item?: ProductLine) => {
    if (!data) return
    if (editor && editor.id === item?.id) {
      formRef.current?.querySelector('input')?.focus()
      return
    }
    guard(() => {
      const values = item ? { name: item.name, description: item.description } : blank
      form.setValues(values)
      form.resetDirty(values)
      form.clearErrors()
      setSaveError('')
      setEditor({ id: item?.id, token: data.requestToken })
    })
  }
  const back = () => {
    setEditor(null)
    setSaveError('')
    // resetDirty(values) also changes Mantine's reset snapshot. Never seed a new line with the previous edit.
    form.setInitialValues(blank)
    form.reset()
    requestAnimationFrame(() => {
      const row = editor?.id ? document.getElementById(`product-line-${editor.id}`) : null
      const target = row?.querySelector('button') ?? addButton.current
      target?.focus()
    })
  }
  const close = () => guard(() => {
    if (editor) back()
    if (!editor || editor.first) {
      filter('')
      onClose()
    }
  })
  const submit = async (values: typeof blank) => {
    if (!editor || writes.current) return
    writes.current = true
    setSaving(true)
    setSaveError('')
    const input = { name: values.name.trim(), description: values.description.trim() }
    const options = moduleMutationOptions(editor.token)
    try {
      const result = editor.id
        ? await axios.put<ProductLine>(`${productLinesUrl}/${editor.id}`, input, options)
        : await axios.post<ProductLine>(productLinesUrl, input, options)
      onChanged()
      notifications.show({ message: t('serviceTickets.catalog_saved'), color: 'teal' })
      if (editor.first) {
        // Keep the confirmed first record visible even if revalidation fails.
        void mutate({ items: [result.data], total: 1, page: 1, requestToken: editor.token }).catch(() => {})
      } else if (!editor.id && page !== 1) setPage(1)
      else refresh()
      back()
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

  return <>
    <TicketDialog opened={opened} onClose={close} appearance="form" size={editor?.first ? 'lg' : 'xl'}
      title={t('serviceTickets.product_line_management')} icon={mdiPackageVariantClosed} busy={saving}
      trapFocus={!discardAction} closeOnClickOutside={!editor} closeOnEscape={!saving && !discardAction}
      attributes={{ content: { inert: !!discardAction || undefined } }}
      closeButtonProps={{ 'aria-label': t('serviceTickets.catalog_close'), disabled: saving }}>
      <div className={styles.catalog}>
        <div className={`${styles.workspace} ${editor && !editor.first ? styles.split : ''}`}>
          {!editor?.first && <div className={styles.directory}>
            <div className={styles.toolbar} data-editing={!!editor || undefined}>
              <SearchInput type="search" className={styles.search} placeholder={t('serviceTickets.catalog_search')}
                value={search} maxLength={200} loading={searching} onChange={(event) => filter(event.currentTarget.value)}
                data-mantine-stop-propagation={search ? 'true' : undefined}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !search || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  filter('')
                }} />
              <RefreshButton label={t('serviceTickets.refresh')} loading={isValidating} onClick={refresh} />
              {!editor ? <Button ref={addButton} className={geometry.toolbar} disabled={!data || searching || (!term && !data.total)}
                leftSection={<TicketIcon path={mdiPlus} />} onClick={() => edit()}>
                {t('serviceTickets.catalog_add')}
              </Button> : editor.id && <Tooltip label={t('serviceTickets.catalog_add')}>
                <ActionIcon variant="light" size="var(--app-toolbar-field-size)" disabled={!data || searching}
                  aria-label={t('serviceTickets.catalog_add')} onClick={() => edit()}>
                  <TicketIcon path={mdiPlus} />
                </ActionIcon>
              </Tooltip>}
            </div>
            {error && <RetryNotice loading={isValidating} onRetry={refresh} retryLabel={t('customers.retry')}>
              {t('serviceTickets.catalog_load_error')}
            </RetryNotice>}
            {!data && !error && <Stack aria-busy="true" aria-label={t('serviceTickets.loading_options')}>
              {[1, 2, 3].map((row) => <Skeleton key={row} height={52} />)}
            </Stack>}
            {data && page <= finalPage(data.total) && (data.items.length ? <>
              <ScrollArea.Autosize key={url} className={styles.list} offsetScrollbars="present" scrollbars="y">
                <RecordList aria-label={t('serviceTickets.product_line_management')} inert={searching || undefined}>
                  {data.items.map((item) => <ProductLineRow key={item.id} item={item} editor={editor}
                    deleting={deleting.has(item.id)} onEdit={() => edit(item)} onDelete={() => remove(item)} />)}
                </RecordList>
              </ScrollArea.Autosize>
              <ListFooter appearance="compact" className={styles.footer} total={data.total} page={page} pageSize={pageSize} onPageChange={setPage}>
                {t(term ? 'serviceTickets.catalog_matches' : 'serviceTickets.catalog_total', { count: data.total })}
              </ListFooter>
            </> : term && !error && <Empty appearance="compact" mdiPath={mdiMagnify} title={t('serviceTickets.catalog_no_matches')}
              action={<Button variant="subtle" onClick={() => filter('')}>{t('serviceTickets.catalog_clear')}</Button>} />)}
          </div>}
          {editor && <form className={styles.editor} ref={formRef} noValidate onSubmit={(event) => form.onSubmit(submit, focusInvalid)(event)} aria-busy={saving}>
            {editor.first ? <Text size="sm" c="dimmed">{t('serviceTickets.catalog_first')}</Text>
              : <Text className={styles.editorTitle} fw={650}>{t(editor.id ? 'serviceTickets.catalog_edit' : 'serviceTickets.catalog_add')}</Text>}
            <TextInput data-autofocus label={t('serviceTickets.catalog_name')} placeholder={t('serviceTickets.catalog_name_example')}
              required maxLength={100} {...form.getInputProps('name')} />
            <div>
              <Textarea label={t('serviceTickets.catalog_description')} placeholder={t('serviceTickets.catalog_description_hint')}
                maxLength={1000} rows={4} {...form.getInputProps('description')} />
              <Text className={styles.counter} size="xs" c="dimmed">{form.values.description.length} / 1000</Text>
            </div>
            {saveError && <Alert color="red" role="alert">{saveError}</Alert>}
            <FormActions onCancel={close} cancelLabel={t('common.modal.cancel')} saving={saving}
              submitDisabled={!!editor.id && !form.isDirty()}
              submitLabel={t(editor.first ? 'serviceTickets.catalog_add' : 'customers.save')} />
          </form>}
        </div>
      </div>
    </TicketDialog>
    <TicketDiscardDialog opened={!!discardAction} close={() => setDiscardAction(null)} discard={() => {
      setDiscardAction(null)
      discardAction?.()
    }} />
  </>
}

function ProductLineRow({ item, editor, deleting, onEdit, onDelete }: {
  item: ProductLine
  editor: Editor | null
  deleting: boolean
  onEdit: () => void
  onDelete: () => Promise<void>
}) {
  const { t } = useTranslation()
  if (editor) {
    const selected = editor.id === item.id
    return <RecordListItem className={styles.row} data-current={selected || undefined} data-picking>
      <UnstyledButton className={styles.pick} disabled={deleting} aria-label={item.name}
        aria-current={selected || undefined} onClick={onEdit}>
        <span className={styles.name}>{item.name}</span>
        {selected && <Text component="span" size="xs" fw={600}>{t('serviceTickets.catalog_selected')}</Text>}
        {item.description && <Text component="span" c={selected ? 'inherit' : 'dimmed'} size="sm" lineClamp={1} className={styles.description}>
          {item.description}
        </Text>}
      </UnstyledButton>
    </RecordListItem>
  }

  const actions = <Group gap={4} wrap="nowrap" aria-busy={deleting}>
    <RowAction action="edit" label={t('serviceTickets.catalog_edit')} disabled={deleting} onClick={onEdit} />
    <ConfirmRowAction action="delete" label={t('serviceTickets.catalog_delete')} disabled={deleting}
      message={t('serviceTickets.catalog_delete_confirm', { name: item.name })} onConfirm={onDelete} />
  </Group>

  return <RecordListItem id={`product-line-${item.id}`} className={styles.row} actions={actions}>
    <Stack gap={2} className={classes.name} align="flex-start">
      <UnstyledButton className={`${classes.primaryName} ${styles.name}`} disabled={deleting}
        onClick={onEdit}>{item.name}</UnstyledButton>
      {item.description && <Spoiler maxHeight={42} showLabel={t('serviceTickets.catalog_expand')} hideLabel={t('serviceTickets.collapse')}>
        <Text c="dimmed" size="sm" lh="21px" className={styles.description}>{item.description}</Text>
      </Spoiler>}
    </Stack>
  </RecordListItem>
}
