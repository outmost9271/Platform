import { Button, Group, Input, Pill, SegmentedControl, SimpleGrid, Stack, Text, TextInput } from '@mantine/core'
import { mdiChartBoxOutline, mdiFilterVariant, mdiFormatListBulleted, mdiPlus, mdiViewColumnOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useRef, useState, type ReactNode } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { getBusinessToday } from '@Shared/utils/businessDate'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import type { ProjectMetadata } from '../api/projectApi'
import {
  emptyFilters, filterErrors, projectPeriods, selectionKeys, type ProjectDate, type ProjectFilters, type Selection,
} from '../model/projectFilters'
import { useProjectLabels } from '../model/projectLabels'
import { projectChoices } from '../model/workflow'

export type PortfolioView = 'list' | 'board' | 'grouped'

interface Props {
  meta: ProjectMetadata
  steps: string[]
  results: Record<string, string>
  filters: ProjectFilters
  apply: (next: ProjectFilters) => void
  filtered: boolean
  total?: number
  reset: () => void
  create: () => void
  view: PortfolioView
  switchView: (view: PortfolioView) => void
  search: ReactNode
  refresh: ReactNode
}

function options(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }))
}

function useFilterFields({ steps, results, meta }: Pick<Props, 'steps' | 'results' | 'meta'>) {
  const text = useBilingualText()
  const { statuses, types } = useProjectLabels()
  const dates: Record<ProjectDate, string> = {
    expectedSigningDate: text('预签时间', 'Expected signing'), createdAt: text('建档时间', 'Created'),
    updatedAt: text('最近更新', 'Last updated'), completedDate: text('完结日期', 'Closed'),
  }
  const fields = {
    ownerId: { label: text('负责销售', 'Sales owner'), data: projectChoices(meta.users, [], '').data },
    stage: { label: text('项目阶段', 'Stage'), data: steps.slice(1).map((label, index) => ({ label, value: String(index + 1) })) },
    projectType: { label: text('项目类型', 'Project type'), data: options(types) },
    projectStatus: { label: text('项目状态 / 风险', 'Status / risk'), data: options(statuses) },
    result: { label: text('项目结果', 'Outcome'), data: options(results) },
  }
  return { fields, dates }
}

function FilterDialog({ filters, fields, dates, userId, apply, close }: ReturnType<typeof useFilterFields> & {
  filters: ProjectFilters; userId: string; apply: Props['apply']; close: () => void
}) {
  const text = useBilingualText()
  const [draft, setDraft] = useState(filters)
  const [attempted, setAttempted] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const errors = attempted ? filterErrors(draft, text) : {}
  const update = (patch: Partial<ProjectFilters>) => setDraft(current => ({ ...current, ...patch }))
  const periods = projectPeriods(getBusinessToday())
  const names = { week: text('本周', 'This week'), month: text('本月', 'This month'), nextMonth: text('下月', 'Next month'),
    quarter: text('本季度', 'This quarter'), year: text('今年', 'This year') }
  const multi = (key: Selection) => <AppMultiSelect key={key} {...fields[key]} searchable={key === 'ownerId'} clearable
    placeholder={key === 'ownerId' ? text('搜索或选择销售', 'Search sales owners') : text('不限，可多选', 'Any, multiple allowed')}
    nothingFoundMessage={text('未找到匹配项', 'No matches')} error={key === 'result' ? errors.result : undefined}
    value={key === 'ownerId' && draft.mine ? [userId] : draft[key]}
    onChange={values => update(key === 'ownerId' ? { mine: false, ownerId: values } : { [key]: values })} />
  return <DraggableModal opened title={text('组合筛选', 'Project filters')} size="xl" onClose={close}>
    <form ref={form} noValidate onSubmit={event => {
      event.preventDefault()
      if (Object.keys(filterErrors(draft, text)).length) {
        setAttempted(true)
        requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-error] input, [data-error] button')?.focus())
        return
      }
      apply({ ...draft, minAmount: draft.minAmount.trim(), maxAmount: draft.maxAmount.trim() })
      close()
    }}>
      <Stack gap="md">
        <SimpleGrid cols={2} spacing="md">
          {selectionKeys.map(multi)}
          <Input.Wrapper label={text('商机金额（元）', 'Opportunity amount (CNY)')}>
            <SimpleGrid cols={2} spacing="xs">
              {(['minAmount', 'maxAmount'] as const).map(key => {
                const label = key === 'minAmount' ? text('最低金额', 'Minimum') : text('最高金额', 'Maximum')
                return <TextInput key={key} aria-label={label} placeholder={label} inputMode="numeric" value={draft[key]}
                  error={errors[key]} onChange={event => update({ [key]: event.currentTarget.value })} />
              })}
            </SimpleGrid>
          </Input.Wrapper>
        </SimpleGrid>
        <Stack gap="xs">
          <Group gap="xs">
            <Text size="sm" fw={500}>{text('时间范围', 'Date range')}</Text>
            {Object.entries({ all: { from: '', to: '' }, ...periods }).map(([key, range]) => {
              const active = range.from === draft.from && range.to === draft.to
              return <Button key={key} type="button" size="compact-sm" variant={active ? 'light' : 'subtle'} aria-pressed={active}
                onClick={() => update(range)}>{key === 'all' ? text('不限', 'Any time') : names[key as keyof typeof names]}</Button>
            })}
          </Group>
          <SimpleGrid cols={3} spacing="md">
            <AppSelect aria-label={text('时间字段', 'Date field')} data={options(dates)} value={draft.dateField} allowDeselect={false}
              onChange={dateField => { if (dateField) update({ dateField: dateField as ProjectDate }) }} />
            {(['from', 'to'] as const).map(key => {
              const label = key === 'from' ? text('开始日期', 'From') : text('结束日期', 'To')
              return <WorkDatePickerInput key={key} inDialog clearable aria-label={label} placeholder={label}
                value={draft[key] || null} error={errors[key]} minDate="0001-01-02" maxDate="9999-12-30"
                onChange={value => update({ [key]: value ?? '' })} />
            })}
          </SimpleGrid>
        </Stack>
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={text('应用筛选', 'Apply filters')}
          secondaryAction={<Button type="button" variant="subtle" onClick={() => { setDraft(emptyFilters); setAttempted(false) }}>
            {text('重置条件', 'Reset fields')}
          </Button>} />
      </Stack>
    </form>
  </DraggableModal>
}

