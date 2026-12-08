import { Alert, Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { ConfirmRowAction } from '@Components/ui/ConfirmRowAction'
import { RowAction } from '@Components/ui/RowAction'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import { moduleMutationOptions } from '@Utils/ModuleApi'
import classes from '@Styles/RecordList.module.css'
import { ProductLineFields, useProductLineForm } from './ProductLineFields'
import { loadProductLines, productLinesUrl, type ProductLine } from './productLinesApi'

export function ProductLinesWorkspace() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const { data, error, isLoading, isValidating, mutate } = useSWR(`${productLinesUrl}?page=${page}`, loadProductLines, {
    keepPreviousData: false,
  })
  const [opened, setOpened] = useState(false)
  const [editing, setEditing] = useState<ProductLine | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const form = useProductLineForm()
  const refresh = async () => {
    const latest = await mutate().catch(() => undefined)
    if (latest) setPage((current) => Math.min(current, Math.max(1, Math.ceil(latest.total / 30))))
  }
  const submit = form.onSubmit(async (values) => {
    if (!data || saving) return
    setSaving(true)
    setSaveError('')
    try {
      const input = { name: values.name.trim(), description: values.description.trim() }
      if (editing) await axios.put(`${productLinesUrl}/${editing.id}`, input, moduleMutationOptions(data.requestToken))
      else await axios.post(productLinesUrl, input, moduleMutationOptions(data.requestToken))
      setOpened(false)
      notifications.show({ message: t('productLines.saved'), color: 'teal' })
      await refresh()
    } catch (error) {
      setSaveError(
        t(
          axios.isAxiosError(error) && error.response?.status === 409
            ? 'productLines.duplicate'
            : 'customers.save_error'
        )
      )
    } finally {
      setSaving(false)
    }
  })
  const remove = async (line: ProductLine) => {
    if (!data || pending.current.has(line.id)) return
    pending.current.add(line.id)
    setDeleting(new Set(pending.current))
    try {
      await axios.delete(`${productLinesUrl}/${line.id}`, moduleMutationOptions(data.requestToken))
      await refresh()
    } catch (error) {
      notifications.show({
        color: 'red',
        message: t(
          axios.isAxiosError(error) && error.response?.status === 409
            ? 'productLines.in_use'
            : 'productLines.delete_error'
        ),
      })
    } finally {
      pending.current.delete(line.id)
      setDeleting(new Set(pending.current))
    }
  }
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>{t('productLines.title')}</Title>
        {data && (
          <Button
            leftSection={<Icon path={mdiPlus} size={0.8} />}
            onClick={() => {
              setEditing(null)
              form.reset()
              setSaveError('')
              setOpened(true)
            }}
          >
            {t('productLines.add')}
          </Button>
        )}
      </Group>
      {isLoading && !data && <Text c="dimmed">{t('customers.loading')}</Text>}
      {error && (
        <RetryNotice loading={isValidating} onRetry={() => void refresh()} retryLabel={t('customers.retry')}>
          {t('customers.load_error')}
        </RetryNotice>
      )}
      {data && (
        <>
          {data.items.length ? (
            <RecordList aria-label={t('productLines.title')}>
              {data.items.map((line) => (
                <RecordListItem key={line.id}>
                  <Stack gap={4} className={classes.name}>
                    <Text fw={600}>{line.name}</Text>
                    {line.description && (
                      <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
                        {line.description}
                      </Text>
                    )}
                  </Stack>
                  <Group gap={4} wrap="nowrap" className={classes.actions}>
                    <RowAction action="edit" label={t('productLines.edit')} disabled={deleting.has(line.id)}
                      onClick={() => {
                        setEditing(line)
                        form.setValues({ name: line.name, description: line.description })
                        form.clearErrors()
                        setSaveError('')
                        setOpened(true)
                      }} />
                    <ConfirmRowAction action="delete" label={t('productLines.delete')}
                      message={t('productLines.delete_confirm', { name: line.name })}
                      disabled={deleting.has(line.id)} onConfirm={() => remove(line)} />
                  </Group>
                </RecordListItem>
              ))}
            </RecordList>
          ) : (
            <Empty />
          )}
          <ListFooter total={data.total} page={page} onPageChange={setPage}>
            {t('productLines.total', { count: data.total })}
          </ListFooter>
        </>
      )}
      <DraggableModal
        appearance="form"
        title={t(editing ? 'productLines.edit' : 'productLines.add')}
        opened={opened}
        onClose={() => {
          if (!saving) setOpened(false)
        }}
        size="lg"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        <form onSubmit={submit} aria-busy={saving}>
          <Stack inert={saving || undefined}>
            {saveError && (
              <Alert color="red" role="alert">
                {saveError}
              </Alert>
            )}
            <ProductLineFields form={form} />
            <FormActions
              onCancel={() => setOpened(false)}
              cancelLabel={t('common.modal.cancel')}
              submitLabel={t('customers.save')}
              saving={saving}
            />
          </Stack>
        </form>
      </DraggableModal>
    </Stack>
  )
}
