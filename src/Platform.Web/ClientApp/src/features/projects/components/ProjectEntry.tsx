import { Anchor, Button, Group, Loader, SimpleGrid, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useDebouncedValue, useWindowEvent } from '@mantine/hooks'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import type { ChannelOption } from '@Features/channels/public/options'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { FormActions } from '@Shared/ui/FormActions'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { useProjectMutation } from '../hooks/useProjectMutation'
import { useProjectLabels } from '../model/projectLabels'
import { chooseCustomer, identityFields, initialIdentity, projectAmount, projectChoices, projectInput } from '../model/workflow'
import { isForbiddenError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import {
  loadProjectsData, projectsBaseUrl, writeProjects, type Choice, type ProjectDetail, type ProjectMetadata, type SalesLead,
} from '../api/projectApi'
import { type PagedResponse } from '@Shared/api/moduleApi'

type Entry = { mode: 'create' } | { mode: 'lead'; onAdded: () => void }
  | { mode: 'convert'; lead: SalesLead } | { mode: 'edit'; project: ProjectDetail; onChange: (next: ProjectDetail) => void }
type EntryProps = { meta: ProjectMetadata; onClose: () => void; replaceRoute?: boolean; rememberList?: () => { listKey: string } } & Entry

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
    {!fixed && <Anchor size="xs" pos="absolute" top={2} right={0} style={{ zIndex: 1 }}
      href="/customers" target="_blank" rel="noopener noreferrer">{text('添加客户 ↗', 'Add customer ↗')}</Anchor>}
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
    blocked: !!url && (!available || invalid || (people && empty)),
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
  const { meta, mode, onClose } = props
  const text = useBilingualText()
  const navigate = useNavigate()
  const form = useRef<HTMLFormElement>(null)
  const signingDate = useRef<HTMLButtonElement>(null)
  useWindowEvent('resize', () => {
    const field = signingDate.current
    if (field?.ariaExpanded === 'true') field.scrollIntoView({ block: 'nearest' })
  })
  const { statuses, types } = useProjectLabels()
  const project = props.mode === 'edit' ? props.project : undefined
  const typeOptions = project ? project.allowedProjectTypes.map((value) => ({ value, label: types[value] })) : optionsFor(types)
  const lead = props.mode === 'convert' ? props.lead : undefined
  const [initial] = useState(() => initialIdentity(meta, project ?? lead))
  const [input, setInput] = useState(initial)
  const [info, setInfo] = useState<Pick<SalesLead, 'requirement' | 'budget' | 'expectedDate'>>({ requirement: '', budget: '', expectedDate: null })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { busy, conflict, feedback, run } = useProjectMutation(project, props.mode === 'edit' ? props.onChange : undefined)
  const registering = mode === 'lead'
  const canReadChannels = !registering && meta.canReadChannels && input.channels !== null
  const dirty = JSON.stringify(identityFields(input, canReadChannels)) !== JSON.stringify(identityFields(initial, canReadChannels)) ||
    Boolean(info.requirement || info.budget || info.expectedDate)
  const { commit, confirmLeave } = useWorkspaceGuard(dirty || conflict, busy)
  const close = () => confirmLeave(onClose)
  const { mutate } = useSWRConfig()
  const contacts = useCustomerLinks('contacts', registering ? '' : input.customerId, input.contacts)
  const channels = useCustomerLinks('channels', canReadChannels ? input.customerId : '', input.channels ?? [], () => {
    // A forbidden lookup supersedes cached metadata, including the summary behind the editor.
    void mutate<ProjectMetadata>((key) => Array.isArray(key) && key[0] === `${projectsBaseUrl}/metadata`,
      (current) => current?.userId === meta.userId ? { ...current, canReadChannels: false } : current, { revalidate: false })
  })
  const blocked = busy || conflict || contacts.blocked || channels.blocked
  const clear = (key: string) => setErrors((prev) => ({ ...prev, [key]: '' }))
  const title = registering ? text('登记线索', 'Register lead') : project ? text('编辑项目资料', 'Edit project')
    : lead ? text('转为项目', 'Convert to project') : text('新建项目', 'New project')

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
    if (!input.name.trim()) failed.name = registering ? text('请输入线索名称', 'Enter a lead name') : text('请输入项目名称', 'Enter a project name')
    if (!input.customerId) failed.customer = text('请选择客户', 'Choose a customer')
    if (!registering && input.customerId && !input.contacts.length) failed.contact = text('请至少选择一位联系人。', 'Choose at least one contact.')
    if (!input.ownerId) failed.owner = text('请选择负责销售', 'Choose a sales owner')
    const payload = registering
      ? { name: input.name.trim(), customerId: input.customerId, ownerId: input.ownerId, ...info }
      : projectInput(input, canReadChannels)
    if (!payload) {
      if (!input.projectStatus) failed.projectStatus = text('请选择项目状态', 'Choose a project status')
      if (!input.projectType) failed.projectType = text('请选择项目类型', 'Choose a project type')
      if (!input.expectedSigningDate) failed.expectedSigningDate = text('请选择预签时间', 'Choose an expected signing date')
      if (projectAmount(input.opportunityAmount) === null) failed.opportunityAmount = input.opportunityAmount.trim()
        ? text('请输入大于 0 的整数，最高 9,999,999,999 元', 'Enter a whole number from 1 to 9,999,999,999.')
        : text('请输入商机金额', 'Enter the opportunity amount')
    }
    if (registering && !info.requirement.trim()) failed.requirement = text('请填写客户需求', 'Describe the need')
    if (registering && !info.budget.trim()) failed.budget = text('请填写预算或资金情况', 'Describe the budget')
    if (registering && !info.expectedDate) failed.date = text('请选择预计推进时间', 'Choose a target date')
    setErrors(failed)
    if (!payload || Object.keys(failed).length) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>(':is(input,button,textarea)[aria-invalid="true"]:not(:disabled),[data-error] input:not(:disabled)')?.focus())
      return
    }
    void run(async () => {
      if (props.mode === 'edit') {
        const next = await writeProjects<ProjectDetail>(`/${props.project.id}/basic`, {
          version: props.project.version, input: payload,
        }, meta.requestToken, 'put').catch(handleSaveError)
        commit(() => props.onChange(next))
      } else if (props.mode === 'lead') {
        await writeProjects('/leads', payload, meta.requestToken)
        commit(props.onAdded)
      } else {
        const created = await writeProjects<{ id: string }>(lead ? `/leads/${lead.id}/convert` : '', payload, meta.requestToken).catch(handleSaveError)
        commit(() => void navigate(`/projects/${created.id}${lead ? '?from=leads' : ''}`, {
          replace: props.replaceRoute, state: props.rememberList?.(),
        }))
      }
    })
  }

  return <DraggableModal opened title={title} onClose={close} busy={busy} size="lg">
    <form ref={form} noValidate onSubmit={(event) => { event.preventDefault(); submit() }}>
      <Stack gap="md">
        <TextInput data-autofocus label={registering ? text('线索名称', 'Lead name') : text('项目名称', 'Project name')}
          required maxLength={200} error={errors.name} value={input.name}
          placeholder={registering ? text('输入线索名称', 'Lead name') : text('输入项目名称', 'Project name')}
          onChange={(event) => { setInput({ ...input, name: event.currentTarget.value }); clear('name') }} />
        <CustomerField value={input.customerId} fixed={Boolean(project?.content.quotes.some((quote) => quote.submittedAt != null))}
          error={errors.customer} onChange={(id) => { setInput(chooseCustomer(input, id)); clear('customer'); clear('contact') }} />
        <SimpleGrid cols={registering ? 1 : 2} spacing="md">
          {!registering && <Stack gap={4}>
            <AppMultiSelect key={input.customerId} label={text('联系人', 'Contacts')} required aria-required {...contacts.field}
              aria-invalid={contacts.invalid || !!errors.contact}
              error={contacts.invalid ? text('请移除已失效的联系人，至少保留一位有效联系人。', 'Remove unavailable contacts and keep at least one valid contact.') : errors.contact}
              onChange={(ids) => { setInput({ ...input, contacts: contacts.select(ids) }); clear('contact') }} />
            {contacts.empty && <Anchor size="xs" href={`/customers?customer=${encodeURIComponent(input.customerId)}`} target="_blank" rel="noopener noreferrer">
              {text('去客户资料添加联系人', 'Add a contact in a new tab')}
            </Anchor>}
          </Stack>}
          <AppSelect label={text('负责销售', 'Sales owner')} required searchable allowDeselect={false} disabled={!meta.isAdmin}
            value={input.ownerId || null} data={choices(meta.users)} placeholder={text('选择负责销售', 'Choose owner')}
            onChange={(id) => { setInput({ ...input, ownerId: id ?? '' }); clear('owner') }} error={errors.owner} />
        </SimpleGrid>
        {contacts.feedback}
        {canReadChannels && <AppMultiSelect key={input.customerId} label={text('关联渠道', 'Linked channels')} {...channels.field}
          error={channels.invalid ? text('部分渠道已不再关联此客户，请移除已失效的渠道。', 'Remove channels no longer linked to this customer.') : undefined}
          onChange={(ids) => setInput({ ...input, channels: channels.select(ids) })} />}
        {channels.feedback}
        {!registering && !meta.canReadChannels && initial.channels !== null && <Text size="sm" role="status">
          {text('权限已变化，已隐藏的选项不会提交。', 'Access changed. Hidden selections will not be submitted.')}
        </Text>}
        {registering ? <>
          <Textarea label={text('客户需求', 'Customer needs')} required maxLength={4000} value={info.requirement} error={errors.requirement}
            onChange={(event) => { setInfo({ ...info, requirement: event.currentTarget.value }); clear('requirement') }} />
          <TextInput label={text('预算或资金情况', 'Budget or funding')} required maxLength={2000} value={info.budget} error={errors.budget}
            onChange={(event) => { setInfo({ ...info, budget: event.currentTarget.value }); clear('budget') }} />
          <WorkDatePickerInput inDialog label={text('预计推进时间', 'Target date')} required value={info.expectedDate} error={errors.date}
            onChange={(expectedDate) => { setInfo({ ...info, expectedDate }); clear('date') }} />
        </> : <SimpleGrid cols={2} spacing="md">
          <AppSelect label={text('项目状态', 'Project status')} placeholder={text('选择项目状态', 'Choose status')} required allowDeselect={false}
            data={optionsFor(statuses)} value={input.projectStatus} error={errors.projectStatus}
            onChange={(value) => { setInput({ ...input, projectStatus: value as typeof input.projectStatus }); clear('projectStatus') }} />
          <AppSelect label={text('项目类型', 'Project type')} placeholder={text('选择项目类型', 'Choose type')} required allowDeselect={false}
            data={typeOptions} disabled={typeOptions.length === 1} value={input.projectType} error={errors.projectType}
            onChange={(value) => { setInput({ ...input, projectType: value as typeof input.projectType }); clear('projectType') }} />
          <TextInput label={text('商机金额（元）', 'Opportunity amount (CNY)')} required inputMode="numeric"
            placeholder={text('请输入大于 0 的整数', 'Enter a positive whole number')} value={input.opportunityAmount} error={errors.opportunityAmount}
            onChange={(event) => { setInput({ ...input, opportunityAmount: event.currentTarget.value }); clear('opportunityAmount') }} />
          <WorkDatePickerInput ref={signingDate} inDialog label={text('预签时间', 'Expected signing date')} required
            value={input.expectedSigningDate} error={errors.expectedSigningDate}
            onChange={(expectedSigningDate) => { setInput({ ...input, expectedSigningDate }); clear('expectedSigningDate') }} />
        </SimpleGrid>}
        {feedback}
        <FormActions onCancel={close} saving={busy} submitDisabled={blocked}
          cancelLabel={text('取消', 'Cancel')} submitLabel={project ? text('保存修改', 'Save changes') : registering ? text('登记线索', 'Register lead') : text('创建项目', 'Create project')} />
      </Stack>
    </form>
  </DraggableModal>
}

