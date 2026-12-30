import { Button, Loader, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core'
import { useDebouncedValue, useWindowEvent } from '@mantine/hooks'
import { useRef, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import type { ChannelOption } from '@Features/partners/public/channelOptions'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { FormActions } from '@Shared/ui/FormActions'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { useProjectLabels } from '../model/projectLabels'
import {
  chooseCustomer, chooseProjectStatus, identityFields, initialIdentity, projectAmountError, projectChoices, projectEntryAmount, projectEstimate, projectInput,
} from '../model/workflow'
import { isForbiddenError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import {
  loadProjectsData, projectsBaseUrl, writeProjects, type Choice, type ProjectDetail, type ProjectMetadata,
} from '../api/projectApi'

type EntryProps = { meta: ProjectMetadata; onClose: () => void } & (
  | { mode: 'create'; onCreated: (id: string) => void }
  | { mode: 'edit'; project: ProjectDetail; onChange: (next: ProjectDetail) => void }
)

const choices = (people: Choice[]) => people.map(({ name, id }) => ({ value: id, label: name }))
const optionsFor = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))
const candidates = { keepPreviousData: false, refreshInterval: 0, shouldRetryOnError: false }

function CustomerField({ value, onChange, fixed, error }: {
  value: string; onChange: (id: string) => void; fixed: boolean; error?: string
}) {
  const text = useBilingualText()
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Choice>()
  const [query] = useDebouncedValue(search.trim(), 250)
  const waiting = search.trim() !== query
  const path = `${projectsBaseUrl}/customers`
  const results = useSWR<Choice[]>(open && !waiting ? `${path}?search=${encodeURIComponent(query)}` : null,
    loadProjectsData, { ...candidates, dedupingInterval: 0 })
  const selected = useSWR<Choice[]>(value ? `${path}?selectedId=${encodeURIComponent(value)}` : null, loadProjectsData, candidates)
  const failure = results.error || selected.error
  const pending = waiting || results.isLoading
  const items = !open || waiting || isResourceUnavailable(failure) ? [] : results.data ?? []
  const echo = selected.data?.find((item) => item.id === value) ?? (picked?.id === value ? picked : undefined)
  const options = echo && !items.some((item) => item.id === value) ? [...items, echo] : items
  const label = text('客户', 'Customer')
  return <Stack gap={5} pos="relative">
    {!fixed && <Button component="a" size="compact-xs" variant="light" pos="absolute" top={0} right={0} style={{ zIndex: 1 }}
      href="/customers" target="_blank" rel="noopener noreferrer">{text('添加客户 ↗', 'Add customer ↗')}</Button>}
    <AppSelect label={label} required disabled={fixed} searchable clearable={!fixed} allowDeselect={false}
      placeholder={text('搜索客户名称', 'Search customers')} maxLength={200}
      data={choices(options)} value={value || null} onSearchInput={setSearch} onChange={(id) => {
        setPicked(items.find((item) => item.id === id)); onChange(id ?? '')
      }}
      onDropdownOpen={() => setOpen(true)} onDropdownClose={() => setOpen(false)}
      filter={() => choices(items)}
      rightSection={pending ? <Loader size="xs" /> : undefined}
      nothingFoundMessage={pending ? text('正在查询…', 'Searching…') : text('没有匹配的客户', 'No matches')}
      error={error} />
    {failure && <ReadError error={failure} retry={() => { if (value) void selected.mutate(); setOpen(true); void results.mutate() }} loading={results.isValidating || selected.isValidating} />}
  </Stack>
}

function useCustomerLinks<T extends Choice | ChannelOption>(
  kind: 'contacts' | 'channels', customerId: string, selected: T[], onForbidden?: () => void,
) {
  const text = useBilingualText()
  const url = customerId ? `${projectsBaseUrl}/${kind}?customerId=${encodeURIComponent(customerId)}` : null
  const request = useSWR<T[]>(url, loadProjectsData, {
    ...candidates, dedupingInterval: 0,
    onError: (error) => { if (isForbiddenError(error)) onForbidden?.() },
  })
  const hidden = !url || isResourceUnavailable(request.error)
  const available = hidden || request.error || request.isValidating ? undefined : request.data
  const { data, value, invalid, select } = projectChoices(available, hidden ? [] : selected, text('已失效', 'Unavailable'))
  const empty = available?.length === 0
  const people = kind === 'contacts'
  const placeholder = people
    ? empty ? text('暂无联系人', 'No contacts') : text('选择联系人', 'Choose contacts')
    : empty ? text('客户暂无关联渠道', 'No linked channels') : text('选择关联渠道（选填）', 'Choose channels (optional)')
  const retry = () => { if (url) void request.mutate() }
  return {
    empty, invalid, select, retry,
    waiting: !!url && !available && !request.error,
    failed: !!url && !!request.error,
    field: {
      data, value, searchable: true, clearable: true, openOnFocus: false, hidePickedOptions: invalid,
      loading: request.isValidating, 'aria-busy': request.isValidating, disabled: !available || !data.length,
      clearButtonProps: { 'aria-label': people ? text('清除选择：联系人', 'Clear selection: contacts') : text('清除选择：关联渠道', 'Clear selection: channels') },
      placeholder: value.length ? undefined : !url ? text('请先选择客户', 'Choose customer first')
        : request.isValidating ? text('正在加载…', 'Loading…') : request.error ? text('加载失败', 'Could not load options') : placeholder,
      nothingFoundMessage: people ? text('没有匹配的联系人', 'No matching contacts') : text('没有匹配的渠道', 'No matching channels'),
    },
    feedback: url && request.error && <ReadError error={request.error} loading={request.isValidating} retry={retry} />,
  }
}

export default function ProjectEntry(props: EntryProps) {
  const { meta, onClose } = props
  const text = useBilingualText()
  const form = useRef<HTMLFormElement>(null)
  const signingDate = useRef<HTMLButtonElement>(null)
  useWindowEvent('resize', () => {
    const field = signingDate.current
    if (field?.ariaExpanded === 'true') field.scrollIntoView({ block: 'nearest' })
  })
  const { entryStatuses, types, lowRisk } = useProjectLabels()
  const project = props.mode === 'edit' ? props.project : undefined
  const typeOptions = project ? project.allowedProjectTypes.map((value) => ({ value, label: types[value] })) : optionsFor(types)
  const [initial] = useState(() => initialIdentity(meta, project))
  const [input, setInput] = useState(initial)
  const owners = choices(meta.users)
  // Keep the current owner visible without making inactive users assignable.
  const ownerOptions = project && project.ownerId === input.ownerId && !owners.some(({ value }) => value === input.ownerId)
    ? [...owners, { value: project.ownerId, label: `${project.ownerName}${text('（已停用）', ' (inactive)')}`, disabled: true }]
    : owners
  const needsStatus = input.projectStatus === 'unknown'
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { busy, conflict, feedback, run } = useProjectMutation(project, props.mode === 'edit' ? props.onChange : undefined)
  const canReadChannels = meta.canReadChannels && input.channels !== null
  const dirty = JSON.stringify(identityFields(input, canReadChannels)) !== JSON.stringify(identityFields(initial, canReadChannels))
  const { commit, confirmLeave } = useWorkspaceGuard(dirty || conflict, busy)
  const close = () => confirmLeave(onClose)
  const { mutate } = useSWRConfig()
  const contacts = useCustomerLinks('contacts', input.customerId, input.contacts)
  const channels = useCustomerLinks('channels', canReadChannels ? input.customerId : '', input.channels ?? [], () => {
    // A forbidden lookup supersedes cached metadata, including the summary behind the editor.
    void mutate<ProjectMetadata>((key) => Array.isArray(key) && key[0] === `${projectsBaseUrl}/metadata`,
      (current) => current?.userId === meta.userId ? { ...current, canReadChannels: false } : current, { revalidate: false })
  })
  const linkHint = contacts.failed ? text('联系人加载失败，请在联系人下方重试。', 'Could not load contacts. Retry below Contacts.')
    : channels.failed ? text('关联渠道加载失败，请在关联渠道下方重试。', 'Could not load channels. Retry below Linked channels.')
      : contacts.waiting || channels.waiting ? text('正在核对客户关联资料…', 'Checking customer records…')
        : contacts.empty ? text('该客户暂无联系人，请先到客户资料添加联系人。', 'Add a contact to this customer first.') : null
  const blocked = busy || conflict || !!linkHint || contacts.invalid || channels.invalid
  const clear = (key: string) => setErrors((prev) => ({ ...prev, [key]: '' }))
  const opportunity = projectEntryAmount(input.opportunityAmount)
  const estimate = projectEstimate(opportunity, input.estimate)
  const opportunityError = estimate.issue !== 'opportunity' ? errors.opportunityAmount : input.opportunityAmount.trim()
    ? text('请核对商机金额，如 120000 或 120,000.00，最多两位小数', 'Check the amount, e.g. 120000 or 120,000.00, up to two decimals.')
    : text('请先填写商机金额，才能换算预估毛利和毛利率', 'Enter the opportunity amount to calculate profit and margin.')
  const profitError = estimate.issue === 'excess' ? text('预估毛利不能超过商机金额', 'Estimated profit cannot exceed the opportunity amount.')
    : estimate.issue === 'profit' ? text('预估毛利须为 0.01 至 9,999,999,999.99 元，最多两位小数', 'Enter CNY 0.01–9,999,999,999.99, up to two decimals.') : errors.profit
  const marginError = estimate.issue === 'margin' ? text('预估毛利率须在 0.01% 至 100% 之间，最多两位小数', 'Enter 0.01–100%, up to two decimals.')
    : estimate.issue === 'rounding' ? text('折算后不足 0.01 元，请调高毛利率或直接填写预估毛利', 'The estimate rounds to zero. Raise the margin or enter the profit directly.') : undefined

  const title = project ? text('编辑项目资料', 'Edit project') : text('新建项目', 'New project')

  function changeEstimate(basis: 'profit' | 'margin', value: string) {
    setInput(current => ({ ...current, estimate: { basis: value ? basis : 'profit', value } }))
    clear('profit')
  }

  function handleSaveError(error: unknown): never {
    if (isHttpStatus(error, 400) || isForbiddenError(error)) {
      contacts.retry()
      channels.retry()
    }
    throw error
  }

  function submit() {
    if (blocked) return
    const failed: Record<string, string> = {}
    if (!input.name.trim()) failed.name = text('请输入项目名称', 'Enter a project name')
    if (!input.customerId) failed.customer = text('请选择客户', 'Choose a customer')
    if (input.customerId && !input.contacts.length) failed.contact = text('请至少选择一位联系人。', 'Choose at least one contact.')
    if (!input.ownerId) failed.owner = text('请选择负责销售', 'Choose a sales owner')
    const payload = projectInput(input, canReadChannels)
    if (!payload) {
      if (!input.projectStatus || needsStatus) failed.projectStatus = text('请选择项目状态', 'Choose a project status')
      if (!input.projectType) failed.projectType = text('请选择项目类型', 'Choose a project type')
      if (!input.expectedSigningDate) failed.expectedSigningDate = text('请选择预签时间', 'Choose an expected signing date')
      if (opportunity === null) failed.opportunityAmount = input.opportunityAmount.trim()
        ? projectAmountError(text)
        : text('请输入商机金额', 'Enter the opportunity amount')
      if (estimate.issue === 'missing') failed.profit = text('请输入预估毛利，或填写预估毛利率自动计算', 'Enter the profit or a margin to calculate it.')
    }
    setErrors(failed)
    if (!payload || Object.keys(failed).length) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(':is(input,button)[aria-invalid="true"]:not(:disabled),[data-error] input:not(:disabled)')?.focus())
      return
    }
    void run(async () => {
      if (props.mode === 'edit') {
        const next = await writeProjects<ProjectDetail>(`/${props.project.id}/basic`, {
          version: props.project.version, input: payload,
        }, meta.requestToken, 'put').catch(handleSaveError)
        commit(() => props.onChange(next))
      } else {
        const created = await writeProjects<{ id: string }>('', payload, meta.requestToken).catch(handleSaveError)
        commit(() => props.onCreated(created.id))
      }
    })
  }

  return <DraggableModal opened title={title} onClose={close} busy={busy} size="lg">
    <form ref={form} noValidate onSubmit={(event) => { event.preventDefault(); submit() }}>
      <Stack gap="md">
        <TextInput data-autofocus label={text('项目名称', 'Project name')} required maxLength={200} error={errors.name} value={input.name}
          placeholder={text('输入项目名称', 'Project name')}
          onChange={(event) => { setInput({ ...input, name: event.currentTarget.value }); clear('name') }} />
        <CustomerField value={input.customerId} fixed={Boolean(project?.content.quotes.some((quote) => quote.submittedAt != null))}
          error={errors.customer} onChange={(id) => { setInput(chooseCustomer(input, id)); clear('customer'); clear('contact') }} />
        <SimpleGrid cols={2} spacing="md">
          <Stack gap={4}>
            <AppMultiSelect key={input.customerId} label={text('联系人', 'Contacts')} required aria-required {...contacts.field}
              aria-invalid={contacts.invalid || !!errors.contact}
              error={contacts.invalid ? text('请移除已失效的联系人，至少保留一位有效联系人。', 'Remove unavailable contacts and keep at least one valid contact.') : errors.contact}
              onChange={(ids) => { setInput({ ...input, contacts: contacts.select(ids) }); clear('contact') }} />
            {contacts.empty && <Button component="a" size="compact-sm" variant="light" w="fit-content"
              href={`/customers?customer=${encodeURIComponent(input.customerId)}`} target="_blank" rel="noopener noreferrer">
              {text('去客户资料添加联系人', 'Add a contact in a new tab')}
            </Button>}
          </Stack>
          <AppSelect label={text('负责销售', 'Sales owner')} required searchable allowDeselect={false} disabled={!meta.isAdmin}
            value={input.ownerId || null} data={ownerOptions} placeholder={text('选择负责销售', 'Choose owner')}
            onChange={(id) => { setInput({ ...input, ownerId: id ?? '' }); clear('owner') }} error={errors.owner} />
        </SimpleGrid>
        {contacts.feedback}
        {canReadChannels && <AppMultiSelect key={input.customerId} label={text('关联渠道', 'Linked channels')} {...channels.field}
          error={channels.invalid ? text('部分渠道已不再关联此客户，请移除已失效的渠道。', 'Remove channels no longer linked to this customer.') : undefined}
          onChange={(ids) => setInput({ ...input, channels: channels.select(ids) })} />}
        {channels.feedback}
        {!meta.canReadChannels && initial.channels !== null && <Text size="sm" role="status">
          {text('权限已变化，已隐藏的选项不会提交。', 'Access changed. Hidden selections will not be submitted.')}
        </Text>}
        <SimpleGrid cols={2} spacing="md">
          <AppSelect label={text('项目状态', 'Project status')} required allowDeselect={false}
            placeholder={needsStatus ? text('待核对，请选择项目状态', 'Review and choose a status') : text('选择项目状态', 'Choose status')}
            data={optionsFor(entryStatuses)} value={needsStatus ? null : input.projectStatus} error={errors.projectStatus}
            onChange={(value) => { setInput(chooseProjectStatus(input, value as typeof input.projectStatus)); clear('projectStatus') }} />
          <AppSelect label={text('项目类型', 'Project type')} placeholder={text('选择项目类型', 'Choose type')} required allowDeselect={false}
            data={typeOptions} disabled={typeOptions.length === 1} value={input.projectType} error={errors.projectType}
            onChange={(value) => { setInput({ ...input, projectType: value as typeof input.projectType }); clear('projectType') }} />
          <TextInput label={text('商机金额（元）', 'Opportunity amount (CNY)')} required inputMode="decimal"
            placeholder={text('请输入正数，最多两位小数', 'Positive amount, up to two decimals')} value={input.opportunityAmount} error={opportunityError}
            onChange={(event) => {
              const opportunityAmount = event.currentTarget.value
              setInput(current => ({ ...current, opportunityAmount }))
              clear('opportunityAmount')
            }} />
          <WorkDatePickerInput ref={signingDate} inDialog label={text('预签时间', 'Expected signing date')} required
            value={input.expectedSigningDate} error={errors.expectedSigningDate}
            onChange={(expectedSigningDate) => { setInput({ ...input, expectedSigningDate }); clear('expectedSigningDate') }} />
          <TextInput label={text('预估毛利（元）', 'Estimated gross profit (CNY)')} required inputMode="decimal"
            placeholder={text('输入金额或由毛利率计算', 'Enter profit or use the margin')} value={estimate.profit} error={profitError}
            onChange={(event) => changeEstimate('profit', event.currentTarget.value)} />
          <TextInput label={text('预估毛利率', 'Estimated gross margin')} inputMode="decimal"
            rightSection={/[%％]\s*$/.test(estimate.margin) ? null : '%'} rightSectionPointerEvents="none"
            placeholder={text('例如 15 或 15%', 'e.g. 15 or 15%')} value={estimate.margin} error={marginError}
            onChange={(event) => changeEstimate('margin', event.currentTarget.value)} />
          <Switch label={text('重要项目', 'Important project')} checked={input.isImportant}
            onChange={(event) => setInput({ ...input, isImportant: event.currentTarget.checked })} />
          {input.projectStatus === 'sprint' && <Switch label={lowRisk} checked={input.isLowRisk}
            onChange={(event) => setInput({ ...input, isLowRisk: event.currentTarget.checked })} />}
        </SimpleGrid>
        {linkHint && !busy && !conflict && <Text size="sm" role="status">{linkHint}</Text>}
        {feedback}
        <FormActions onCancel={close} saving={busy} submitDisabled={blocked}
          cancelLabel={text('取消', 'Cancel')} submitLabel={project ? text('保存修改', 'Save changes') : text('创建项目', 'Create project')} />
      </Stack>
    </form>
  </DraggableModal>
}
