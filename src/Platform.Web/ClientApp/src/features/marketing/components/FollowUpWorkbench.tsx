import { Alert, Button, Group, SegmentedControl, Stack, Text } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { Role } from '@Api'
import { usePermission } from '@App/session/useUser'
import { getApiErrorMessage, isConflictError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { WorkspacePending } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { Empty } from '@Shared/ui/Empty'
import { FormActions } from '@Shared/ui/FormActions'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { affectedByFollowUp, ProjectFollowUpUnavailableError, readFollowUp, saveFollowUp } from '../api/followUpRecords'
import {
  followUpDraft, followUpErrors, hasFollowUpChanges, nextFollowUp, outsideWeek,
  type FollowUpContext, type FollowUpKind, type FollowUpTarget, type FollowUpTargets,
} from '../model/followUps'
import type { Period } from '../model/plans'
import { FollowUpFields } from './FollowUpFields'
import { FollowUpTargetsPane } from './FollowUpTargets'
import classes from './FollowUpWorkbench.module.css'

type Selection = { target: FollowUpTarget; token: string; staleVersion?: number }
type Load = { data?: FollowUpContext; error?: unknown }

export function FollowUpWorkbench({ userId, week, canUseChannels, onClose, onSaved }: {
  userId: string; week: Period; canUseChannels: boolean; onClose: () => void; onSaved: () => void
}) {
  const text = useBilingualText()
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const admin = usePermission().role === Role.Admin
  const [kind, setKind] = useState<FollowUpKind>('project')
  const [selection, setSelection] = useState<Selection>()
  const [read, setRead] = useState<Load>({})
  const [revision, setRevision] = useState(0)
  const [advance, setAdvance] = useState(false)
  const [picker, setPicker] = useState(false)
  const [saving, setSaving] = useState<'save' | 'continue'>()
  const [failure, setFailure] = useState<{ message: string; recheck: boolean; staleVersion?: number }>()
  const [initial] = useState(followUpDraft)
  const [baseDate, setBaseDate] = useState(initial.date!)
  const form = useForm({ name: 'board-follow-up', initialValues: initial })
  const content = useRef<HTMLTextAreaElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const saved = useRef(new Set<string>())
  const busy = !!saving
  const { confirmLeave, commit } = useWorkspaceGuard(hasFollowUpChanges(form.values, baseDate), busy)
  const close = () => confirmLeave(onClose)
  const target = selection?.target
  const unavailable = read.error instanceof ProjectFollowUpUnavailableError || isResourceUnavailable(read.error)
  const restricted = kind === 'channel' && !canUseChannels
  const disabled = restricted || !read.data || !selection || busy || !!failure?.recheck

  // Bind history, contact options and project version to this exact selection, never to a cached prior record.
  useEffect(() => {
    if (!selection || restricted) return
    let active = true
    readFollowUp(kind, selection.target.id, userId, admin).then((data) => {
      if (!active) return
      if (selection.staleVersion != null && (data.version == null || data.version <= selection.staleVersion)) {
        setRead({ error: new Error('Stale project version') })
      } else setRead({ data })
    }, (error) => { if (active) setRead({ error }) })
    return () => { active = false }
  }, [kind, selection, userId, admin, restricted])
  useEffect(() => { if (read.data) content.current?.focus() }, [read.data])

  function reset(next?: Selection, date = baseDate) {
    form.setInitialValues({ ...initial, date })
    form.reset()
    setPicker(false)
    setAdvance(false)
    setRead({})
    setFailure(undefined)
    setSelection(next)
  }
  function select(item: FollowUpTarget, token: string) {
    if (item.id !== target?.id) confirmLeave(() => reset({ target: item, token }))
  }
  function next(data: FollowUpTargets) {
    const item = nextFollowUp(kind, data.planned, saved.current)
    if (item) reset({ target: item, token: data.requestToken })
    else setAdvance(false)
  }
  function changeKind(value: FollowUpKind) {
    if (value === kind) return
    confirmLeave(() => {
      saved.current.clear()
      reset()
      setKind(value)
    })
  }
  function reload() {
    if (!selection || locked.current) return
    setRead({})
    setFailure(undefined)
    setPicker(false)
    setSelection({ ...selection, staleVersion: failure?.staleVersion ?? selection.staleVersion })
  }

  async function submit(mode: 'save' | 'continue') {
    if (locked.current || disabled || !selection || !read.data) return
    const draft = form.getValues()
    const errors = followUpErrors(draft, read.data.contacts, t)
    if (errors.contactId) form.setFieldValue('contactId', null)
    form.setErrors(errors)
    const invalid = Object.keys(errors)[0]
    if (invalid || !draft.date) {
      requestAnimationFrame(() => form.getInputNode(invalid || 'date')?.focus())
      return
    }
    locked.current = true
    setSaving(mode)
    setFailure(undefined)
    try {
      await saveFollowUp(kind, selection.target.id, draft, read.data, selection.token)
    } catch (reason) {
      if (kind === 'customer' && draft.contactId && isHttpStatus(reason, 400)) {
        setFailure({ message: text('请刷新后核对所选联系人和跟进内容。', 'Reload and check the selected contact and follow-up.'), recheck: true })
      } else if (kind === 'project' && isConflictError(reason)) {
        setFailure({ message: text('项目已更新。请刷新记录，核对后再保存。输入已保留。', 'The project changed. Reload and review before saving. Your edits are kept.'),
          recheck: true, staleVersion: read.data.version })
      } else if (isResourceUnavailable(reason)) {
        setRead({ error: reason })
        setRevision((value) => value + 1)
      } else {
        setFailure({ message: getApiErrorMessage(reason, text('未能确认保存结果，请刷新记录核对后再试。', 'Save not confirmed. Check the latest records before retrying.')),
          recheck: !isHttpStatus(reason, 400) })
      }
      requestAnimationFrame(() => feedback.current?.focus())
      return
    } finally {
      locked.current = false
      setSaving(undefined)
    }

    // Once the append succeeds, a failed refresh must never be presented as a failed write.
    const { id, name } = selection.target
    void mutate((key) => affectedByFollowUp(kind, id, key), undefined, { revalidate: false })
    onSaved()
    notifications.show({ color: 'teal', message: text(`已保存「${name}」的跟进记录`, `Follow-up saved for ${name}`) })
    if (mode === 'save') return commit(onClose)
    saved.current.add(id)
    setBaseDate(draft.date)
    reset(undefined, draft.date)
    setAdvance(kind !== 'customer')
    setRevision((value) => value + 1)
  }

  const empty = text('请选择左侧的跟进对象', 'Choose a record on the left')
  return <DraggableModal opened title={text('新增跟进', 'Add follow-up')} size="min(69rem, 90vw)" busy={busy}
    onClose={close} closeOnEscape={!busy && !picker} closeOnClickOutside={!busy && !picker} withCloseButton={!busy}>
    <Stack gap="md" miw={0}>
      <Group justify="space-between" gap="xs">
        <SegmentedControl<FollowUpKind> value={kind} onChange={changeKind} aria-label={text('跟进类型', 'Follow-up type')} data={[
          { value: 'project', label: text('项目跟进', 'Projects') },
          { value: 'customer', label: text('客户跟进', 'Customers') },
          ...(canUseChannels ? [{ value: 'channel' as const, label: text('渠道跟进', 'Channels') }] : []),
        ]} />
        <Text size="sm" c="dimmed">{week.start} – {week.end}</Text>
      </Group>
      <div className={classes.workspace}>
        <FollowUpTargetsPane key={`${kind}/${revision}`} kind={kind} week={week} userId={userId} canUseChannels={canUseChannels}
          selectedId={target?.id} select={select} onReady={advance ? next : undefined} />
        <form className={classes.editor} noValidate onSubmit={(event) => { event.preventDefault(); void submit('save') }}>
          <Stack key={target?.id} gap="sm" className={classes.scroll}>
            {restricted ? <Alert color="orange">{text('当前账号没有渠道权限。', 'Channel access is unavailable.')}</Alert>
              : !target ? <Empty appearance="panel" title={empty} /> : <>
              <Stack gap={2}>
                <Text fw={600}>{target.name}</Text>
                {target.customerName && <Text size="sm" c="dimmed">{target.customerName} · {target.code}</Text>}
              </Stack>
              {read.error ? <RetryNotice onRetry={reload} retryLabel={text('重新读取', 'Reload')}>
                {unavailable ? text('该对象已不允许跟进或已被删除，请重新选择。', 'This record was removed or is no longer writable.')
                  : text('未能读取跟进资料，输入已保留。', 'Unable to load follow-up data. Your input is safe.')}
              </RetryNotice> : !read.data ? <WorkspacePending /> : <>
                {outsideWeek(form.values.date, week) && <Alert color="orange" role="status">
                  {text('本次跟进不计入当前查看周期。', 'This follow-up falls outside the selected week.')}
                </Alert>}
                {failure && <div tabIndex={-1} ref={feedback}>
                  {failure.recheck ? <RetryNotice retryLabel={text('刷新跟进记录', 'Reload follow-ups')} onRetry={reload}>{failure.message}</RetryNotice>
                    : <Alert color="red" role="alert">{failure.message}</Alert>}
                </div>}
                <FollowUpFields kind={kind} context={read.data} form={form} contentRef={content} onPickerChange={setPicker} />
              </>}
            </>}
          </Stack>
          <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={text('保存', 'Save')}
            saving={saving === 'save'} submitDisabled={disabled} secondaryAction={
              <Button type="button" variant="light" loading={saving === 'continue'} disabled={disabled}
                onClick={() => void submit('continue')}>{text('保存并继续', 'Save and continue')}</Button>
            } />
        </form>
      </div>
    </Stack>
  </DraggableModal>
}
