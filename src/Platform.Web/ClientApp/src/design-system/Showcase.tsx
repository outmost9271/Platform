import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  MantineProvider,
  Progress,
  Radio,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { MantineEmotionProvider, emotionTransform } from '@mantine/emotion'
import { ModalsProvider } from '@mantine/modals'
import { mdiChartLine, mdiFileCheckOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Fragment, useState, type ReactNode } from 'react'
import { DraggableModal, useModalDrag } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { CustomerStatus } from '@Features/customers/public/showcase'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { CalendarDay } from '@Shared/ui/CalendarDay'
import { DateField, MonthField, QuarterField, YearField } from '@Shared/ui/DateField'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { RowAction } from '@Shared/ui/RowAction'
import { NavigationTree } from '@Shared/ui/NavigationTree'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { FormActions } from '@Shared/ui/FormActions'
import { ListFooter } from '@Shared/ui/ListFooter'
import { DistributionRing, MetricLabel } from '@Shared/ui/MetricDisplay'
import metrics from '@Shared/ui/MetricDisplay.module.css'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RecordButton, RecordList, RecordListItem } from '@Shared/ui/RecordList'
import { BusinessTable, RecordDialog, TreeTableNode } from '@Shared/ui/BusinessTable'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RepeatedTextInputs } from '@Shared/ui/RepeatedTextInputs'
import { SearchInput } from '@Shared/ui/SearchInput'
import { TreeSelect } from '@Shared/ui/TreeSelect'
import { type UiTreeNode } from '@Shared/ui/treeModel'
import { appCssVariables, createAppTheme } from '@Shared/theme/ThemeDefinition'
import calendarClasses from '@Shared/styles/CalendarDay.module.css'
import geometry from '@Shared/styles/FieldGeometry.module.css'
import tableStyles from '@Shared/styles/Table.module.css'

const examples = [
  { value: 'alpha', label: '示例产品线 Alpha' },
  { value: 'beta', label: '示例产品线 Beta' },
  { value: 'long', label: '名称较长的示例产品线，用于检查完整换行、选项对齐和右侧对勾预留空间' },
]

import { TicketShowcase } from './TicketShowcase'

export const showcaseCases = {
  controls: '基础控件',
  selects: '下拉与选项',
  calendars: '日期与状态',
  lists: '列表与分页',
  forms: '表单与弹窗',
  feedback: '加载、空态与错误',
  tickets: '服务工单',
} as const

type ShowcaseCase = keyof typeof showcaseCases
const params = new URLSearchParams(window.location.search)
const requestedCase = params.get('case') ?? 'selects'
const activeCase = Object.hasOwn(showcaseCases, requestedCase) ? (requestedCase as ShowcaseCase) : 'selects'
const scheme = params.get('theme') === 'dark' ? 'dark' : 'light'
const custom = params.get('brand') === 'custom'
const customColor = params.get('color') ?? '#6655CC'
const update = (key: string, value: string) => {
  const next = new URLSearchParams(window.location.search)
  next.set(key, value)
  window.location.search = next.toString()
}

const categoryNodes: UiTreeNode[] = [
  { value: 'products', label: '产品分类', children: [
    { value: 'hardware', label: '硬件', children: [{ value: 'sensor', label: '传感器' }] },
    { value: 'software', label: '软件', children: [{ value: 'portal', label: '门户' }] },
  ] },
]

function TreeToolsSample() {
  const [value, setValue] = useState<string | null>('sensor')
  const [opened, setOpened] = useState(false)
  const [refreshed, setRefreshed] = useState(false)
  return <Stack>
    <Group align="end">
      <SearchInput label="搜索示例" />
      <AppSelect appearance="toolbar" label="筛选示例" data={examples} />
      <RefreshButton label="刷新示例" onClick={() => setRefreshed(true)} />
    </Group>
    {refreshed && <Text role="status">刷新完成</Text>}
    <Group><Button onClick={() => setOpened(true)}>打开分类设置</Button></Group>
    <DraggableModal title="分类设置" opened={opened} onClose={() => setOpened(false)}>
      <TreeSelect nodes={categoryNodes} label="分类" searchLabel="搜索分类" emptyLabel="暂无分类"
        noResultsLabel="没有匹配的分类" cancelLabel="取消" confirmLabel="确认"
        placeholder="请选择分类" clearOption={{ label: '不分类' }} value={value} onChange={setValue} />
    </DraggableModal>
  </Stack>
}

