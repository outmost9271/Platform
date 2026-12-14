import { type FormEvent, useId, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  ActionIcon, Alert, Badge, Button, Center, Group, Loader, Stack, Text, TextInput, Timeline, Title, Tooltip,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiArrowDown, mdiArrowUp, mdiCheck, mdiPlus, mdiSourceBranch } from '@mdi/js'
import { Icon } from '@mdi/react'
import { Empty } from '@Components/Empty'
import { AppSelect } from '@Components/ui/AppSelect'
import { FormActions } from '@Components/ui/FormActions'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { RowAction } from '@Components/ui/RowAction'
import { approvalChainState } from './approvalChain'
import { useMarketGuard, useMarketText } from './market'
import {
  type ApprovalConfiguration,
  type ApprovalStepConfig,
  type ProjectMetadata,
  createConflictReload,
  getApiErrorMessage,
  isConflictError,
  isProjectUnavailable,
  loadProjectsData,
  projectsBaseUrl,
  resolveUserName,
  writeProjects,
} from './projectApi'
import classes from './ApprovalFlow.module.css'

const path = '/approval-settings'
const url = `${projectsBaseUrl}${path}`
const minLevels = 2
const maxLevels = 10

type Level = ApprovalStepConfig & { key: number }
type Draft = { base: ApprovalConfiguration; levels: Level[] }

