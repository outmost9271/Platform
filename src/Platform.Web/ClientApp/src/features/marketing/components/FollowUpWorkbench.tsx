import { Alert, Button, Stack, Text } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { Role } from '@Api'
import { usePermission } from '@App/session/useUser'
import { CustomerFollowUpFields } from '@Features/customers/public/CustomerFollowUpFields'
import { ProjectFollowUpFields, useProjectFollowUpForm } from '@Features/projects/public/ProjectFollowUpFields'
import { getApiErrorMessage, isConflictError, isHttpStatus, isResourceUnavailable } from '@Shared/api/httpError'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { affectedByFollowUp, ProjectFollowUpUnavailableError, ProjectFollowUpVersionError, readFollowUp, saveFollowUp } from '../api/followUpRecords'
import {
  changeFollowUpType, followUpDraft, followUpErrors, hasFollowUpChanges, hasFollowUpChoices, outsidePeriod,
  type BoardFollowUpType, type CustomerSelection, type FollowUpContext, type FollowUpTarget,
} from '../model/followUps'
import type { Period } from '../model/plans'
import { FollowUpFields } from './FollowUpFields'

type Selection = { customer: CustomerSelection; project?: FollowUpTarget; staleVersion?: number }
type Load = { data?: FollowUpContext; error?: unknown; access?: string }