/** Keep bookmarked conversion links independent of the current page of the lead pool. */
export function LinkedEntry({ leadId, meta, onClose }: { leadId: string; meta: ProjectMetadata; onClose: () => void }) {
  const text = useBilingualText()
  const request = useSWR<PagedResponse<SalesLead>>(`${projectsBaseUrl}/leads?leadId=${encodeURIComponent(leadId)}`, loadProjectsData, candidates)
  const lead = request.data?.items.find((row) => row.id === leadId)
  if (!request.error && lead && !lead.projectId) return <ProjectEntry mode="convert" meta={meta} lead={lead} replaceRoute onClose={onClose} />
  return <DraggableModal opened onClose={onClose} title={text('转为项目', 'Convert to project')}>
    {request.error ? <ReadError error={request.error} retry={() => void request.mutate()} loading={request.isValidating} /> :
      !request.data ? <WorkspacePending /> : lead?.projectId ? <Group>
        <Text>{text('这条线索已转为项目。', 'Already converted.')}</Text>
        <Button component={Link} replace to={`/projects/${lead.projectId}?from=leads`}>{text('查看项目', 'View project')}</Button>
      </Group> : <Text>{text('找不到该线索或没有查看权限。', 'Lead not found or access denied.')}</Text>}
  </DraggableModal>
}