function FieldGeometrySample() {
  return <Stack gap="lg">
    <Stack gap="xs">
      <Title order={3}>工具栏字段</Title>
      <SimpleGrid cols={2}>
        <TextInput label="工具栏文本" classNames={{ input: geometry.toolbar }} />
        <SearchInput label="工具栏搜索" />
        <AppSelect appearance="toolbar" label="工具栏选项" data={examples} />
        <WorkDatePickerInput appearance="toolbar" label="工具栏日期" defaultValue="2026-12-08" clearable />
      </SimpleGrid>
    </Stack>
    <Stack gap="xs">
      <Title order={3}>表单字段</Title>
      <SimpleGrid cols={2}>
        <TextInput label="表单文本" error="请输入示例名称" />
        <SearchInput appearance="form" label="表单搜索" />
      </SimpleGrid>
    </Stack>
  </Stack>
}

function SelectSample() {
  const [value, setValue] = useState<string | null>('alpha')
  const [query, setQuery] = useState('')
  if (params.get('state') === 'tree') return <TreeToolsSample />
  if (params.get('state') === 'field-geometry') return <FieldGeometrySample />
  return (
    <div className="specimen-grid">
      <div className="specimen-stack">
        <Title order={3}>同一外观，不同表面</Title>
        <AppSelect label="表单选项" data={examples} value={value} onChange={setValue} />
        <AppSelect appearance="toolbar" label="工具栏筛选" clearable filterActive={Boolean(value)}
          data={examples} value={value} onChange={setValue} />
        <Text size="sm" c="dimmed">
          工具栏保留 40px 高度，已生效的筛选值加重显示。清空后与普通字段对比。
        </Text>
        <AppSelect
          label="长选项"
          data={examples}
          defaultValue="long"
          maxDropdownHeight={350}
          renderOption={({ option }) => (
            <Text size="sm" style={{ whiteSpace: 'normal' }}>
              {option.label}
            </Text>
          )}
        />
      </div>
      <div className="specimen-stack">
        <Title order={3}>交互状态</Title>
        <AppSelect
          label="搜索选项"
          searchable
          clearable
          data={examples.filter((item) => item.label.includes(query))}
          onSearchInput={setQuery}
          nothingFoundMessage="没有匹配的示例"
          placeholder="输入不存在的内容查看空结果"
        />
        <AppSelect label="校验失败" data={examples} error="请选择一个有效选项" placeholder="请选择" />
        <AppSelect label="权限禁用" data={examples} value="alpha" disabled />
        <AppSelect label="候选加载中" data={[]} rightSection={<Loader size="xs" />} placeholder="正在加载示例" />
      </div>
    </div>
  )
}

const sampleToday = '2026-12-11'

function DateFieldSample() {
  const [date, setDate] = useState<string | null>('2026-12-08')
  const [opened, setOpened] = useState(false)
  const limits = { minDate: '2026-12-01', maxDate: sampleToday, getDayAriaLabel: (day: string) => day }
  return (
    <Stack>
      <DateField {...limits} label="示例日期" surface="square" value={date} onChange={setDate} clearable
        getDayAppearance={(day) => ({ status: day === '2026-12-07' ? 'submitted' : undefined })} />
      <Text role="status">{date ?? '未选择'}</Text>
      <Group grow>
        <YearField label="示例年份" defaultValue="2026-01-01" />
        <QuarterField label="示例季度" defaultValue="2026-10-01" />
        <MonthField label="示例月份" defaultValue="2026-12-01" minDate="2026-02-01" maxDate="2027-11-01" />
      </Group>
      <Group><Button onClick={() => setOpened(true)}>打开日期弹窗</Button></Group>
      {/* This single-field dialog has no scrollable form; keep its local calendar outside the short body's clip. */}
      <DraggableModal title="日期演示" opened={opened} onClose={() => setOpened(false)}
        styles={{ content: { overflow: 'visible' }, body: { overflow: 'visible' } }}>
        <DateField {...limits} label="弹窗日期" defaultValue="2026-12-08" popoverProps={{ withinPortal: false }} />
      </DraggableModal>
    </Stack>
  )
}

