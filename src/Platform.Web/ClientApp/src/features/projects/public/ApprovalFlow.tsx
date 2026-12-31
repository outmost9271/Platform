import { useId, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  ActionIcon, Alert, Badge, Button, Center, Group, Loader, Stack, Switch, Text, TextInput, Timeline, Title, Tooltip,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountMultipleOutline, mdiArrowDown, mdiArrowUp, mdiCheck, mdiPlus, mdiSourceBranch } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Empty } from '@Shared/ui/Empty'
import { AppSelect } from '@Shared/ui/AppSelect'
import { ConfirmRowAction } from '@Shared/ui/ConfirmRowAction'
import { FormActions } from '@Shared/ui/FormActions'
import { NavigationTree } from '@Shared/ui/NavigationTree'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { RowAction } from '@Shared/ui/RowAction'
import { newUuid } from '@Shared/utils/uuid'
import { RouteAssignments } from '../components/RouteAssignments'
import { approvalChainState } from '../model/approvalChain'
import {
  addRoute, editRoutes, maxLevels, minLevels, routeErrors, routePayload, sameSettings,
  type EditableRoute, type RouteDraft,
} from '../model/approvalRoutes'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { usePermission } from '@App/session/useUser'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import {
  type ApprovalConfiguration, type ApprovalStepConfig, type ProjectMetadata,
  approvalSettingsKey, approvalSettingsPath, createConflictReload,
  loadProjectsData, validApprovalSettings, writeProjects,
} from '../api/projectApi'
import { getApiErrorMessage, isConflictError, isResourceUnavailable } from '@Shared/api/httpError'
import { resolveUserName } from '../model/projectLabels'
import classes from './ApprovalFlow.module.css'

type Draft = { base: RouteDraft; value: RouteDraft }

export default function ApprovalFlow({ meta }: { meta: ProjectMetadata }) {
  // An administrator's draft must not survive a change to read-only access.
  return <Settings key={`${meta.userId}:${meta.isAdmin}`} meta={meta} />
}

function useRouteFields() {
  const prefix = useId()
  const [openLevel, setOpenLevel] = useState<number | null>(null)
  const focusing = useRef(false)
  const close = () => setOpenLevel(null)
  function focus(field: string) {
    close()
    requestAnimationFrame(() => {
      const target = document.getElementById(`${prefix}-${field}`)
      target?.scrollIntoView({ block: 'center' })
      // Searchable selects normally open on focus. Keep the first error unobstructed.
      focusing.current = true
      target?.focus({ preventScroll: true })
      focusing.current = false
    })
  }
  function dropdown(key: number) {
    return {
      dropdownOpened: openLevel === key,
      onDropdownOpen: () => { if (!focusing.current) setOpenLevel(key) },
      onDropdownClose: () => setOpenLevel((current) => current === key ? null : current),
    }
  }
  return { prefix, focus, close, dropdown }
}

