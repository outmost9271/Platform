import { Alert, Button, Group, MantineProvider, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { MantineEmotionProvider, emotionTransform } from '@mantine/emotion'
import { useForm } from '@mantine/form'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { RemoteChoiceSelect, type FollowUpDates, loadTickets, ticketsUrl, getTicketToday } from '@Features/serviceTickets/public/showcase'
import { AppSelect } from '@Shared/ui/AppSelect'
import { MonthField } from '@Shared/ui/DateField'
import { DateRangeDialog, DateRangeTrigger } from '@Shared/ui/DateRangeField'
import { FormActions } from '@Shared/ui/FormActions'
import { loadModule } from '@Shared/api/moduleApi'
import { useCustomTheme } from '@App/theme/ThemeOverride'
import { appCssVariables, createAppTheme } from '@Shared/theme/ThemeDefinition'
import { CalendarStatesPreview, CustomerRecordsPreview, FeedbackStatesPreview, SelectStatesPreview } from './LiveShowcaseExamples'
import { ControlsSample, showcaseCases } from './Showcase'
import { TicketShowcase } from './TicketShowcase'

function SelectPreview() {
  const { t } = useTranslation()
  const [customer, setCustomer] = useState<string | null>(null)
  const [contact, setContact] = useState<string | null>(null)
  return (
    <Stack gap="xl">
      <div className="specimen-grid">
        <RemoteChoiceSelect
          url={`${ticketsUrl}/options/customers`}
          label={t('serviceTickets.customer')}
          value={customer}
          onChange={(value) => {
            setCustomer(value)
            setContact(null)
          }}
          required
        />
        <RemoteChoiceSelect
          url={customer ? `${ticketsUrl}/options/contacts?${new URLSearchParams({ customerId: customer })}` : null}
          label={t('serviceTickets.contact')}
          value={contact}
          onChange={setContact}
          contacts
        />
      </div>
      <SelectStatesPreview />
    </Stack>
  )
}

function TicketDatesPreview() {
  const { t } = useTranslation()
  const today = getTicketToday()
  const [start, setStart] = useState<string | null>(today)
  const [followUp, setFollowUp] = useState<string | null>(today)
  const [ticket, setTicket] = useState<string | null>(null)
  const { data, error, isLoading } = useSWR(ticketsUrl, loadTickets)
  const { data: dateResult, error: datesError } = useSWR(
    ticket ? `${ticketsUrl}/${encodeURIComponent(ticket)}/follow-ups/dates` : null,
    loadModule<FollowUpDates>
  )
  const dates = dateResult?.items.map(({ date }) => date)
  return (
    <Stack>
      <Title order={3}>服务工单</Title>
      <WorkDatePickerInput inDialog label={t('serviceTickets.start_date')} required value={start} onChange={setStart} maxDate={today} />
      <AppSelect
        label="用于读取跟进日期的工单"
        data={(data?.items ?? []).map((item) => ({ value: item.id, label: `${item.displayNumber} · ${item.customerName}` }))}
        disabled={!data?.items.length}
        placeholder={isLoading ? '正在读取工单' : '没有可选工单'}
        error={error ? t('customers.load_error') : undefined}
        value={ticket}
        onChange={(id) => {
          setTicket(id)
          setFollowUp(today)
        }}
      />
      <WorkDatePickerInput
        label={t('serviceTickets.follow_up_date')}
        required
        value={followUp}
        onChange={setFollowUp}
        maxDate={today}
        submittedDates={dates}
        submittedLabel={(day) => t('serviceTickets.has_follow_up', { date: day })}
        excludeSubmittedDates
        error={datesError ? t('customers.load_error') : followUp && dates?.includes(followUp) ? t('serviceTickets.duplicate_date') : undefined}
      />
      <WorkDatePickerInput label="禁用日期输入" value={today} disabled />
      <Text size="sm" c="dimmed">选中工单后，日历会标记并禁用它已有跟进的日期。</Text>
    </Stack>
  )
}

function DatesPreview() {
  const [range, setRange] = useState({ from: '', to: '' })
  const [editing, setEditing] = useState(false)
  return (
    <div className="specimen-grid">
      <TicketDatesPreview />
      <Stack>
        <CalendarStatesPreview />
        <Title order={3}>月份日历</Title>
        <MonthField label="选择月份" placeholder="请选择月份" clearable />
        <DateRangeTrigger label="时间范围" value={range} onClick={() => setEditing(true)} />
        {editing && <DateRangeDialog label="时间范围" value={range} onChange={setRange} onClose={() => setEditing(false)} />}
      </Stack>
    </div>
  )
}

function FormPreview() {
  const { t } = useTranslation()
  const form = useForm({
    initialValues: { title: '', notes: '' },
    validate: { title: (value) => value.trim() ? null : '请输入示例标题' },
  })
  const [opened, setOpened] = useState(false)
  const [dateOpened, setDateOpened] = useState(false)
  const [state, setState] = useState('normal')
  const [validated, setValidated] = useState(false)
  const saving = state === 'saving'
  const fields = (
    <form aria-label="通用表单演示" aria-busy={saving} onSubmit={form.onSubmit(() => {
      if (saving || state === 'error') return
      setValidated(true)
      setOpened(false)
    })}>
      <Stack>
        <Stack inert={saving || undefined}>
          {state === 'error' && <Alert color="red" role="alert">保存失败，保留已填写内容，可继续修改。</Alert>}
          <TextInput label="示例标题" withAsterisk {...form.getInputProps('title')} />
          <Textarea label="示例备注" rows={3} {...form.getInputProps('notes')} />
          <FormActions
            onCancel={() => { if (opened) setOpened(false); else form.reset() }}
            cancelLabel={t('common.modal.cancel')}
            submitLabel={t('customers.save')}
            saving={saving}
          />
        </Stack>
        {state !== 'normal' && <Button variant="subtle" onClick={() => setState('normal')}>恢复普通状态</Button>}
      </Stack>
    </form>
  )
  return (
    <Stack align="start">
      <AppSelect
        label="表单演示状态"
        value={state}
        onChange={(value) => setState(value ?? 'normal')}
        data={[
          { value: 'normal', label: '普通' },
          { value: 'error', label: '保存失败' },
          { value: 'saving', label: '保存中' },
        ]}
      />
      <Group>
        <Button onClick={() => { form.reset(); setValidated(false); setOpened(true) }}>打开演示表单</Button>
        <Button variant="default" onClick={() => setDateOpened(true)}>打开表单弹窗</Button>
      </Group>
      {validated && <Text role="status">表单校验通过，未保存业务数据。</Text>}
      {!opened && fields}
      <DraggableModal
        appearance="form"
        title="通用表单演示"
        opened={opened}
        onClose={() => { if (!saving) setOpened(false) }}
        size="lg"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        {opened && fields}
      </DraggableModal>
      <DraggableModal title="表单日期浮层" opened={dateOpened} onClose={() => setDateOpened(false)} size="lg">
        <WorkDatePickerInput inDialog label="弹窗表单日期" maxDate={getTicketToday()} defaultValue={getTicketToday()} />
      </DraggableModal>
    </Stack>
  )
}

const previews = {
  controls: ControlsSample,
  selects: SelectPreview,
  calendars: DatesPreview,
  lists: CustomerRecordsPreview,
  forms: FormPreview,
  feedback: FeedbackStatesPreview,
  tickets: () => <TicketShowcase state={new URLSearchParams(location.search).get('state') ?? 'list'} />,
}
const categories = Object.keys(previews) as (keyof typeof previews)[]

export function LiveShowcase() {
  const { theme } = useCustomTheme()
  const params = new URLSearchParams(window.location.search)
  const category = categories.find((key) => key === params.get('case')) ?? 'selects'
  const scheme = params.get('theme')
  const brand = params.get('brand')
  const Preview = previews[category]
  const updateOption = (key: string, value: string | null) => {
    if (!value || value === 'business') params.delete(key)
    else params.set(key, value)
    window.location.search = params.toString()
  }
  return (
    <MantineProvider
      theme={brand === 'custom' ? createAppTheme('#6655CC') : brand === 'default' ? createAppTheme() : theme}
      cssVariablesResolver={appCssVariables}
      forceColorScheme={scheme === 'light' || scheme === 'dark' ? scheme : undefined}
      defaultColorScheme="light"
      deduplicateInlineStyles
      stylesTransform={emotionTransform}
    >
      <MantineEmotionProvider>
        <DatesProvider settings={{ locale: 'zh' }}>
          <main className="showcase" data-field-surface="page" data-testid="showcase-ready">
            <header className="showcase-header">
              <Title order={1}>YIIXCRM 组件设计展示</Title>
              <Group gap="sm">
                <Text size="sm" c="dimmed">部分示例读取实时数据，操作不会修改业务记录。</Text>
                <Button component="a" href="/account/login" variant="light" size="compact-sm">登录业务账号</Button>
              </Group>
              <Group align="end">
                <AppSelect label="日夜主题" value={scheme ?? 'business'} onChange={(value) => updateOption('theme', value)} data={[
                  { value: 'business', label: '跟随业务' }, { value: 'light', label: '日间' }, { value: 'dark', label: '夜间' },
                ]} />
                <AppSelect label="品牌色" value={brand ?? 'business'} onChange={(value) => updateOption('brand', value)} data={[
                  { value: 'business', label: '跟随业务' }, { value: 'default', label: '默认品牌' }, { value: 'custom', label: '紫色品牌' },
                ]} />
              </Group>
              <nav className="showcase-navigation" aria-label="组件分类">
                {categories.map((key) => (
                  <Button key={key} component="a" href={`?${new URLSearchParams({ ...Object.fromEntries(params), case: key })}`} variant={key === category ? 'filled' : 'subtle'} aria-current={key === category ? 'page' : undefined}>
                    {showcaseCases[key]}
                  </Button>
                ))}
              </nav>
            </header>
            <section className="specimen" aria-label={showcaseCases[category]}><Preview /></section>
          </main>
        </DatesProvider>
      </MantineEmotionProvider>
    </MantineProvider>
  )
}