function CalendarSample() {
  return params.get('state') === 'field' ? <DateFieldSample /> : <BusinessCalendarSample />
}

function BusinessCalendarSample() {
  const [date, setDate] = useState<string | null>('2026-12-07')
  return (
    <div className="specimen-grid">
      <div className="specimen-stack">
        <Title order={3}>服务工单</Title>
        <WorkDatePickerInput
          label="开始日期"
          maxDate={sampleToday}
          value={date}
          onChange={(value) => setDate(value as string | null)}
          defaultDate="2026-12-07"
        />
        <WorkDatePickerInput
          label="跟进日期"
          maxDate={sampleToday}
          defaultDate="2026-12-07"
          submittedDates={['2026-12-04', '2026-12-08']}
          submittedLabel={(day) => `${day}已有跟进记录`}
          excludeSubmittedDates
        />
        <WorkDatePickerInput label="禁用日期输入" value="2026-12-07" disabled />
        <Text size="sm" c="dimmed">
          开始日期和跟进日期不晚于示例中的今天；已有跟进的日期不可选。
        </Text>
      </div>
      <div className="specimen-stack">
        <Title order={3}>日期格状态</Title>
        <div className="specimen-calendar" aria-label="日期呈现状态">
          {(
            [
              { day: '2026-12-04', status: 'submitted' },
              { day: '2026-12-08' },
              { day: '2026-12-09', status: 'submitted', selected: true },
              { day: '2026-12-10', highlighted: true },
            ] as const
          ).map((item) => (
            <button
              key={item.day}
              type="button"
              className={`specimen-day ${calendarClasses.cell} ${calendarClasses.singleCell}`}
              data-selected={'selected' in item ? true : undefined}
              aria-label={`日期示例 ${item.day}`}
            >
              <CalendarDay
                day={item.day}
                status={'status' in item ? item.status : undefined}
                highlighted={'highlighted' in item}
              />
            </button>
          ))}
        </div>
        <Text size="sm" c="dimmed">
          依次展示已提交、普通、选中和今天高亮。示例日期固定，不读取设备当前时间。
        </Text>
      </div>
    </div>
  )
}

function RepeatedInputSample() {
  const [items, setItems] = useState([''])
  return (
    <RepeatedTextInputs
      label="示例别名" addLabel="添加别名" removeLabel="移除别名"
      count={items.length} maxItems={3} canRemove={items.length > 1}
      inputProps={(index) => ({
        label: `别名 ${index + 1}`, value: items[index],
        onChange: (event) => setItems(items.with(index, event.currentTarget.value)),
      })}
      onAdd={() => setItems([...items, ''])}
      onRemove={(index) => setItems(items.toSpliced(index, 1))}
    />
  )
}

function RowActionSample() {
  const modalProps = useModalDrag()
  const [editing, setEditing] = useState(false)
  const [result, setResult] = useState('尚未执行')
  const [count, setCount] = useState(0)
  return (
    <ModalsProvider modalProps={modalProps}>
      <Stack>
        <Group>
          <RowAction action="edit" label="编辑示例" onClick={() => setEditing(true)} />
          <ConfirmRowAction action="delete" label="删除示例" message="删除这条固定演示记录？"
            onConfirm={() => { setCount((value) => value + 1); setResult('已确认删除') }} />
          <RowAction action="reset" label="重置示例" appearance="compact" disabled onClick={() => {}} />
        </Group>
        <Text role="status">{result}（确认删除 {count} 次）</Text>
        <DraggableModal title="编辑示例" opened={editing} onClose={() => setEditing(false)}>
          <form onSubmit={(event) => {
            event.preventDefault()
            setResult('已保存')
            setEditing(false)
          }}>
            <Stack>
              <TextInput label="名称" defaultValue="虚拟记录" required />
              <RepeatedInputSample />
              <FormActions cancelLabel="取消" submitLabel="保存" onCancel={() => setEditing(false)} />
            </Stack>
          </form>
        </DraggableModal>
      </Stack>
    </ModalsProvider>
  )
}