function Settings({ meta }: { meta: ProjectMetadata }) {
  const text = useBilingualText()
  const key = approvalSettingsKey(meta)
  const { data, error, isValidating, mutate } = useSWR(key, ([url]) => loadProjectsData<ApprovalConfiguration>(url), {
    revalidateOnMount: true, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false,
  })
  const chain = approvalChainState(data, error, isValidating, meta.userId)
  const stored = useMemo(() => data && validApprovalSettings(data) ? editRoutes(data) : undefined, [data])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState<'blocked' | 'refreshing' | 'failed' | null>(null)
  const [failure, setFailure] = useState('')
  const [revoked, setRevoked] = useState(false)
  const fields = useRouteFields()
  const busy = saving || conflict === 'refreshing'
  const dirty = draft !== null
  const { confirmLeave } = useWorkspaceGuard(dirty, busy)
  const { localAdminId } = usePermission()
  const editable = meta.isAdmin && localAdminId === meta.userId && !revoked
  const denied = isResourceUnavailable(error)
  const base = draft?.base ?? stored
  const settings = draft?.value ?? stored
  const pending = !dirty && chain.status === 'pending'
  const failed = !dirty && chain.status === 'failed'
  const locked = busy || (!dirty && isValidating) || failed || !!conflict
  const users = useMemo(() => new Set(meta.users.map(({ id }) => id)), [meta.users])
  const issues = useMemo(() => routeErrors(settings?.routes ?? [], users, text), [settings?.routes, users, text])
  const ownRoute = settings?.assignments.find(({ userId }) => userId === meta.userId)?.routeId
  const routes = settings?.routes ?? []
  const route = routes.find((item) => item.id === selected) ??
    routes.find((item) => item.id === (editable ? settings?.defaultRouteId : ownRoute ?? settings?.defaultRouteId))
  const assigning = selected === 'users' && editable

  function select(id: string) {
    fields.close()
    setSelected(id)
  }
  function reset() {
    setDraft(null)
    fields.close()
    setAttempted(false)
    setFailure('')
  }
  function change(next: RouteDraft) {
    if (!base || !editable || locked) return
    // Keep the original version for all drafts, including edits to a route that isn't on screen.
    if (sameSettings(base, next)) reset()
    else {
      setDraft({ base, value: next })
      setFailure('')
    }
  }
  function create() {
    if (!settings) return
    const id = newUuid()
    change(addRoute(settings, id))
    select(id)
    fields.focus('name')
  }
  function remove(id: string) {
    if (!settings?.defaultRouteId || settings.defaultRouteId === id || settings.assignments.some((entry) => entry.routeId === id)) return
    change({ ...settings, routes: routes.filter((item) => item.id !== id) })
    select(settings.defaultRouteId)
  }
  async function save() {
    if (!draft || !editable || locked || denied) return
    setAttempted(true)
    const first = issues.findIndex(({ field }) => field)
    if (first >= 0) {
      select(routes[first].id)
      fields.focus(issues[first].field!)
      return
    }
    if (draft.value.assignments.some(({ userId }) => !users.has(userId))) {
      select('users')
      setFailure(text('请先取消不可用账号的路线指派。', 'Remove assignments for unavailable accounts first.'))
      return
    }
    fields.close()
    setSaving(true)
    setFailure('')
    try {
      const saved = await writeProjects<ApprovalConfiguration>(approvalSettingsPath, routePayload(draft.value), meta.requestToken, 'put')
      if (!validApprovalSettings(saved) || saved.version <= draft.base.version) throw new Error('Invalid settings response')
      await mutate(saved, { revalidate: false })
      reset()
      notifications.show({ color: 'teal', icon: <Icon path={mdiCheck} size={0.9} />,
        message: text('审批设置已保存', 'Approval settings saved') })
    } catch (reason) {
      if (isConflictError(reason)) setConflict('blocked')
      else if (isResourceUnavailable(reason)) setRevoked(true)
      else setFailure(getApiErrorMessage(reason, text('保存失败，请重试。', 'Could not save. Please try again.')))
    } finally {
      setSaving(false)
    }
  }
  async function recover() {
    if (!base || busy || !conflict) return
    setConflict('refreshing')
    const latest = await createConflictReload<ApprovalConfiguration>(key[0], data ?? base, mutate)(base.version)
    if (!latest) {
      setConflict('failed')
      return
    }
    reset()
    setConflict(null)
  }

  const refresh = () => void mutate()
  const nodes = routes.map(({ id, name }, index) => ({ value: id, label: name.trim() || text(`未命名路线 ${index + 1}`, `Untitled route ${index + 1}`) }))
  const invalidIds = new Set(attempted ? routes.filter((_, index) => issues[index].field).map(({ id }) => id) : [])
  const createButton = <Button type="button" h="var(--app-toolbar-field-size)" variant={route ? 'light' : 'filled'} disabled={locked}
    leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden="true" />} onClick={create}>{text('创建审批路线', 'Create approval route')}</Button>
  return (
    <Stack gap="md" className={classes.workspace}>
      <WorkspaceToolbar actions={editable && !denied && route && <>
        {createButton}
        <FormActions gap="sm" className={classes.toolbar} cancelLabel={text('放弃修改', 'Discard changes')}
          cancelDisabled={!dirty || busy || !!conflict} onCancel={() => confirmLeave(reset)}
          submitLabel={text('保存设置', 'Save settings')} submitDisabled={!dirty || locked} saving={saving} onSubmitClick={save} />
      </>}>
        <RefreshButton label={text('刷新审批设置', 'Refresh approval settings')} loading={isValidating}
          disabled={dirty || busy || !!conflict} onClick={refresh} />
        {!editable && <Badge color="gray">{text('只读', 'Read only')}</Badge>}
        {dirty && <Badge color="orange" variant="light">{text('未保存', 'Unsaved')}</Badge>}
      </WorkspaceToolbar>
      {denied ? <Alert color="red">{text('当前账号无法查看审批设置。', 'This account cannot access approval settings.')}</Alert>
        : pending ? <PendingRegion minHeight={220}>
          <Center h={220}><Loader size="sm" role="status" aria-label={text('正在读取审批设置', 'Loading approval settings')} /></Center>
        </PendingRegion> : <>
          {failed && <RetryNotice retryLabel={text('重试', 'Retry')} onRetry={refresh} loading={isValidating}>
            {text('审批设置读取失败，请重试。', 'Could not load approval settings. Please try again.')}
          </RetryNotice>}
          {revoked && <Alert color="red">{text('当前账号已无法保存。请重新登录并确认管理员权限。',
            'This account can no longer save. Sign in again and check administrator access.')}</Alert>}
          {failure && <Alert color="red" role="alert">{failure}</Alert>}
          {conflict && <Alert color="orange" role="alert" title={text('审批设置已被其他人更新', 'Approval settings have changed')}>
            <Group justify="space-between">
              <Stack gap={4}>
                <Text size="sm">{text('刷新成功后会替换本地修改。请核对最新路线后重新编辑并保存。',
                  'A successful refresh replaces your edits. Check the latest route before editing and saving again.')}</Text>
                {conflict === 'failed' && <Text size="sm" fw={600}>{text('未能获取更新的版本，已保留本地修改。请重试。',
                  'No newer version was loaded. Your edits are intact. Please try again.')}</Text>}
              </Stack>
              <Button type="button" variant="default" loading={conflict === 'refreshing'} onClick={recover}>
                {text('刷新最新数据', 'Load latest settings')}
              </Button>
            </Group>
          </Alert>}
          {settings && route ? (
            <div className={classes.route} inert={locked || undefined} aria-busy={busy || undefined}>
              <NavigationTree title={text('审批路线', 'Approval routes')} nodes={nodes} selectedId={assigning ? 'users' : route.id} onSelect={select}
                searchLabel={text('搜索路线', 'Search routes')} emptyLabel={text('未找到匹配路线', 'No matching routes')}
                expandLabel={text('展开', 'Expand')} collapseLabel={text('收起', 'Collapse')}
                nodeHints={new Map(nodes.map(({ value, label }) => [value, label]))}
                quickItems={editable ? [{ value: 'users', label: text('用户指派', 'User assignments'), icon: <Icon path={mdiAccountMultipleOutline} size={0.85} /> }] : []}
                renderNodeIcon={() => <Icon path={mdiSourceBranch} size={0.8} />}
                renderNodeMeta={(id) => <>
                  {invalidIds.has(id) && <Badge color="red" size="sm">{text('待修正', 'Check')}</Badge>}
                  {settings.defaultRouteId === id && <Badge size="sm" variant="light">{text('全局默认', 'Global default')}</Badge>}
                </>} />
              {assigning ? <RouteAssignments settings={settings} users={meta.users} onChange={change} /> : (
                <RouteEditor key={route.id} route={route} settings={settings} meta={meta} editable={editable} fields={fields}
                  isMine={(ownRoute ?? settings.defaultRouteId) === route.id} change={change} onDelete={() => remove(route.id)}
                  errors={issues[routes.indexOf(route)]} attempted={attempted} />
              )}
            </div>
          ) : !failed && <Empty appearance="panel" mdiPath={mdiSourceBranch} title={text('尚未配置审批路线', 'No approval route yet')}
            description={editable ? text('第一条路线将成为全局默认。请至少选择一名审批人。',
              'The first route becomes the global default. Choose at least one approver.')
              : text('请联系管理员配置审批路线后再提交报价。', 'Ask an administrator to set up the route before submitting a quote.')}
            action={editable && createButton} />}
        </>}
    </Stack>
  )
}

