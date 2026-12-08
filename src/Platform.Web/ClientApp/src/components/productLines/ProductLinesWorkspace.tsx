import { Alert, Button, Group, Skeleton, Stack, Text, Textarea, TextInput, Title, UnstyledButton } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiArrowLeft, mdiPackageVariantClosed, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useBeforeUnload, useBlocker } from 'react-router'
import useSWR from 'swr'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { moduleMutationOptions } from '@Utils/ModuleApi'
import { loadProductLines, productLinesUrl, type ProductLine } from './productLinesApi'
import styles from './ProductLinesWorkspace.module.css'

type Fields = Pick<ProductLine, 'name' | 'description'>
type Draft = { id?: string; initial: Fields; fields: Fields }
type SaveError = 'duplicate' | 'missing' | 'save_error' | 'session_required'
type DeleteError = 'in_use' | 'delete_error' | 'session_required'
const blank: Fields = { name: '', description: '' }
const statusOf = (error: unknown) => axios.isAxiosError(error) ? error.response?.status : undefined
const denied = (status?: number) => status === 401 || status === 403

export function ProductLinesWorkspace({ backSearch }: { backSearch: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ProductLine | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [nameInvalid, setNameInvalid] = useState(false)
  const [saveError, setSaveError] = useState<SaveError | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProductLine | null>(null)
  const [deleteError, setDeleteError] = useState<DeleteError | null>(null)
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const directoryTitle = useRef<HTMLHeadingElement>(null)
  const inspectorTitle = useRef<HTMLHeadingElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const [focusRequest, requestFocus] = useState(0)
  const pendingChange = useRef<(() => void) | null>(null)
  const [confirmChange, setConfirmChange] = useState(false)
  const editing = draft !== null
  const dirty = Boolean(draft && (draft.fields.name !== draft.initial.name || draft.fields.description !== draft.initial.description))
  const blocker = useBlocker(dirty || busy)
  useBeforeUnload((event) => {
    if (dirty || busy) { event.preventDefault(); event.returnValue = '' }
  })
  useEffect(() => {
    if (focusRequest) (editing ? nameInput.current : inspectorTitle.current)?.focus()
  }, [focusRequest, editing])

  const { data, error, isValidating, mutate } = useSWR(`${productLinesUrl}?page=${page}`, loadProductLines, {
    onSuccess: (result) => {
      const last = Math.max(1, Math.ceil(result.total / 30))
      if (result.page > last) setPage(last)
    },
  })
  const noAccess = denied(statusOf(error))
  const canWrite = Boolean(data?.requestToken && !noAccess)
  const current = selected && (data?.items.find((item) => item.id === selected.id) ?? selected)
  const refresh = () => { void mutate().catch(() => undefined) }

  const clearDraft = () => { setDraft(null); setNameInvalid(false); setSaveError(null) }
  const focusInspector = () => requestFocus((value) => value + 1)
  const changeInspector = (apply: () => void) => {
    if (writing.current) return
    if (dirty) { pendingChange.current = apply; setConfirmChange(true) }
    else apply()
  }
  const begin = (item?: ProductLine) => changeInspector(() => {
    const initial = item ? { name: item.name, description: item.description } : blank
    setDraft({ id: item?.id, initial, fields: initial })
    setNameInvalid(false)
    setSaveError(null)
    focusInspector()
  })
  const select = (item: ProductLine) => {
    if (draft?.id === item.id) { nameInput.current?.focus(); return }
    changeInspector(() => { clearDraft(); setSelected(item); focusInspector() })
  }
  const cancel = () => changeInspector(() => { clearDraft(); focusInspector() })
  const closeDiscard = () => {
    if (blocker.state === 'blocked') blocker.reset()
    pendingChange.current = null
    setConfirmChange(false)
  }
  const discard = () => {
    if (blocker.state === 'blocked') { blocker.proceed(); return }
    const apply = pendingChange.current
    closeDiscard()
    apply?.()
  }
  const patchDraft = (field: keyof Fields, value: string) => {
    setDraft((previous) => previous && { ...previous, fields: { ...previous.fields, [field]: value } })
    if (field === 'name') { setNameInvalid(false); if (saveError === 'duplicate') setSaveError(null) }
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!draft || !data || !canWrite || writing.current || saveError === 'missing') return
    const fields = { name: draft.fields.name.trim(), description: draft.fields.description.trim() }
    if (!fields.name) { setNameInvalid(true); nameInput.current?.focus(); return }
    writing.current = true
    setBusy(true)
    setSaveError(null)
    try {
      const options = moduleMutationOptions(data.requestToken)
      const { data: result } = draft.id
        ? await axios.put<ProductLine>(`${productLinesUrl}/${draft.id}`, fields, options)
        : await axios.post<ProductLine>(productLinesUrl, fields, options)
      // Update a visible row immediately; a fresh server page restores sort order.
      void mutate((previous) => previous && { ...previous, items: previous.items.map((item) => item.id === result.id ? result : item) }).catch(() => undefined)
      clearDraft()
      setSelected(result)
      focusInspector()
      notifications.show({ message: t('productLines.saved'), color: 'teal' })
    } catch (failure) {
      const status = statusOf(failure)
      setSaveError(status === 409 ? 'duplicate' : status === 404 ? 'missing' : denied(status) ? 'session_required' : 'save_error')
      if (status === 409) requestAnimationFrame(() => nameInput.current?.focus())
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!deleteTarget || !data || !canWrite || writing.current) return
    writing.current = true
    setBusy(true)
    setDeleteError(null)
    try {
      await axios.delete(`${productLinesUrl}/${deleteTarget.id}`, moduleMutationOptions(data.requestToken))
      notifications.show({ message: t('productLines.deleted'), color: 'teal' })
      setDeleteTarget(null)
      setSelected(null)
      refresh()
      focusInspector()
    } catch (failure) {
      const status = statusOf(failure)
      if (status === 404) {
        setDeleteTarget(null)
        setSelected(null)
        refresh()
        focusInspector()
        notifications.show({ message: t('productLines.no_longer_available'), color: 'orange' })
      } else setDeleteError(status === 409 ? 'in_use' : denied(status) ? 'session_required' : 'delete_error')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  const closeDelete = () => { if (!writing.current) setDeleteTarget(null) }
  const selectedId = draft ? draft.id : current?.id

  return <Stack className={styles.workspace} gap="xl">
    <header className={styles.header}>
      <Stack gap="xs" align="flex-start">
        <Button component={Link} to={{ pathname: '/reports', search: backSearch }} variant="subtle" size="compact-sm"
          leftSection={<Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />}>
          {t('serviceTickets.back')}
        </Button>
        <Title order={1} size="h2">{t('productLines.title')}</Title>
        <Text size="sm" c="dimmed">{t('productLines.intro')}</Text>
      </Stack>
      <Button disabled={!canWrite || busy} onClick={() => begin()}
        leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />}>{t('productLines.add')}</Button>
    </header>

    <div className={styles.columns}>
      <section className={styles.directory} aria-labelledby="product-line-directory">
        <Group justify="space-between" wrap="nowrap" mb="sm">
          <Title order={2} size="h4" tabIndex={-1} ref={directoryTitle} id="product-line-directory">{t('productLines.directory')}</Title>
          <RefreshButton label={t('common.button.refresh')} loading={isValidating && Boolean(data)} disabled={busy || isValidating} onClick={refresh} />
        </Group>
        <Stack gap="sm" aria-busy={isValidating || undefined}>
          {noAccess ? <Alert color="red" role="alert">{t('productLines.session_required')}</Alert> : <>
            {error && <RetryNotice retryLabel={t('common.button.retry')} onRetry={refresh} loading={isValidating}>{t('productLines.load_error')}</RetryNotice>}
            {!data && !error && <Stack aria-label={t('productLines.loading')}>{[0, 1, 2].map((row) => <Skeleton key={row} h={54} />)}</Stack>}
            {data && (data.items.length > 0 ? <RecordList aria-labelledby="product-line-directory">
              {data.items.map((item) => <RecordListItem key={item.id} className={styles.row}>
                <UnstyledButton className={styles.choice} aria-label={item.name} aria-pressed={selectedId === item.id}
                  disabled={busy} onClick={() => select(item)}>
                  <Text component="span" fw={600} className={styles.rowName}>{item.name}</Text>
                  <Text component="span" size="xs" c="dimmed" lineClamp={1}>{item.description || t('productLines.no_description')}</Text>
                </UnstyledButton>
              </RecordListItem>)}
            </RecordList> : data.total === 0 ? <Empty appearance="compact" mdiPath={mdiPackageVariantClosed} title={t('productLines.empty')} /> : null)}
            {data && <ListFooter total={data.total} page={page} onPageChange={(next) => { if (!writing.current) setPage(next) }} appearance="compact" inert={busy || undefined}>
              {t('productLines.total', { count: data.total })}
            </ListFooter>}
          </>}
        </Stack>
      </section>

      <section className={styles.inspector} aria-labelledby="product-line-inspector">
        <Stack gap="md">
          <Button className={styles.catalogJump} variant="subtle" size="compact-sm" onClick={() => directoryTitle.current?.focus()}>
            {t('productLines.back_directory')}
          </Button>
          <div>
            <Text size="xs" c="dimmed" mb={4}>{t('productLines.details')}</Text>
            <Title order={2} size="h3" id="product-line-inspector" tabIndex={-1} ref={inspectorTitle}>
              {draft ? t(draft.id ? 'productLines.edit' : 'productLines.add') : current?.name ?? t('productLines.select_prompt')}
            </Title>
          </div>
          {draft ? <form onSubmit={save} aria-busy={busy || undefined}>
            <Stack gap="md">
              <Stack gap="md" inert={busy || undefined}>
                <TextInput ref={nameInput} label={t('productLines.name')} required maxLength={100} value={draft.fields.name}
                  error={nameInvalid ? t('productLines.name_error') : saveError === 'duplicate' ? t('productLines.duplicate') : undefined}
                  onChange={(event) => patchDraft('name', event.currentTarget.value)} />
                <Textarea label={t('productLines.description')} rows={4} resize="vertical" maxLength={1000} value={draft.fields.description}
                  onChange={(event) => patchDraft('description', event.currentTarget.value)} />
              </Stack>
              {saveError && saveError !== 'duplicate' && <Alert color="red" role="alert">{t(`productLines.${saveError}`)}</Alert>}
              <FormActions onCancel={cancel} cancelLabel={t('common.modal.cancel')} submitLabel={t('customers.save')}
                saving={busy} cancelDisabled={busy} submitDisabled={!canWrite || saveError === 'missing' || Boolean(draft.id && !dirty)} />
            </Stack>
          </form> : current ? <Stack gap="md">
            <div>
              <Text fw={600} size="sm" mb={4}>{t('productLines.description')}</Text>
              <Text className={styles.description} c={current.description ? undefined : 'dimmed'}>{current.description || t('productLines.no_description')}</Text>
            </div>
            <Group justify="space-between">
              <Button color="red" variant="subtle" disabled={!canWrite || busy} onClick={() => { setDeleteError(null); setDeleteTarget(current) }}>{t('productLines.delete')}</Button>
              <Button variant="default" disabled={!canWrite || busy} onClick={() => begin(current)}>{t('productLines.edit')}</Button>
            </Group>
          </Stack> : <Text c="dimmed" size="sm">{t('productLines.select_hint')}</Text>}
        </Stack>
      </section>
    </div>

    <DraggableModal appearance="compact" title={t('productLines.delete')} opened={deleteTarget !== null} onClose={closeDelete}
      closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}>
      <Stack>
        <Text>{t('productLines.delete_confirm', { name: deleteTarget?.name })}</Text>
        {deleteError && <Alert color="red" role="alert">{t(`productLines.${deleteError}`)}</Alert>}
        <FormActions onCancel={closeDelete} cancelLabel={t('common.modal.cancel')} submitLabel={t('common.modal.confirm')}
          submitColor="red" onSubmitClick={() => void remove()} saving={busy} cancelDisabled={busy} submitDisabled={!canWrite} />
      </Stack>
    </DraggableModal>
    <DraggableModal appearance="compact" title={t('productLines.discard_title')} opened={confirmChange || blocker.state === 'blocked'}
      onClose={closeDiscard} closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}>
      <Stack>
        <Text>{t(busy ? 'productLines.wait_for_write' : 'productLines.discard_note')}</Text>
        <FormActions onCancel={closeDiscard} cancelLabel={t('productLines.keep_editing')} submitLabel={t('productLines.discard')}
          submitColor="red" onSubmitClick={discard} submitDisabled={busy} />
      </Stack>
    </DraggableModal>
  </Stack>
}