function WorkspaceSample() {
  const [selected, setSelected] = useState('all')
  const [page, setPage] = useState(1)
  const [message, setMessage] = useState('尚未执行')
  const [error, setError] = useState(false)
  return (
    <SimpleGrid cols={2}>
      <NavigationTree nodes={categoryNodes} selectedId={selected} onSelect={setSelected}
        title="目录侧栏" searchLabel="搜索目录" emptyLabel="暂无目录" noResultsLabel="未找到目录"
        expandLabel="展开节点" collapseLabel="折叠节点" featuredNode="products"
        quickItems={[{ value: 'all', label: '全部目录' }]}
        renderNodeActions={(value) => <RowAction action="edit" appearance="compact" label={`编辑 ${value}`}
          onClick={() => setMessage(`已编辑 ${value}`)} />} />
      <Stack>
        <Text role="status">{message}</Text>
        <form onSubmit={(event) => { event.preventDefault(); setMessage('意外提交') }}>
          <WorkspaceToolbar actions={<Button type="button" className={geometry.toolbar} onClick={() => setError(true)}>模拟刷新失败</Button>}>
            <Text role="status">当前范围：{selected}</Text>
          </WorkspaceToolbar>
          {error && <RetryNotice retryLabel="重试示例" onRetry={() => { setMessage('已重试'); setError(false) }}>
            刷新失败，已保留原记录
          </RetryNotice>}
        </form>
        <RecordList aria-label="原记录"><RecordListItem>第 {page} 页的记录</RecordListItem></RecordList>
        <ListFooter appearance="compact" total={6} pageSize={3} page={page} onPageChange={setPage}>共 6 项</ListFooter>
        <Empty appearance="compact" description="暂无补充说明" />
      </Stack>
    </SimpleGrid>
  )
}

function TreeTableSample() {
  const [open, setOpen] = useState<Record<string, boolean>>({ products: true, hardware: true })
  const [message, setMessage] = useState('')
  const detail = params.get('detail')
  if (detail) {
    const back = new URLSearchParams(params)
    back.delete('detail')
    return <Stack><Title order={3}>分类详情：{detail}</Title><a href={`?${back}`}>返回分类表</a></Stack>
  }

  const rows = (nodes: UiTreeNode[], depth: number): ReactNode => nodes.map(({ value, label, children }) => {
    const expanded = children?.length ? !!open[value] : undefined
    const target = new URLSearchParams(params)
    target.set('detail', label)
    return <Fragment key={value}>
      <Table.Tr>
        <Table.Td>
          <TreeTableNode depth={depth} expanded={expanded} toggleLabel={`${expanded ? '收起' : '展开'}${label}`}
            onToggle={() => setOpen({ ...open, [value]: !expanded })}
            action={children && <ActionIcon type="button" variant="subtle" aria-label={`在${label}下新增分类`}
              onClick={() => setMessage(`新增下级示例：上级为${label}`)}>
              <Icon path={mdiPlus} size={0.85} aria-hidden="true" />
            </ActionIcon>}>
            {value === 'sensor' ? label : <a className={tableStyles.trigger} href={`?${target}`}>{label}</a>}
            {value === 'hardware' && <Badge>常用</Badge>}
          </TreeTableNode>
        </Table.Td>
        <Table.Td>{children?.length ?? 0}</Table.Td>
      </Table.Tr>
      {expanded && children && rows(children, depth + 1)}
    </Fragment>
  })

  return <Stack>
    <Title order={3}>树形数据表格</Title>
    <BusinessTable variant="tree" aria-label="分类目录">
      <Table.Thead><Table.Tr><Table.Th scope="col">分类</Table.Th><Table.Th scope="col">直属下级数</Table.Th></Table.Tr></Table.Thead>
      <Table.Tbody>{rows(categoryNodes, 0)}</Table.Tbody>
    </BusinessTable>
    <Text role="status">{message}</Text>
  </Stack>
}

const exampleCustomers = [
  { name: '示例客户 Alpha', status: 'normal', notes: '列表与详情使用相同的正常状态徽标。' },
  { name: '名称较长的示例客户，用于检查文本换行与整行点击范围', status: 'abnormal', notes: '独立描述可以有多行。\n详情保留原有换行。' },
  { name: '示例客户 Gamma', status: 'revoked', notes: '登记状态已吊销。' },
] as const