export function FollowUpWorkbench({ userId, period, channelsAllowed, onClose, onSaved }: {
  userId: string; period: Period; channelsAllowed: boolean; onClose: () => void; onSaved: () => void
}) {
  const text = useBilingualText()
  const { t } = useTranslation()
  const { mutate } = useSWRConfig()
  const admin = usePermission().role === Role.Admin
  const [selection, setSelection] = useState<Selection>()
  const [isProject, setIsProject] = useState(false)
  const [loaded, setRead] = useState<Load>({})
  const access = `${userId}/${admin}/${channelsAllowed}`
  const read: Load = loaded.data && access !== loaded.access ? {} : loaded
  const [picker, setPicker] = useState(false)
  const [saving, setSaving] = useState<'save' | 'continue'>()
  const [failure, setFailure] = useState<{ message: string; recheck: boolean; staleVersion?: number }>()
  const [initial] = useState(followUpDraft)
  const [baseDate, setBaseDate] = useState(initial.date!)
  const form = useForm({ name: 'board-follow-up', initialValues: initial })
  const projectForm = useProjectFollowUpForm(baseDate)
  const draft = isProject ? projectForm.draft : form.values
  const kind = isProject ? 'project' : 'customer'
  const type = isProject ? 'project' : form.values.followUpType ?? ''
  const target = isProject ? selection?.project : type ? selection?.customer : undefined
  const editor = useRef<HTMLFormElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const locked = useRef(false)
  const busy = !!saving
  const { confirmLeave, commit } = useWorkspaceGuard(isProject || hasFollowUpChanges(form.values, baseDate), busy)
  const close = () => confirmLeave(onClose)
  const unavailable = read.error instanceof ProjectFollowUpUnavailableError || isResourceUnavailable(read.error)
  const context = read.data
  const disabled = !context || !target || busy || !!failure?.recheck ||
    (isProject ? !context.project : !context.customer || !hasFollowUpChoices(form.values.followUpType, context.customer))

  // The customer, selected project and access scope must still match when the request completes.
  useEffect(() => {
    if (!selection || !target) return
    let active = true
    readFollowUp(selection.customer.id, selection.project?.id, userId, admin, channelsAllowed).then((data) => {
      if (!active) return
      if (selection.staleVersion != null && (!data.project || data.project.version <= selection.staleVersion)) {
        setRead({ error: new ProjectFollowUpVersionError(selection.staleVersion) })
        return
      }
      if (data.project) projectForm.reconcile(data.project)
      setRead({ data, access })
    }, (error) => { if (active) setRead({ error }) })
    return () => { active = false }
  }, [selection, target, userId, admin, channelsAllowed, access])

  function reset(next: Selection, nextType: BoardFollowUpType, keepText = false) {
    const common = keepText ? draft : { date: draft.date, content: '', nextPlan: '' }
    form.setValues(changeFollowUpType(nextType, common))
    form.clearErrors()
    projectForm.reset(common.date, common)
    setIsProject(nextType === 'project')
    setPicker(false)
    setRead({})
    setFailure(undefined)
    setSelection(next)
  }
  function selectCustomer(customer: CustomerSelection) {
    if (!selection) return reset({ customer }, '', true)
    if (selection.customer.id !== customer.id) confirmLeave(() => reset({ customer }, ''))
  }
  function selectType(next: BoardFollowUpType, project?: FollowUpTarget) {
    if (selection && next !== type) reset({ customer: selection.customer, project }, next, true)
  }
  function selectProject(project: FollowUpTarget) {
    if (!selection || selection.project?.id === project.id) return
    const next = { customer: selection.customer, project }
    if (!selection.project || !projectForm.dirty) reset(next, 'project', true)
    else confirmLeave(() => reset(next, 'project'))
  }
  function reload() {
    if (!selection || locked.current) return
    setRead({})
    setFailure(undefined)
    setPicker(false)
    const conflict = read.error instanceof ProjectFollowUpVersionError ? read.error.staleVersion : failure?.staleVersion
    setSelection({ ...selection, staleVersion: Math.max(conflict ?? 0, selection.staleVersion ?? 0) || undefined })
  }

  async function submit(mode: 'save' | 'continue') {
    if (locked.current || disabled || !selection || !target || !context) return
    if (isProject) {
      if (!context.project || !projectForm.validate(context.project)) return
    } else {
      const errors = followUpErrors(form.getValues(), context.customer, t)
      form.setErrors(errors)
      const invalid = Object.keys(errors)[0]
      if (invalid) {
        requestAnimationFrame(() => form.getInputNode(invalid)?.focus())
        return
      }
    }
    if (!draft.date) return
    locked.current = true
    setSaving(mode)
    setFailure(undefined)
    try {
      await saveFollowUp(kind, target.id, draft, context, selection.customer.token)
    } catch (reason) {
      if (isProject && isHttpStatus(reason, 400)) {
        setRead({})
        setSelection({ ...selection })
        setFailure({ message: text('未能保存，请核对最新可选人员和跟进内容后再试。', 'Not saved. Check the available contacts and follow-up details before retrying.'), recheck: false })
      } else if (!isProject && isHttpStatus(reason, 400)) {
        setFailure({ message: text('请刷新后核对所选渠道或联系人及跟进内容。', 'Reload and check the selected channels or contacts and follow-up details.'), recheck: true })
      } else if (isProject && isConflictError(reason)) {
        setFailure({ message: text('项目已更新。请刷新记录，核对后再保存。输入已保留。', 'The project changed. Reload and review before saving. Your edits are kept.'),
          recheck: true, staleVersion: context.project?.version })
      } else if (isResourceUnavailable(reason)) {
        setRead({ error: reason })
      } else {
        setFailure({ message: getApiErrorMessage(reason, text('未能确认保存结果，请在详情页核对跟进记录后再试。', 'Save not confirmed. Check the record’s follow-ups before retrying.')),
          recheck: true })
      }
      requestAnimationFrame(() => feedback.current?.focus())
      return
    } finally {
      locked.current = false
      setSaving(undefined)
    }

    // The open board refreshes separately; revalidate any mounted project picker after invalidation.
    void mutate((key) => affectedByFollowUp(kind, target.id, key), undefined, { revalidate: true })
    onSaved()
    notifications.show({ color: 'teal', message: text(`已保存「${target.name}」的跟进记录`, `Follow-up saved for ${target.name}`) })
    if (mode === 'save') return commit(onClose)
    setBaseDate(draft.date)
    reset({ customer: selection.customer }, '')
    requestAnimationFrame(() => editor.current?.querySelector<HTMLInputElement>('input[data-autofocus]')?.focus())
  }

  return <DraggableModal opened title={text('新增跟进', 'Add follow-up')} size="45rem" busy={busy}
    onClose={close} closeOnEscape={!busy && !picker} closeOnClickOutside={!busy && !picker} withCloseButton={!busy}>
    <form ref={editor} noValidate onSubmit={(event) => { event.preventDefault(); void submit('save') }}>
      <Stack gap="sm" miw={0}>
        <FollowUpFields userId={userId} admin={admin} period={period} customer={selection?.customer} project={selection?.project}
          type={type} date={draft.date} dateError={isProject ? projectForm.submitted && !draft.date && t('customerModules.follow_up.required_date') : form.errors.date}
          selectCustomer={selectCustomer} selectType={selectType} selectProject={selectProject} onPickerChange={setPicker}
          changeDate={(date) => isProject ? projectForm.change({ date }) : form.setFieldValue('date', date)} />
        {outsidePeriod(draft.date, period) && <Alert color="orange" role="status">
          {text('本次跟进不计入当前查看周期。', 'This follow-up falls outside the selected period.')}
        </Alert>}
        {read.error ? <RetryNotice onRetry={reload} retryLabel={text('重新读取', 'Reload')}>
          {unavailable ? text('该对象已不允许跟进或已被删除，请重新选择。', 'This record was removed or is no longer writable.')
            : read.error instanceof ProjectFollowUpVersionError ? text('项目已更新，请重新读取并核对。', 'The project changed. Reload and review it.')
            : text('未能读取跟进资料，输入已保留。', 'Unable to load follow-up data. Your input is safe.')}
        </RetryNotice> : failure && <div tabIndex={-1} ref={feedback}>
          {failure.recheck ? <RetryNotice retryLabel={text('刷新跟进记录', 'Reload follow-ups')} onRetry={reload}>{failure.message}</RetryNotice>
            : <Alert color="red" role="alert">{failure.message}</Alert>}
        </div>}
        {isProject && target && !context && !read.error && <Text size="sm" c="dimmed" role="status">
          {text('正在读取项目联系人…', 'Loading project contacts…')}
        </Text>}
        {isProject ? <ProjectFollowUpFields embedded form={projectForm} options={context?.project} onPickerChange={setPicker} />
          : <CustomerFollowUpFields embedded form={form} options={context?.customer} loadingContacts={!!target && !context && !read.error} onPickerChange={setPicker} />}
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={text('保存', 'Save')}
          saving={saving === 'save'} submitDisabled={disabled} secondaryAction={
            <Button type="button" variant="light" loading={saving === 'continue'} disabled={disabled}
              onClick={() => void submit('continue')}>{text('保存并继续', 'Save and continue')}</Button>
          } />
      </Stack>
    </form>
  </DraggableModal>
}
