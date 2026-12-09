import { Alert, Button, Group, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { useState } from 'react'
import useSWR from 'swr'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { loadModule } from '@Utils/ModuleApi'
import { base, type BasicInput, type Choice, type Metadata } from './projectApi'

export function BasicFields({
  value,
  onChange,
  meta,
  historical = false,
  customerLocked = false,
}: {
  value: BasicInput
  onChange: (value: BasicInput) => void
  meta: Metadata
  historical?: boolean
  customerLocked?: boolean
}) {
  const [search, setSearch] = useState('')
  const [query] = useDebouncedValue(search, 250)
  const { data: customers, error } = useSWR<Choice[]>(
    `${base}/customers?search=${encodeURIComponent(query)}&selectedId=${value.customerId}`,
    loadModule
  )
  const update = (key: keyof BasicInput, text: string) => onChange({ ...value, [key]: text })
  return (
    <Stack gap="md">
      <TextInput
        label="项目名称"
        required
        maxLength={200}
        value={value.name}
        onChange={(e) => update('name', e.target.value)}
      />
      <Group grow align="start">
        <AppSelect
          label="客户"
          required
          searchable
          disabled={customerLocked}
          value={value.customerId || null}
          data={(customers ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onSearchInput={setSearch}
          onChange={(v) => update('customerId', v ?? '')}
          error={error ? '客户加载失败，请重试' : undefined}
          nothingFoundMessage="没有匹配客户，请先在客户管理中建立客户"
        />
        <AppSelect
          label="负责销售"
          required
          searchable
          disabled={!meta.isAdmin}
          value={value.ownerId || null}
          data={meta.users.map((u) => ({ value: u.id, label: u.name }))}
          onChange={(v) => update('ownerId', v ?? '')}
        />
      </Group>
      <Textarea
        label="客户需求描述"
        required
        minRows={3}
        autosize
        maxLength={4000}
        readOnly={historical}
        value={value.requirement}
        onChange={(e) => update('requirement', e.target.value)}
      />
      <WorkDatePickerInput
        label="预计推进时间"
        required
        value={value.expectedDate || null}
        onChange={(v) => update('expectedDate', v ?? '')}
      />
      <Textarea
        label="预算或资金情况"
        description="尚未明确可填写待确认；推进阶段前需核实"
        required
        minRows={2}
        autosize
        maxLength={2000}
        readOnly={historical}
        value={value.budget}
        onChange={(e) => update('budget', e.target.value)}
      />
    </Stack>
  )
}

export function BasicEditor({
  initial,
  meta,
  title,
  subtitle,
  busy,
  onSave,
  onCancel,
  historical,
  customerLocked,
}: {
  initial: BasicInput
  meta: Metadata
  title: string
  subtitle?: string
  busy: boolean
  onSave: (value: BasicInput) => Promise<boolean>
  onCancel: () => void
  historical?: boolean
  customerLocked?: boolean
}) {
  const [value, setValue] = useState(initial)
  const dirty = JSON.stringify(value) !== JSON.stringify(initial)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void onSave(value)
      }}
    >
      <Stack gap="lg">
        <Text size="xl" fw={700}>
          {title}
        </Text>
        {subtitle && <Alert color="teal">{subtitle}</Alert>}
        <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0 }}>
          <BasicFields
            value={value}
            onChange={setValue}
            meta={meta}
            historical={historical}
            customerLocked={customerLocked}
          />
        </fieldset>
        <FormActions
          cancelLabel="取消"
          submitLabel="保存"
          saving={busy}
          onCancel={() => {
            if (!dirty || window.confirm('放弃尚未保存的修改？')) onCancel()
          }}
        />
      </Stack>
    </form>
  )
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null
  return (
    <Alert color="red" title="请求未完成" role="alert">
      <Group justify="space-between">
        <Text size="sm">{typeof error === 'string' ? error : '数据加载失败，请重试'}</Text>
        {onRetry && (
          <Button size="xs" variant="light" onClick={onRetry}>
            重新加载
          </Button>
        )}
      </Group>
    </Alert>
  )
}
