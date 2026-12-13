import { Alert, Button, Group, Loader, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { Empty } from '@Components/Empty'
import { CustomerStatus } from '@Components/customers/CustomerStatus'
import { loadContacts } from '@Components/customers/customerModulesApi'
import { customersUrl, loadCustomers } from '@Components/customers/customersApi'
import { shiftDate } from '@Components/reports/reportGuidance'
import { AppSelect } from '@Components/ui/AppSelect'
import { CalendarDay, type CalendarDayStatus } from '@Components/ui/CalendarDay'
import { ListFooter } from '@Components/ui/ListFooter'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import calendarClasses from '@Styles/CalendarDay.module.css'
import listClasses from '@Styles/RecordList.module.css'

export function SelectStatesPreview() {
  const { data, error } = useSWR(customersUrl, loadCustomers)
  const [value, setValue] = useState<string | null>(null)
  const [state, setState] = useState('normal')
  const [customLabel, setCustomLabel] = useState('')
  const [longValue, setLongValue] = useState<string | null>(null)
  const options = (data?.items ?? []).map(({ id, fullName }) => ({ value: id, label: fullName }))
  const fields = {
    data: state === 'loading' ? [] : options,
    value,
    onChange: setValue,
    disabled: state === 'disabled',
    error: state === 'error' ? '请选择一个有效选项' : undefined,
    rightSection: state === 'loading' ? <Loader size="xs" /> : undefined,
    nothingFoundMessage: '没有匹配的客户',
  }
  return (
    <Stack>
      <Title order={3}>表单、工具栏与下拉状态</Title>
      <AppSelect
        label="下拉演示状态"
        value={state}
        onChange={(value) => setState(value ?? 'normal')}
        data={[
          { value: 'normal', label: '普通' },
          { value: 'error', label: '校验失败' },
          { value: 'disabled', label: '禁用' },
          { value: 'loading', label: '加载中' },
        ]}
      />
      <div className="specimen-grid">
        <AppSelect {...fields} label="表单选项" searchable clearable />
        <AppSelect {...fields} label="工具栏筛选" appearance="toolbar" searchable clearable />
        <Stack gap="xs">
          <TextInput
            label="自填长选项（仅演示）"
            value={customLabel}
            maxLength={200}
            onChange={(event) => setCustomLabel(event.currentTarget.value)}
          />
          <AppSelect
            {...fields}
            data={customLabel.trim() && state !== 'loading' ? [...fields.data, { value: 'preview-option', label: customLabel }] : fields.data}
            value={longValue}
            onChange={setLongValue}
            label="长选项与换行"
            maxDropdownHeight={350}
            renderOption={({ option }) => <Text size="sm" style={{ whiteSpace: 'normal' }}>{option.label}</Text>}
          />
        </Stack>
      </div>
      <Text c="dimmed" size="sm">
        {error ? '客户加载失败。' : '选项来自客户列表；可搜索实际选项，或切换上方状态查看校验、禁用和加载。'}
      </Text>
    </Stack>
  )
}

export function CalendarStatesPreview({ today }: { today: string }) {
  const [selected, setSelected] = useState<string | null>(null)
  const examples: { label: string; status?: CalendarDayStatus; highlighted?: boolean }[] = [
    { label: '今天高亮', highlighted: true },
    { label: '普通日期' },
    { label: '已提交', status: 'submitted' },
    { label: '缺报', status: 'missing' },
  ]
  return (
    <Stack gap="xs">
      <Title order={3}>日期格状态</Title>
      <div className="specimen-calendar" aria-label="日期格状态演示">
        {examples.map(({ label, status, highlighted }, index) => {
          const day = shiftDate(today, -index)
          return (
            <button
              key={label}
              type="button"
              title={label}
              aria-label={`${label} ${day}`}
              aria-pressed={selected === day}
              data-selected={selected === day || undefined}
              className={`specimen-day ${calendarClasses.cell} ${calendarClasses.singleCell}`}
              onClick={() => setSelected(day)}
            >
              <CalendarDay day={day} status={status} highlighted={highlighted} />
            </button>
          )
        })}
      </div>
      <Text c="dimmed" size="sm">这一排可点选查看样式；角标只是状态演示，上面的日报日历才显示实际记录。</Text>
    </Stack>
  )
}

export function CustomerRecordsPreview() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [customerId, setCustomerId] = useState<string | null>(null)
  const { data, error } = useSWR(`${customersUrl}?page=${page}`, loadCustomers)
  const { data: contacts, error: contactsError } = useSWR(
    customerId ? `${customersUrl}/${encodeURIComponent(customerId)}/contacts` : null,
    loadContacts
  )
  const selectedCustomer = data?.items.find((item) => item.id === customerId)
  return (
    <Stack>
      <Title order={3}>客户状态与联系人列表</Title>
      {error && <Alert color="red">{t('customers.load_error')}</Alert>}
      {!data && !error && (
        <PendingRegion key={page} minHeight={144}><Skeleton animate={false} h={144} /></PendingRegion>
      )}
      {data && (data.items.length ? (
        <>
          <RecordList aria-label="客户记录">
            {data.items.map((customer) => (
              <RecordListItem key={customer.id}>
                <Stack gap={4} className={listClasses.name}>
                  <Text fw={600}>{customer.fullName}</Text>
                  {customer.shortName && <Text size="sm" c="dimmed">{customer.shortName}</Text>}
                </Stack>
                <Group className={listClasses.actions} gap="xs">
                  <CustomerStatus status={customer.registrationStatus} />
                  <Button
                    variant="subtle"
                    aria-expanded={customerId === customer.id}
                    onClick={() => setCustomerId((current) => current === customer.id ? null : customer.id)}
                  >查看联系人</Button>
                </Group>
              </RecordListItem>
            ))}
          </RecordList>
          <ListFooter total={data.total} page={page} onPageChange={(value) => { setPage(value); setCustomerId(null) }}>
            {t('customers.total', { count: data.total })}
          </ListFooter>
        </>
      ) : <Empty />)}
      {customerId && (
        <Stack>
          <Group>
            <Title order={4}>联系人</Title>
            {selectedCustomer && <CustomerStatus status={selectedCustomer.registrationStatus} showNormal />}
          </Group>
          {contactsError && <Alert color="red">联系人读取失败。</Alert>}
          {!contacts && !contactsError && (
            <PendingRegion key={customerId} minHeight={80}><Skeleton animate={false} h={80} /></PendingRegion>
          )}
          {contacts && (contacts.items.length ? (
            <RecordList aria-label="联系人记录">
              {contacts.items.map((contact) => (
                <RecordListItem key={contact.id}>
                  <Stack gap={4} className={listClasses.name}>
                    <Text fw={600}>{contact.name}</Text>
                    <Text size="sm">{contact.phones.join('、')}</Text>
                    {contact.notes && <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{contact.notes}</Text>}
                  </Stack>
                </RecordListItem>
              ))}
            </RecordList>
          ) : <Empty />)}
        </Stack>
      )}
    </Stack>
  )
}

export function FeedbackStatesPreview() {
  const { t } = useTranslation()
  const [state, setState] = useState<string | null>(null)
  return (
    <Stack>
      <Title order={3}>反馈状态演示</Title>
      <Group>
        <Button variant="default" onClick={() => setState('empty')}>查看空态</Button>
        <Button variant="default" onClick={() => setState('loading')}>查看加载中</Button>
        <Button variant="default" onClick={() => setState('error')}>查看加载失败</Button>
      </Group>
      {state === 'empty' && <Empty />}
      {state === 'loading' && <Group role="status"><Loader size="sm" /><Text>{t('customers.loading')}</Text></Group>}
      {state === 'error' && (
        <Alert color="red" role="alert">
          <Text>{t('customers.load_error')}</Text>
          <Button variant="default" onClick={() => setState('loading')}>{t('customers.retry')}</Button>
        </Alert>
      )}
      <Text c="dimmed" size="sm">这里切换的是演示状态，不会修改接口状态或业务数据。</Text>
    </Stack>
  )
}