function MetricSample() {
  return <Stack>
    <Title order={3}>指标摘要与分布</Title>
    <SimpleGrid cols={2} p="lg" className={metrics.strip}>
      <Stack gap="xs"><MetricLabel icon={mdiChartLine}>商机金额（万元）</MetricLabel>
        <Text size="xl" className={metrics.value}>126.50</Text></Stack>
      <Stack gap="xs"><MetricLabel icon={mdiFileCheckOutline}>生效报价（万元）</MetricLabel>
        <Text size="xl" className={metrics.value}>—</Text></Stack>
    </SimpleGrid>
    <Group gap="xl">
      <DistributionRing label="示例记录" value="12" sections={[
        { value: 75, color: 'var(--app-measure)' }, { value: 25, color: 'var(--app-measure-secondary)' },
      ]} />
      <Stack gap="sm">
        <span className={metrics.legend}><i style={{ background: 'var(--app-measure)' }} />已完成 9</span>
        <span className={metrics.legend}><i style={{ background: 'var(--app-measure-secondary)' }} />进行中 3</span>
      </Stack>
      <DistributionRing label="无记录" value="0" sections={[]} />
    </Group>
  </Stack>
}

function ListSample() {
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<typeof exampleCustomers[number]>()
  if (params.get('state') === 'metrics') return <MetricSample />
  if (params.get('state') === 'actions') return <RowActionSample />
  if (params.get('state') === 'workspace') return <WorkspaceSample />
  if (params.get('state') === 'tree') return <TreeTableSample />
  return (
    <Stack>
      <Title order={3}>普通展示型</Title>
      <BusinessTable aria-label="示例联系人">
        <Table.Thead><Table.Tr><Table.Th scope="col">联系人</Table.Th><Table.Th scope="col">电话</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody><Table.Tr><Table.Td>示例联系人</Table.Td><Table.Td>000-00000000</Table.Td></Table.Tr></Table.Tbody>
      </BusinessTable>
      <Title order={3}>整行点击型</Title>
      <RecordList variant="clickable" aria-label="虚拟业务列表">
        {exampleCustomers.map((item) => <li key={item.name}>
          <RecordButton onClick={() => setSelected(item)}>
            <span><span data-record-title>{item.name}</span> <CustomerStatus status={item.status} /></span>
          </RecordButton>
        </li>)}
      </RecordList>
      {selected && <RecordDialog title={selected.name} onClose={() => setSelected(undefined)}
        fields={[{ label: '登记状态', value: <CustomerStatus status={selected.status} /> }, { label: '备注', value: selected.notes }]}
        actions={<Button onClick={() => update('state', 'actions')}>查看操作示例</Button>} />}
      <ListFooter total={61} page={page} onPageChange={setPage}>
        共61项示例，第{page}页
      </ListFooter>
      <Title order={3}>指标统计型</Title>
      <BusinessTable variant="metrics" aria-label="示例完成率">
        <Table.Thead><Table.Tr>
          <Table.Th scope="col">指标</Table.Th><Table.Th scope="col" ta="end">完成 / 目标</Table.Th><Table.Th scope="col">完成率</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody><Table.Tr>
          <Table.Td>项目推进</Table.Td><Table.Td ta="end">3 / 4</Table.Td>
          <Table.Td><Group wrap="nowrap"><Progress aria-label="项目推进" value={75} flex={1} />75%</Group></Table.Td>
        </Table.Tr></Table.Tbody>
      </BusinessTable>
    </Stack>
  )
}