export function PortfolioToolbar(props: Props) {
  const { filters, apply, search, refresh, create, reset, filtered } = props
  const text = useBilingualText()
  const [opened, setOpened] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const { fields, dates } = useFilterFields(props)
  const active: { label: string; value: string; clear: Partial<ProjectFilters> }[] = []
  for (const key of selectionKeys) {
    if (!filters[key].length) continue
    const { label, data } = fields[key]
    const selected = filters[key].map(value => data.find(option => option.value === value)?.label ?? text('已停用', 'Inactive'))
    active.push({ label, value: selected.join(text('、', ', ')), clear: { [key]: [] } })
  }
  if (filters.from) active.push({ label: dates[filters.dateField], value: `${filters.from} – ${filters.to}`, clear: { from: '', to: '' } })
  if (filters.minAmount || filters.maxAmount) {
    const amount = (value: string) => Number(value).toLocaleString('zh-CN')
    const min = filters.minAmount && amount(filters.minAmount)
    const max = filters.maxAmount && amount(filters.maxAmount)
    active.push({ label: text('商机金额（元）', 'Amount (CNY)'), value: min && max ? `${min} – ${max}` : min ? `≥ ${min}` : `≤ ${max}`,
      clear: { minAmount: '', maxAmount: '' } })
  }
  const month = projectPeriods(getBusinessToday()).month
  const thisMonth = filters.dateField === 'expectedSigningDate' && filters.from === month.from && filters.to === month.to
  const highRisk = filters.projectStatus.length === 1 && filters.projectStatus[0] === 'highRisk'
  const viewButton = (view: PortfolioView, icon: string, label: string) => view !== props.view &&
    <Button h="var(--app-toolbar-field-size)" px="sm" variant="light" onClick={() => props.switchView(view)}
      leftSection={<Icon path={icon} size={0.85} aria-hidden />}>{label}</Button>
  return <Stack gap="xs">
    <WorkspaceToolbar actions={<>
      {viewButton('list', mdiFormatListBulleted, text('项目列表', 'Project list'))}
      {viewButton('board', mdiChartBoxOutline, text('项目看板', 'Dashboard'))}
      {viewButton('grouped', mdiViewColumnOutline, text('分组看板', 'Grouped board'))}
      <Button h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />} onClick={create}>
        {text('新建项目', 'New project')}
      </Button>
    </>}>
      <SegmentedControl h="var(--app-toolbar-field-size)" aria-label={text('项目范围', 'Project scope')}
        value={filters.mine ? 'mine' : 'all'} onChange={value => apply({ ...filters, mine: value === 'mine', ownerId: [] })}
        data={[{ value: 'all', label: text('全团队', 'Team') }, { value: 'mine', label: text('我负责的', 'Mine') }]} />
      {search}
      <Button ref={trigger} h="var(--app-toolbar-field-size)" variant={active.length ? 'light' : 'default'} aria-haspopup="dialog"
        leftSection={<Icon path={mdiFilterVariant} size={0.8} aria-hidden />} onClick={() => setOpened(true)}>
        {text('组合筛选', 'Filters')}{active.length ? ` (${active.length})` : ''}
      </Button>
      <Button h="var(--app-toolbar-field-size)" px="sm" variant={thisMonth ? 'light' : 'default'} aria-pressed={thisMonth}
        onClick={() => apply({ ...filters, dateField: 'expectedSigningDate', ...(thisMonth ? { from: '', to: '' } : month) })}>
        {text('本月预签', 'Signing this month')}
      </Button>
      <Button h="var(--app-toolbar-field-size)" px="sm" variant={highRisk ? 'light' : 'default'} aria-pressed={highRisk}
        onClick={() => apply({ ...filters, projectStatus: highRisk ? [] : ['highRisk'] })}>{text('高风险', 'High risk')}</Button>
      {refresh}
      {filtered && <Button variant="subtle" px="xs" h="var(--app-toolbar-field-size)" onClick={reset}>{text('清空筛选', 'Clear filters')}</Button>}
    </WorkspaceToolbar>
    {active.length > 0 && <Group gap="xs" aria-label={text('已选条件', 'Applied filters')} role="group">
      <Text size="sm" fw={500} role="status">{text(`匹配 ${props.total ?? '—'} 个项目`, `${props.total ?? '—'} matching projects`)}</Text>
      {active.map(({ label, value, clear }) => <Pill key={label} title={`${label} · ${value}`} maw="100%" size="md" radius="sm"
        bg="var(--app-page-field)" withRemoveButton removeButtonProps={{ 'aria-hidden': false, tabIndex: 0,
          'aria-label': text(`移除${label}筛选`, `Remove ${label} filter`) }} onRemove={() => {
          apply({ ...filters, ...clear })
          trigger.current?.focus({ preventScroll: true })
        }}>{label} · {value}</Pill>)}
    </Group>}
    {opened && <FilterDialog filters={filters} userId={props.meta.userId} fields={fields} dates={dates} apply={apply} close={() => setOpened(false)} />}
  </Stack>
}