export default function ApprovalFlow({ meta }: { meta: ProjectMetadata }) {
  const text = useMarketText()
  const { data, error, isValidating, mutate } = useSWR(url, loadProjectsData<ApprovalConfiguration>, {
    revalidateOnMount: true,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
  })
  const chain = approvalChainState(data, error, isValidating)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState<'blocked' | 'refreshing' | 'failed' | null>(null)
  const [failure, setFailure] = useState('')
  const [revoked, setRevoked] = useState(false)
  const nextKey = useRef(-1)
  const [openLevel, setOpenLevel] = useState<number | null>(null)
  const focusing = useRef(false)
  const prefix = useId()
  const busy = saving || conflict === 'refreshing'
  const dirty = draft !== null
  const { confirmLeave } = useMarketGuard(dirty, busy)
  const editable = meta.isAdmin && !revoked
  const denied = isProjectUnavailable(error)
  const base = draft?.base ?? data
  const levels = draft?.levels ?? (Array.isArray(data?.steps) ? data.steps.map((step, key) => ({ ...step, key })) : [])
  const pending = !dirty && chain.status === 'pending'
  const failed = !dirty && chain.status === 'failed'
  const locked = busy || (!dirty && isValidating)
  const options = useMemo(() => meta.users.map((user) => ({ value: user.id, label: user.name })), [meta.users])
  const invalidAccount = text('该账号已不可用，请重新选择审批人', 'This account is unavailable. Choose another approver.')
  const errors = levels.map(({ label, userId }, index) => {
    const first = levels.findIndex((level) => level.userId === userId)
    return {
      label: !label.trim() ? text('请填写层级名称', 'Enter a step name')
        : label.trim().length > 100 ? text('层级名称不能超过 100 字', 'Use at most 100 characters') : undefined,
      userId: !userId ? text('请选择审批人', 'Choose an approver')
        : first < index ? text(`与第 ${first + 1} 级审批人重复`, `Already assigned to step ${first + 1}`)
          : !options.some((option) => option.value === userId) ? invalidAccount : undefined,
    }
  })

  const focus = (index: number, field: keyof ApprovalStepConfig = 'label') => {
    // Searchable selects normally open on focus. Keep the first error unobstructed.
    setOpenLevel(null)
    requestAnimationFrame(() => {
      const target = document.getElementById(`${prefix}-${index}-${field}`)
      target?.scrollIntoView({ block: 'center' })
      focusing.current = true
      target?.focus({ preventScroll: true })
      focusing.current = false
    })
  }
  const reset = () => {
    setDraft(null)
    setOpenLevel(null)
    setAttempted(false)
    setFailure('')
  }
  const change = (next: Level[]) => {
    if (!base || !editable || locked) return
    // The version and comparison values belong to the start of this edit, not to a later cache update.
    if (next.length === base.steps.length && next.every(({ label, userId }, index) =>
      label === base.steps[index].label && userId === base.steps[index].userId)) {
      reset()
      return
    }
    setDraft({ base, levels: next })
    setFailure('')
  }
  const update = (key: number, patch: Partial<ApprovalStepConfig>) => {
    change(levels.map((level) => level.key === key ? { ...level, ...patch } : level))
  }
  const insert = (at: number) => {
    const count = levels.length ? 1 : minLevels
    if (levels.length + count > maxLevels) return
    const added = Array.from({ length: count }, () => ({ key: nextKey.current--, label: '', userId: '' }))
    change([...levels.slice(0, at), ...added, ...levels.slice(at)])
    focus(at)
  }
  const move = (from: number, to: number) => {
    const next = [...levels]
    next[from] = levels[to]
    next[to] = levels[from]
    change(next)
  }
  const remove = (index: number) => {
    if (levels.length <= minLevels) return
    change(levels.filter((_, i) => i !== index))
    focus(Math.min(index, levels.length - 2))
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!draft || !editable || locked || conflict || denied) return
    setAttempted(true)
    const first = errors.findIndex((item) => item.label || item.userId)
    if (first >= 0) {
      focus(first, errors[first].label ? 'label' : 'userId')
      return
    }
    if (levels.length < minLevels || levels.length > maxLevels) {
      setFailure(text('请设置 2 至 10 级审批', 'Set up 2 to 10 approval steps.'))
      return
    }
    const steps = levels.map(({ label, userId }) => ({ label: label.trim(), userId }))
    setSaving(true)
    setFailure('')
    try {
      const payload = { version: draft.base.version, steps }
      const saved = await writeProjects<ApprovalConfiguration>(path, payload, meta.requestToken, 'put')
      await mutate(saved, { revalidate: false })
      reset()
      notifications.show({
        color: 'teal',
        icon: <Icon path={mdiCheck} size={0.9} />,
        message: text('审批设置已保存', 'Approval settings saved'),
      })
    } catch (reason) {
      if (isConflictError(reason)) setConflict('blocked')
      else if (isProjectUnavailable(reason)) setRevoked(true)
      else setFailure(getApiErrorMessage(reason, text('保存失败，请重试。', 'Could not save. Please try again.')))
    } finally {
      setSaving(false)
    }
  }

  const recover = async () => {
    if (!base || busy || !conflict) return
    setConflict('refreshing')
    const latest = await createConflictReload(url, data ?? base, mutate)(base.version)
    if (!latest) {
      setConflict('failed')
      return
    }
    reset()
    setConflict(null)
  }

  const refresh = () => void mutate()
  const disabledRefresh = dirty || busy || !!conflict
  return (
    <form noValidate onSubmit={save} className={classes.workspace}>
      <Stack gap="lg">
        <Group justify="space-between">
          <Group gap="sm">
            <Title order={2}>{text('审批设置', 'Approval settings')}</Title>
            {!editable && <Badge color="gray">{text('只读', 'Read only')}</Badge>}
            {dirty && <Badge color="orange" variant="light">{text('未保存', 'Unsaved')}</Badge>}
          </Group>
          <Group gap="sm">
            <RefreshButton label={text('刷新审批设置', 'Refresh approval settings')} loading={isValidating}
              disabled={disabledRefresh} onClick={refresh} />
            {editable && !denied && levels.length > 0 && (
              <FormActions gap="sm" className={classes.toolbar}
                cancelLabel={text('放弃修改', 'Discard changes')} cancelDisabled={!dirty || busy || !!conflict}
                onCancel={() => confirmLeave(reset)} submitLabel={text('保存设置', 'Save settings')}
                submitDisabled={!dirty || !!conflict} saving={saving} />
            )}
          </Group>
        </Group>
        {denied ? (
          <Alert color="red">{text('当前账号无法查看审批设置。', 'This account cannot access approval settings.')}</Alert>
        ) : pending ? (
          <PendingRegion minHeight={220}>
            <Center h={220}><Loader size="sm" role="status" aria-label={text('正在读取审批设置', 'Loading approval settings')} /></Center>
          </PendingRegion>
        ) : (
          <>
            {failed && (
              <RetryNotice retryLabel={text('重试', 'Retry')} onRetry={refresh} loading={isValidating}>
                {text('审批设置读取失败，请重试。', 'Could not load approval settings. Please try again.')}
              </RetryNotice>
            )}
            {revoked && (
              <Alert color="red">{text('当前账号已无法保存。请重新登录并确认管理员权限。',
                'This account can no longer save. Sign in again and check administrator access.')}</Alert>
            )}
            {failure && <Alert color="red" role="alert">{failure}</Alert>}
            {conflict && (
              <Alert color="orange" role="alert" title={text('审批设置已被其他人更新', 'Approval settings have changed')}>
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
              </Alert>
            )}
            {(!failed || levels.length > 0) && (
              <div className={classes.route}>
                <Stack gap="lg" inert={locked || failed || undefined} aria-busy={locked || undefined}>
                  <Group gap="sm">
                    <Title order={3}>{text('审批路线', 'Approval route')}</Title>
                    {levels.length > 0 && <Badge color="gray" variant="light">{text(`${levels.length} 级`, `${levels.length} steps`)}</Badge>}
                  </Group>
                  {!levels.length ? (
                    <Empty appearance="panel" mdiPath={mdiSourceBranch}
                      title={text('尚未配置审批路线', 'No approval route yet')}
                      description={editable ? text('先指定两名不同的审批人，保存后即可提交报价。',
                        'Assign two different approvers and save the route to enable quote submissions.')
                        : text('请联系管理员配置审批路线后再提交报价。', 'Ask an administrator to set up the route before submitting a quote.')}
                      action={editable && (
                        <Button type="button" leftSection={<Icon path={mdiPlus} size={0.8} />} onClick={() => insert(0)}>
                          {text('创建审批路线', 'Create approval route')}
                        </Button>
                      )}
                    />
                  ) : (
                    <Timeline bulletSize={32} lineWidth={2}>
                      {levels.map(({ key, label, userId }, index) => {
                        const number = index + 1
                        const nameLabel = text(`第 ${number} 级名称`, `Step ${number} name`)
                        const approverLabel = text(`第 ${number} 级审批人`, `Step ${number} approver`)
                        const up = text(`上移第 ${number} 级`, `Move step ${number} up`)
                        const down = text(`下移第 ${number} 级`, `Move step ${number} down`)
                        const last = number === levels.length
                        return (
                          <Timeline.Item key={key} bullet={<Text size="sm" fw={600}>{number}</Text>}>
                            <div className={classes.level}>
                              {editable ? (
                                <>
                                  <TextInput required id={`${prefix}-${index}-label`} label={nameLabel} aria-label={nameLabel} value={label}
                                    className={classes.field} placeholder={text('填写职责或环节名称', 'Enter a role or step name')}
                                    onChange={(event) => update(key, { label: event.currentTarget.value })}
                                    error={attempted || label.trim().length > 100 ? errors[index].label : undefined} />
                                  <AppSelect required searchable clearable id={`${prefix}-${index}-userId`} label={approverLabel}
                                    aria-label={approverLabel} className={classes.field} data={options} value={userId || null}
                                    dropdownOpened={openLevel === key && !locked}
                                    onDropdownOpen={() => { if (!focusing.current) setOpenLevel(key) }}
                                    onDropdownClose={() => setOpenLevel((current) => current === key ? null : current)}
                                    placeholder={text('搜索并选择审批人', 'Search for an approver')}
                                    nothingFoundMessage={text('未找到匹配账号', 'No matching accounts')}
                                    onChange={(value) => update(key, { userId: value ?? '' })}
                                    error={attempted || userId ? errors[index].userId : undefined} />
                                  <Group className={classes.actions} gap={4} wrap="nowrap">
                                    <Tooltip label={up}>
                                      <ActionIcon type="button" aria-label={up} disabled={index === 0} onClick={() => move(index, index - 1)}>
                                        <Icon path={mdiArrowUp} size={0.8} />
                                      </ActionIcon>
                                    </Tooltip>
                                    <Tooltip label={down}>
                                      <ActionIcon type="button" aria-label={down} disabled={last} onClick={() => move(index, index + 1)}>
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
                                </>
                              ) : (
                                <>
                                  <Text fw={600}>{label}</Text>
                                  <Text>{resolveUserName(meta.users, userId, text('账号不可用', 'Account unavailable'))}</Text>
                                </>
                              )}
                            </div>
                          </Timeline.Item>
                        )
                      })}
                    </Timeline>
                  )}
                </Stack>
                <Stack component="aside" className={classes.policy} gap="sm">
                  <Title order={4}>{text('审批规则', 'Approval rules')}</Title>
                  {!editable && <Text size="sm">{text('仅管理员可修改审批路线。', 'Only administrators can edit the route.')}</Text>}
                  <Text size="sm">{text('自上而下逐级审批，任一级驳回即结束本轮。修改路线只影响之后提交的报价。',
                    'Reviews run from top to bottom. A rejection ends the round. Changes apply only to future submissions.')}</Text>
                  <Text size="sm">{text('设置 2 至 10 级，每级一名不同的审批人。提交人不能审批自己的报价。',
                    'Use 2–10 steps, each with a different approver. Submitters cannot review their own quotes.')}</Text>
                  <Text size="sm" c="dimmed">{text('请选择启用的账号。普通账号须同时具备项目访问和报价审批权限。停用或撤权不会自动跳过该级。',
                    'Use active accounts. Non-admins need both project access and quote approval permissions. Losing access does not skip a step.')}</Text>
                </Stack>
              </div>
            )}
          </>
        )}
      </Stack>
    </form>
  )
}