function FormSample() {
  const [mode, setMode] = useState<string | null>(params.get('state') ?? 'normal')
  const [opened, setOpened] = useState(false)
  const [name, setName] = useState('示例客户 Alpha')
  const [message, setMessage] = useState('')
  const saving = mode === 'saving'
  const fields = (
    <Stack inert={saving || undefined}>
      {mode === 'error' && (
        <Alert color="red" role="alert">
          保存失败，保留已填写内容，可继续修改。
        </Alert>
      )}
      <TextInput label="示例名称" required value={name} onChange={(event) => setName(event.currentTarget.value)} />
      <AppSelect label="示例类别" data={examples} defaultValue="alpha" />
      <WorkDatePickerInput inDialog label="弹窗表单日期" defaultDate="2026-12-07" defaultValue="2026-12-07" />
      <Textarea label="说明" defaultValue="固定虚拟数据，不会请求真实接口。" minRows={2} />
      <FormActions
        onCancel={() => {
          setOpened(false)
          setMessage('已取消示例操作')
        }}
        saving={saving}
        cancelLabel="取消"
        secondaryAction={mode === 'continue' && <Button type="button" variant="light" onClick={() => {
          setName('')
          setMessage('示例已保存，可继续录入，未发送请求')
        }}>保存并继续</Button>}
        submitLabel="保存示例"
      />
    </Stack>
  )
  return (
    <div className="specimen-grid">
      <div className="specimen-stack">
        <Title order={3}>表单布局与状态</Title>
        <AppSelect
          label="表单状态"
          value={mode}
          onChange={setMode}
          data={[
            { value: 'normal', label: '普通' },
            { value: 'error', label: '失败后保留输入' },
            { value: 'saving', label: '提交中，不闪灰' },
            { value: 'continue', label: '连续录入' },
          ]}
        />
        <Button onClick={() => setOpened(true)} disabled={saving}>
          打开表单弹窗
        </Button>
        <Text size="sm" c="dimmed">
          只演示生产组件。关闭限制和保存结果仍由业务拥有，不合并独立授权或二次确认流程。
        </Text>
      </div>
      <form
        aria-label="示例表单"
        aria-busy={saving}
        onSubmit={(event) => {
          event.preventDefault()
          setMessage('示例保存完成，未发送请求')
        }}
      >
        {!opened && fields}
        {message && (
          <Text role="status" mt="sm">
            {message}
          </Text>
        )}
      </form>
      <DraggableModal appearance="form" title="示例表单弹窗" opened={opened} size="lg" busy={saving} onClose={() => setOpened(false)}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            setOpened(false)
            setMessage('示例保存完成，未发送请求')
          }}
        >
          {opened && fields}
        </form>
      </DraggableModal>
    </div>
  )
}

function ReadStateSample() {
  const [state, setState] = useState<'pending' | 'empty' | 'refreshing'>('pending')
  const pending = state === 'pending'
  return (
    <Stack>
      <Group>
        <Button onClick={() => setState('pending')}>模拟首载</Button>
        <Button onClick={() => setState('empty')}>确认零条</Button>
        <Button disabled={pending} onClick={() => setState('refreshing')}>复核空结果</Button>
      </Group>
      <div aria-busy={state !== 'empty'}>
        {pending ? (
          <PendingRegion minHeight={120}><Loader size="sm" /></PendingRegion>
        ) : (
          <Empty description="暂无示例记录" />
        )}
      </div>
      <ListFooter pending={pending} total={0} page={1} onPageChange={() => {}}>共 0 项</ListFooter>
    </Stack>
  )
}

function FeedbackSample() {
  if (params.get('state') === 'read') return <ReadStateSample />
  return (
    <div className="specimen-grid">
      <div className="specimen-stack">
        <Title order={3}>普通列表空态</Title>
        <Empty description="暂无示例记录" />
        <Text size="sm" c="dimmed">
          空态不是加载失败或未登录。客户区域填充空态、后台紧凑空态仍保留各自设计。
        </Text>
      </div>
      <div className="specimen-stack">
        <Title order={3}>加载与失败</Title>
        <Group role="status">
          <Loader size="sm" />
          <Text>正在加载示例</Text>
        </Group>
        <Alert color="red" title="示例加载失败">
          <Stack gap="xs">
            <Text size="sm">当前区域可重试，不覆盖页面导航。</Text>
            <Button variant="default" onClick={() => {}}>
              重试示例
            </Button>
          </Stack>
        </Alert>
        <Text c="dimmed" size="sm">
          这是紧凑提示，不能一律替换为大图标空态。
        </Text>
      </div>
    </div>
  )
}

const members = ['林悦', '陈川', '赵安', '许文']