function RouteEditor({ route, settings, meta, editable, fields, isMine, change, onDelete, errors, attempted }: {
  route: EditableRoute; settings: RouteDraft; meta: ProjectMetadata; editable: boolean; isMine: boolean
  change: (next: RouteDraft) => void; onDelete: () => void; fields: ReturnType<typeof useRouteFields>
  errors: ReturnType<typeof routeErrors>[number]; attempted: boolean
}) {
  const text = useBilingualText()
  const { prefix, focus } = fields
  const isDefault = settings.defaultRouteId === route.id
  const assignedCount = settings.assignments.filter(({ routeId }) => routeId === route.id).length
  const onChange = (next: EditableRoute) => change({ ...settings, routes: settings.routes.map((item) => item.id === route.id ? next : item) })
  const levels = route.steps
  const options = useMemo(() => meta.users.map((user) => ({ value: user.id, label: user.name })), [meta.users])
  function update(key: number, patch: Partial<ApprovalStepConfig>) {
    onChange({ ...route, steps: levels.map((level) => level.key === key ? { ...level, ...patch } : level) })
  }
  function insert(at: number) {
    if (levels.length >= maxLevels) return
    const key = Math.max(...levels.map((item) => item.key)) + 1
    onChange({ ...route, steps: [...levels.slice(0, at), { key, label: '', userId: '' }, ...levels.slice(at)] })
    focus(`${at}-label`)
  }
  function move(from: number, to: number) {
    const steps = [...levels]
    steps[from] = levels[to]
    steps[to] = levels[from]
    onChange({ ...route, steps })
  }
  function remove(index: number) {
    if (levels.length <= minLevels) return
    onChange({ ...route, steps: levels.filter((_, i) => i !== index) })
    focus(`${Math.min(index, levels.length - 2)}-label`)
  }
  const name = text('路线名称', 'Route name')
  return <Stack gap="lg" miw={0}>
    <Group justify="space-between" gap="sm" className={editable ? classes.routeHeader : undefined}>
      {editable ? <TextInput className={classes.field} id={`${prefix}-name`} required label={name} aria-label={name}
        placeholder={text('输入路线名称', 'Enter a route name')} value={route.name}
        error={attempted || route.name.trim().length > 100 ? errors.name : undefined}
        onChange={(event) => onChange({ ...route, name: event.currentTarget.value })} /> : <Title order={2} fz="var(--app-section-title-size)">{route.name}</Title>}
      {editable ? <Group gap="xs" className={classes.routeActions}>
        {isDefault ? <Badge variant="light">{text('全局默认', 'Global default')}</Badge>
          : <Button type="button" variant="default" onClick={() => change({ ...settings, defaultRouteId: route.id })}>{text('设为全局默认', 'Set as global default')}</Button>}
        {!isDefault && !assignedCount && <ConfirmRowAction action="delete" label={text('删除路线', 'Delete route')}
          message={text('删除这条路线？保存设置后生效，已提交的审批不受影响。', 'Delete this route on save? Submitted quotes will not change.')}
          onConfirm={onDelete} />}
      </Group> : isMine && <Badge variant="light">{text('我使用的路线', 'My route')}</Badge>}
    </Group>
    <Group justify="space-between" gap="sm">
      {editable ? <Text size="sm" c="dimmed">{isDefault
        ? text('未指定路线的用户提交报价时使用此路线。', 'This route applies to users without an assignment.')
        : text(`已指定 ${assignedCount} 位用户。可在「用户指派」中调整。`, `${assignedCount} users assigned. Manage them in User assignments.`)}</Text>
        : <Text size="sm">{text('仅管理员可修改审批路线。', 'Only administrators can edit the route.')}</Text>}
      {editable ? <Switch label={text('允许提交人自审', 'Allow self-approval')} checked={route.allowSelfApproval}
        onChange={(event) => onChange({ ...route, allowSelfApproval: event.currentTarget.checked })} />
        : <Text size="sm">{route.allowSelfApproval ? text('允许提交人自审', 'Self-approval allowed')
          : text('不允许提交人自审', 'Self-approval not allowed')}</Text>}
    </Group>
    <Group gap="xs">
      <Title order={3} fz="var(--app-section-title-size)">{text('审批层级', 'Approval steps')}</Title>
      <Badge color="gray" variant="light">{text(`${levels.length} 级`, levels.length === 1 ? '1 step' : `${levels.length} steps`)}</Badge>
    </Group>
    <Timeline className={classes.levels} bulletSize={32} lineWidth={2}>
      {levels.map(({ key, label, userId }, index) => {
        const number = index + 1
        const nameLabel = text(`第 ${number} 级名称`, `Step ${number} name`)
        const approverLabel = text(`第 ${number} 级审批人`, `Step ${number} approver`)
        const up = text(`上移第 ${number} 级`, `Move step ${number} up`)
        const down = text(`下移第 ${number} 级`, `Move step ${number} down`)
        const last = number === levels.length
        return <Timeline.Item key={key} bullet={<Text size="sm" fw={600}>{number}</Text>}>
          <div className={classes.level}>
            {editable ? <>
              <TextInput required id={`${prefix}-${index}-label`} label={nameLabel} aria-label={nameLabel} value={label}
                className={classes.field} placeholder={text('填写职责或环节名称', 'Enter a role or step name')}
                onChange={(event) => update(key, { label: event.currentTarget.value })}
                error={attempted || label.trim().length > 100 ? errors.levels[index].label : undefined} />
              <AppSelect required searchable clearable id={`${prefix}-${index}-userId`} label={approverLabel}
                aria-label={approverLabel} className={classes.field} data={options} value={userId || null}
                {...fields.dropdown(key)}
                placeholder={text('搜索并选择审批人', 'Search for an approver')}
                nothingFoundMessage={text('未找到匹配账号', 'No matching accounts')}
                onChange={(value) => update(key, { userId: value ?? '' })}
                error={attempted || userId ? errors.levels[index].userId : undefined} />
              <Group className={classes.actions} gap={4} wrap="nowrap">
                <Tooltip label={up}>
                  <ActionIcon type="button" variant="light" aria-label={up} disabled={index === 0} onClick={() => move(index, index - 1)}>
                    <Icon path={mdiArrowUp} size={0.8} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label={down}>
                  <ActionIcon type="button" variant="light" aria-label={down} disabled={last} onClick={() => move(index, index + 1)}>
                    <Icon path={mdiArrowDown} size={0.8} />
                  </ActionIcon>
                </Tooltip>
                <RowAction action="delete" label={text(`删除第 ${number} 级`, `Remove step ${number}`)}
                  disabled={levels.length <= minLevels} onClick={() => remove(index)} />
                <Button type="button" size="compact-sm" w="6.5rem" variant="subtle" disabled={levels.length >= maxLevels}
                  leftSection={<Icon path={mdiPlus} size={0.7} />} onClick={() => insert(number)}
                  aria-label={last ? undefined : text(`在第 ${number} 级后插入一级`, `Insert after step ${number}`)}>
                  {last ? text('添加一级', 'Add step') : text('插入', 'Insert')}
                </Button>
              </Group>
            </> : <>
              <Text fw={600}>{label}</Text>
              <Text>{resolveUserName(meta.users, userId, text('账号不可用', 'Account unavailable'))}</Text>
            </>}
          </div>
        </Timeline.Item>
      })}
    </Timeline>
    <Text size="sm" c="dimmed">{text(`每条路线设置 ${minLevels} 至 ${maxLevels} 级，审批人不能重复。允许自审时，提交人也只能审批分配给自己的层级。普通审批人须具备项目访问和报价审批权限。路线变更只影响之后提交的报价。`,
      `Use ${minLevels}–${maxLevels} distinct reviewers. Self-approval only applies to the submitter’s assigned step. Non-admins need project access and approval permissions. Changes apply only to future submissions.`)}</Text>
  </Stack>
}
