import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Group,
  Pagination,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { mdiDeleteOutline, mdiPencilOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { ActionIconWithConfirm } from '@Components/ActionIconWithConfirm'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { moduleMutationOptions } from '@Utils/ModuleApi'
import classes from '@Styles/Customers.module.css'
import { loadProductLines, productLinesUrl, type ProductLine } from './productLinesApi'

export function ProductLinesWorkspace() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const { data, error, isLoading, mutate } = useSWR(`${productLinesUrl}?page=${page}`, loadProductLines, {
    keepPreviousData: false,
  })
  const [opened, setOpened] = useState(false)
  const [editing, setEditing] = useState<ProductLine | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const pending = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const form = useForm({
    initialValues: { name: '', description: '' },
    validate: { name: (value) => (!value.trim() || value.length > 100 ? t('productLines.name_error') : null) },
  })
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
        <Alert color="red">
          <Text>{t('customers.load_error')}</Text>
          <Button variant="default" onClick={() => void refresh()}>
            {t('customers.retry')}
          </Button>
        </Alert>
      )}
      {data && (
        <>
          {data.items.length ? (
            <Box component="ul" className={classes.list} aria-label={t('productLines.title')}>
              {data.items.map((line) => (
                <li key={line.id} className={classes.row}>
                  <Stack gap={4} className={classes.name}>
                    <Text fw={600}>{line.name}</Text>
                    {line.description && (
                      <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
                        {line.description}
                      </Text>
                    )}
                  </Stack>
                  <Group gap={4} wrap="nowrap" className={classes.actions}>
                    <Tooltip label={t('productLines.edit')}>
                      <ActionIcon
                        aria-label={t('productLines.edit')}
                        disabled={deleting.has(line.id)}
                        onClick={() => {
                          setEditing(line)
                          form.setValues({ name: line.name, description: line.description })
                          form.clearErrors()
                          setSaveError('')
                          setOpened(true)
                        }}
                      >
                        <Icon path={mdiPencilOutline} size={0.85} />
                      </ActionIcon>
                    </Tooltip>
                    <ActionIconWithConfirm
                      title={t('productLines.delete')}
                      message={t('productLines.delete_confirm', { name: line.name })}
                      iconPath={mdiDeleteOutline}
                      color="red"
                      disabled={deleting.has(line.id)}
                      onClick={() => remove(line)}
                    />
                  </Group>
                </li>
              ))}
            </Box>
          ) : (
            <Empty />
          )}
          <Group justify="space-between">
            <Text size="sm" c="dimmed">
              {t('productLines.total', { count: data.total })}
            </Text>
            {data.total > 30 && <Pagination value={page} onChange={setPage} total={Math.ceil(data.total / 30)} />}
          </Group>
        </>
      )}
      <DraggableModal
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
            <TextInput
              label={t('productLines.name')}
              aria-label={t('productLines.name')}
              required
              maxLength={100}
              {...form.getInputProps('name')}
            />
            <Textarea
              label={t('productLines.description')}
              maxLength={1000}
              minRows={3}
              {...form.getInputProps('description')}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setOpened(false)}>
                {t('common.modal.cancel')}
              </Button>
              <Button type="submit" loading={saving}>
                {t('customers.save')}
              </Button>
            </Group>
          </Stack>
        </form>
      </DraggableModal>
    </Stack>
  )
}