/** A single working form for comparing the actual controls in both themes. */
export function ControlsSample() {
  const [opened, setOpened] = useState(false)
  const [reset, setReset] = useState(0)
  const [saved, setSaved] = useState(false)
  return <Stack gap="lg" maw={840}>
    <Group justify="space-between">
      <Title order={2} size="xl">任务安排</Title>
      <Badge size="lg">{saved ? '已确认' : '草稿'}</Badge>
    </Group>
    <Stack gap="lg" key={reset} onChange={() => setSaved(false)}>
      <SimpleGrid cols={2} spacing="lg">
        <TextInput label="任务名称" defaultValue="确认交付计划" />
        <DateField label="计划日期" defaultValue="2026-06-22" valueFormat="YYYY年M月D日" clearable />
        <AppSelect label="负责人" data={members} defaultValue={members[0]} searchable clearable />
        <AppMultiSelect label="协作人" data={members} defaultValue={members.slice(1, 3)} searchable clearable />
      </SimpleGrid>
      <Group justify="space-between">
        <SegmentedControl aria-label="优先级" data={['普通', '重要', '紧急']} defaultValue="普通" />
        <Radio.Group aria-label="交付形式" defaultValue="remote">
          <Group><Radio label="远程" value="remote" /><Radio label="现场" value="site" /></Group>
        </Radio.Group>
        <Checkbox label="需要复核" defaultChecked />
        <Switch label="到期提醒" defaultChecked />
      </Group>
      <Textarea label="说明" placeholder="补充交付范围或注意事项" rows={3} />
    </Stack>
    <Group justify="space-between">
      <Text role="status" size="sm" c="dimmed">{saved ? '已在示例中确认，不会写入业务数据。' : '仅用于预览控件。'}</Text>
      <Group gap="sm">
        <Button variant="default" onClick={() => { setReset(reset + 1); setSaved(false) }}>重置</Button>
        <Button variant="light" disabled>发送通知</Button>
        <Button onClick={() => setOpened(true)}>确认安排</Button>
      </Group>
    </Group>
    <DraggableModal opened={opened} onClose={() => setOpened(false)} title="确认安排" size="sm">
      <Text size="sm">此操作只更新示例状态，不会发送通知。</Text>
      <FormActions cancelLabel="取消" submitLabel="确认" onCancel={() => setOpened(false)}
        onSubmitClick={() => { setOpened(false); setSaved(true) }} />
    </DraggableModal>
  </Stack>
}

const samples = {
  controls: ControlsSample,
  selects: SelectSample,
  calendars: CalendarSample,
  lists: ListSample,
  forms: FormSample,
  feedback: FeedbackSample,
  tickets: () => <TicketShowcase state={new URLSearchParams(location.search).get('state') ?? 'list'} />,
}

export function Showcase() {
  const Sample = samples[activeCase]
  return (
    <MantineProvider
      theme={createAppTheme(custom ? customColor : null)}
      cssVariablesResolver={appCssVariables}
      forceColorScheme={scheme}
      stylesTransform={emotionTransform}
    >
      <MantineEmotionProvider>
        <DatesProvider settings={{ locale: 'zh' }}>
          <main className="showcase" data-field-surface="page" data-testid="showcase-ready">
            <header className="showcase-header">
              <Title order={1}>YIIXCRM 组件设计展示</Title>
              <Text c="dimmed" size="sm">
                候选设计基线：明确差异保留，遗漏统一修正。以下仅使用固定虚拟数据，不连接业务接口。
              </Text>
              <Group align="end">
                <AppSelect
                  label="日夜主题"
                  value={scheme}
                  data={[
                    { value: 'light', label: '日间' },
                    { value: 'dark', label: '夜间' },
                  ]}
                  onChange={(value) => update('theme', value ?? 'light')}
                />
                <AppSelect
                  label="品牌色"
                  value={custom ? 'custom' : 'default'}
                  data={[
                    { value: 'default', label: '默认品牌' },
                    { value: 'custom', label: '紫色品牌' },
                  ]}
                  onChange={(value) => update('brand', value ?? 'default')}
                />
              </Group>
              <nav className="showcase-navigation" aria-label="组件分类">
                {Object.entries(showcaseCases).filter(([key]) => key !== 'tickets' || activeCase === 'tickets').map(([key, label]) => {
                  const next = new URLSearchParams(window.location.search)
                  next.set('case', key)
                  return (
                    <Button
                      key={key}
                      component="a"
                      href={`?${next}`}
                      variant={key === activeCase ? 'filled' : 'subtle'}
                      aria-current={key === activeCase ? 'page' : undefined}
                    >
                      {label}
                    </Button>
                  )
                })}
              </nav>
            </header>
            <section className="specimen" data-testid="specimen" aria-label={showcaseCases[activeCase]}>
              <Sample />
            </section>
          </main>
        </DatesProvider>
      </MantineEmotionProvider>
    </MantineProvider>
  )
}
