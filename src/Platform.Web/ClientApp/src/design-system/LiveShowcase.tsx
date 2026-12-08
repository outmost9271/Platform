import { Alert, Button, Group, MantineProvider, Stack, Text, Title } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { MantineEmotionProvider, emotionTransform } from '@mantine/emotion'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'
import api from '@Api'
import { DraggableModal } from '@Components/DraggableModal'
import { Empty } from '@Components/Empty'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { ProductLineFields, useProductLineForm } from '@Components/productLines/ProductLineFields'
import { loadProductLines, productLinesUrl } from '@Components/productLines/productLinesApi'
import { DailyReportPicker } from '@Components/reports/DailyReportPicker'
import { WeeklyReportPicker } from '@Components/reports/WeeklyReportPicker'
import type { ReportEntry } from '@Components/reports/reportsApi'
import type { ReportCalendar } from '@Components/reports/reportGuidance'
import { useReportWorkspace } from '@Components/reports/useReportWorkspace'
import { RemoteChoiceSelect } from '@Components/serviceTickets/RemoteChoiceSelect'
import { type FollowUpDates, loadTickets, ticketsUrl } from '@Components/serviceTickets/serviceTicketsApi'
import { getTicketToday } from '@Components/serviceTickets/ticketDates'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList, RecordListItem } from '@Components/ui/RecordList'
import listClasses from '@Styles/RecordList.module.css'
import { loadModule } from '@Utils/ModuleApi'
import { useCustomTheme } from '@Utils/ThemeOverride'
import { appCssVariables, createAppTheme } from '@Utils/ThemeDefinition'
import { CalendarStatesPreview, CustomerRecordsPreview, FeedbackStatesPreview, SelectStatesPreview } from './LiveShowcaseExamples'
import { showcaseCases } from './Showcase'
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

function ReportPickers({ today, calendar, hour, reports, onYear }: {
  today: string
  calendar?: ReportCalendar
  hour: number
  reports: readonly ReportEntry[]
  onYear: (year: number) => void
}) {
  const [daily, setDaily] = useState(today)
  const [weekly, setWeekly] = useState(today)
  const data = { today, calendar, reports, hour, onCalendarYearChange: onYear }
  return (
    <>
      <DailyReportPicker {...data} label="选择日报日期" date={daily <= today ? daily : today} onChange={setDaily} />
      <WeeklyReportPicker {...data} label="周报周期" date={weekly <= today ? weekly : today} disabled={false} inDialog={false} onChange={setWeekly} />
    </>
  )
}

function DatesPreview() {
  const { data: user, error: sessionError } = api.account.useAccountProfile({ shouldRetryOnError: false })
  const userId = sessionError ? null : (user?.userId ?? null)
  const [year, setYear] = useState<number>()
  const { workspace, calendar, clock, error } = useReportWorkspace(userId, Boolean(user || sessionError), year)
  return (
    <div className="specimen-grid">
      <TicketDatesPreview />
      <Stack>
        <Title order={3}>日报与周报</Title>
        {workspace?.today ? (
          <ReportPickers
            key={userId ?? 'guest'}
            today={workspace.today}
            calendar={calendar}
            hour={clock?.hour ?? 0}
            reports={workspace.reports.filter((report) => report.author.id === userId)}
            onYear={setYear}
          />
        ) : <Text role={error ? 'alert' : 'status'}>{error ? '汇报日期加载失败' : '正在读取业务日期'}</Text>}
        <Text size="sm" c="dimmed">工作日历和提交状态来自业务接口；登录后可查看当前账号的记录。</Text>
        <CalendarStatesPreview today={workspace?.today ?? getTicketToday()} />
      </Stack>
    </div>
  )
}

function ProductDataPreview({ list = false }: { list?: boolean }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const { data, error, isLoading, mutate } = useSWR(`${productLinesUrl}?page=${page}`, loadProductLines)
  return (
    <Stack>
      {isLoading && !data && <Text c="dimmed" role="status">{t('customers.loading')}</Text>}
      {error && (
        <Alert color="red" role="alert">
          <Text>{t('customers.load_error')}</Text>
          <Button variant="default" onClick={() => void mutate().catch(() => undefined)}>{t('customers.retry')}</Button>
        </Alert>
      )}
      {data?.items.length === 0 && <Empty />}
      {data && list && (
        <>
          {data.items.length > 0 && (
            <RecordList aria-label={t('productLines.title')}>
              {data.items.map((item) => (
                <RecordListItem key={item.id}>
                  <Stack gap={4} className={listClasses.name}>
                    <Text fw={600}>{item.name}</Text>
                    {item.description && <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>{item.description}</Text>}
                  </Stack>
                </RecordListItem>
              ))}
            </RecordList>
          )}
          <ListFooter total={data.total} page={page} onPageChange={setPage}>{t('productLines.total', { count: data.total })}</ListFooter>
        </>
      )}
      {data && !list && data.items.length > 0 && <Text size="sm" c="dimmed">接口已返回记录，当前没有加载、空态或错误提示。</Text>}
    </Stack>
  )
}

function FormPreview() {
  const { t } = useTranslation()
  const form = useProductLineForm()
  const [opened, setOpened] = useState(false)
  const [dateOpened, setDateOpened] = useState(false)
  const [state, setState] = useState('normal')
  const [validated, setValidated] = useState(false)
  const saving = state === 'saving'
  const fields = (
    <form aria-label="产品线表单演示" aria-busy={saving} onSubmit={form.onSubmit(() => {
      if (saving || state === 'error') return
      setValidated(true)
      setOpened(false)
    })}>
      <Stack>
        <Stack inert={saving || undefined}>
          {state === 'error' && <Alert color="red" role="alert">保存失败，保留已填写内容，可继续修改。</Alert>}
          <ProductLineFields form={form} />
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
        <Button onClick={() => { form.reset(); setValidated(false); setOpened(true) }}>{t('productLines.add')}</Button>
        <Button variant="default" onClick={() => setDateOpened(true)}>打开表单弹窗</Button>
      </Group>
      {validated && <Text role="status">表单校验通过，未保存业务数据。</Text>}
      {!opened && fields}
      <DraggableModal
        appearance="form"
        title={t('productLines.add')}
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
  selects: SelectPreview,
  calendars: DatesPreview,
  lists: () => <Stack gap="xl"><ProductDataPreview list /><CustomerRecordsPreview /></Stack>,
  forms: FormPreview,
  feedback: () => <Stack gap="xl"><ProductDataPreview /><FeedbackStatesPreview /></Stack>,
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
              <Text size="sm" c="dimmed">只展示业务组件，读取实时数据；操作仅在展示页生效，不会修改业务记录。<a href="/account/login">登录业务账号</a></Text>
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
