import { Button, SimpleGrid, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useState, type FormEvent, type ReactNode } from 'react'
import { projectChoices, projectsBaseUrl } from '@Features/projects/public/customerRecords'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { formatWan, wanNumber, wanToYuan } from '@Shared/utils/currency'
import { useBoardRead } from '../hooks/useBoardRead'
import {
  maxPlanAmount, opportunityAmountError, targetStages, workErrors, workLimit,
  type NamedRecord, type Period, type PlanWork, type ProjectItem, type WorkItem,
} from '../model/plans'
import { FollowUpTargetSelect, PlanProjectSelect } from './FollowUpTargets'
import type { Dimension } from './PlanGroup'
import { usePlanStages } from './PlanItems'

export function useWorkLabels() {
  const text = useBilingualText()
  return {
    opportunities: { add: text('新增商机', 'Add opportunity'), edit: text('编辑商机', 'Edit opportunity') },
    projects: { add: text('新增项目推进', 'Add project'), edit: text('编辑项目推进', 'Edit project target') },
    breakthroughs: { add: text('新增关键人突破', 'Add key contacts'), edit: text('编辑关键人突破', 'Edit key contacts') },
  }
}

function emptyItem(dimension: Dimension): WorkItem {
  const customer = { customerId: '', customerName: '', description: '' }
  switch (dimension) {
    case 'opportunities': return { ...customer, name: '', amount: 0 }
    case 'projects': return { id: '', name: '', currentStage: 0, targetStage: 0, stagePath: [], description: '' }
    case 'breakthroughs': return { ...customer, contacts: [] }
  }
}

// Refresh the linked record without overwriting user input. A changed path invalidates even a still reachable goal.
function currentItem(draft: WorkItem, live?: WorkItem): WorkItem {
  if (!live) return draft
  if ('id' in live && 'id' in draft) {
    const samePath = live.currentStage === draft.currentStage && live.stagePath.join() === draft.stagePath.join()
    return { ...live, description: draft.description, targetStage: samePath ? draft.targetStage : 0 }
  }
  if ('customerId' in live && 'customerId' in draft) return { ...draft, customerName: live.customerName }
  return draft
}

export function PlanItemEditor({ userId, period, dimension, index, original, carry, work, savedProjects, onClose, onConfirm }: {
  userId: string; period: Period; dimension: Dimension; index: number; original?: WorkItem
  carry?: { prefill: WorkItem; error: ReactNode; checking: boolean; duplicate: (item: WorkItem) => boolean }
  work: PlanWork; savedProjects: ProjectItem[]; onClose: () => void; onConfirm: (item: WorkItem, remove?: boolean) => void
}) {
  const text = useBilingualText()
  const labels = useWorkLabels()[dimension]
  const [initial] = useState(() => original ?? carry?.prefill ?? emptyItem(dimension))
  const [draft, setItem] = useState(initial)
  const initialAmount = 'amount' in initial && (original || carry) ? wanNumber(initial.amount) : ''
  const [amount, setAmount] = useState(initialAmount)
  const item = currentItem(draft, carry?.prefill)
  const [submitted, setSubmitted] = useState(false)
  const [picker, setPicker] = useState(false)
  const { confirmLeave } = useWorkspaceGuard(amount !== initialAmount || JSON.stringify(initial) !== JSON.stringify(draft), false)
  const remove = useActionConfirmation()
  const stages = usePlanStages('id' in item)
  const customerId = 'contacts' in item && item.customerId
  const people = useBoardRead<NamedRecord[]>(customerId ? `${projectsBaseUrl}/contacts?customerId=${encodeURIComponent(customerId)}` : null,
    userId, false)
  const available = !people.error && !people.isValidating ? people.data : undefined
  const contacts = projectChoices(available, 'contacts' in item ? item.contacts : [], text('已失效', 'Unavailable'))
  const duplicate = carry?.duplicate(item)
  const blocked = Boolean(customerId && (!available?.length || contacts.invalid)) || ('id' in item && !stages.ready)
    || Boolean(duplicate || carry?.checking || carry?.error)
  const errors = workErrors(item, work.projects, index)
  const amountError = 'amount' in item && opportunityAmountError(amount, work.opportunityItems, index)
  const amountMessages = {
    required: text('请填写商机金额', 'Enter an opportunity amount'),
    integer: text('商机金额须为非负整数（万元）', 'Enter a non-negative whole number in units of CNY 10,000'),
    total: text(`商机金额合计不能超过 ${formatWan(maxPlanAmount)}`, 'Total opportunity amount cannot exceed 999999.999999 units of CNY 10,000'),
  }
  const dropdown = { onDropdownOpen: () => setPicker(true), onDropdownClose: () => setPicker(false) }
  const close = () => confirmLeave(onClose)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (blocked) return
    setSubmitted(true)
    if (amountError || Object.values(errors).some(Boolean)) {
      const form = event.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled), [data-error] input:not(:disabled)')?.focus())
      return
    }
    const description = item.description.trim()
    if (carry && 'contacts' in item) onConfirm({ ...item, contacts: contacts.select(contacts.value), description })
    else if ('id' in item || 'contacts' in item) onConfirm({ ...item, description })
    else onConfirm({ ...item, name: item.name.trim(), amount: wanToYuan(amount), description })
  }

  const title = carry ? text('从上期带入', 'Carry over from previous plan') : original ? labels.edit : labels.add
  return <DraggableModal opened title={title} size="lg" onClose={close}
    returnFocus={false} closeOnEscape={!picker} closeOnClickOutside={!picker}>
    <form noValidate onSubmit={submit}>
      <Stack gap="md">
        {'id' in item ? <>
          {carry ? <TextInput readOnly label={text('项目', 'Project')} value={item.code ? `${item.name} · ${item.code}` : item.name} />
            : <PlanProjectSelect userId={userId} selected={item.id ? item : undefined} onPickerChange={setPicker}
              error={errors.duplicate ? text('该项目已在本期计划中', 'Already in this plan')
                : submitted && errors.project ? text('请选择项目', 'Choose a project') : undefined}
              select={(choice) => {
                // A saved project's original stage is immutable even if it has since advanced.
                const saved = savedProjects.find((project) => project.id === choice.id)
                const project = saved ?? choice
                const keepGoal = project.id === item.id && project.currentStage === item.currentStage && targetStages(project).includes(item.targetStage)
                setItem({ ...project, targetStage: keepGoal ? item.targetStage : 0, description: item.description })
              }} />}
          <SimpleGrid cols={2} spacing="sm">
            <TextInput readOnly label={text('当前阶段', 'Starting stage')} value={item.id ? stages.label(item.currentStage) : ''}
              placeholder={text('选择项目后自动带入', 'Filled in after selection')} />
            <AppSelect {...dropdown} data-autofocus={carry ? true : undefined} required label={text('目标阶段', 'Target stage')} disabled={!item.id || !stages.ready}
              placeholder={text('选择要推进到的阶段', 'Choose a target stage')} allowDeselect={false}
              value={item.targetStage ? String(item.targetStage) : null} onChange={(value) => setItem({ ...item, targetStage: Number(value) })}
              data={targetStages(item).map((stage) => ({ value: String(stage), label: stages.label(stage) }))}
              error={submitted && item.id && errors.stage && text('请选择目标阶段', 'Choose a target stage')} />
          </SimpleGrid>
          {stages.feedback}
        </> : <>
          {carry ? <TextInput readOnly label={text('客户', 'Customer')} value={item.customerName} />
            : <FollowUpTargetSelect scope={{ period }} userId={userId} onPickerChange={setPicker}
              selected={item.customerId ? { id: item.customerId, name: item.customerName } : undefined}
              error={submitted && errors.customer ? text('请选择客户', 'Choose a customer') : undefined}
              select={({ id, name }) => {
                if (item.customerId === id) return
                const customer = { customerId: id, customerName: name }
                setItem('contacts' in item ? { ...item, ...customer, contacts: [] } : { ...item, ...customer })
              }} />}
          {'contacts' in item ? <>
            <AppMultiSelect key={item.customerId} {...dropdown} label={text('联系人', 'Contacts')} required aria-required searchable
              clearable openOnFocus={false} disabled={!available?.length} loading={people.isValidating} hidePickedOptions={contacts.invalid}
              data={contacts.data} value={contacts.value} maxValues={workLimit} onChange={(ids) => setItem({ ...item, contacts: contacts.select(ids) })}
              placeholder={!item.customerId ? text('请先选择客户', 'Choose a customer first') : contacts.value.length ? undefined
                : text('选择一位或多位联系人', 'Select one or more contacts')}
              nothingFoundMessage={text('没有匹配的联系人', 'No matching contacts')}
              error={contacts.invalid ? text('请移除已失效的联系人', 'Remove unavailable contacts')
                : available?.length === 0 ? text('该客户还没有联系人，请先在客户资料中添加。', 'Add contacts to this customer first.')
                : submitted && item.customerId && errors.contacts && text('请至少选择一位联系人', 'Choose at least one contact')} />
            {people.error && <ReadError error={people.error} retry={() => void people.mutate()} loading={people.isValidating} />}
          </> : <>
            <TextInput data-autofocus={carry ? true : undefined} label={text('商机名称', 'Opportunity name')} required maxLength={200} value={item.name}
              onChange={(event) => setItem({ ...item, name: event.currentTarget.value })}
              error={submitted && errors.name && text('请填写商机名称', 'Enter an opportunity name')} />
            <TextInput label={text('商机金额（万元）', 'Opportunity amount (CNY 10,000)')} required inputMode="numeric"
              placeholder={text('填写非负整数', 'Enter a non-negative integer')} value={amount} onChange={(event) => setAmount(event.currentTarget.value)}
              error={submitted && amountError && amountMessages[amountError]} />
          </>}
        </>}
        <Textarea data-autofocus={carry && 'contacts' in item || undefined} label={text('描述', 'Description')} required autosize minRows={4} maxRows={8} maxLength={1000}
          value={item.description} onChange={(event) => setItem({ ...item, description: event.currentTarget.value })}
          error={submitted && errors.description && text('请填写描述', 'Enter a description')} />
        {carry?.error}
        {duplicate && <Text size="sm" c="red" role="alert">{text('该事项已在本期计划中', 'This item is already in this plan.')}</Text>}
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={carry ? text('加入草稿', 'Add to draft') : text('确定', 'Confirm')} submitDisabled={blocked}
          secondaryAction={original && <Button type="button" color="red" variant="light" onClick={() => remove({
            action: 'delete', title: text('从计划移除？', 'Remove from plan?'),
            message: text('保存计划后，此项安排将被移除。', 'This item will be removed when you save the plan.'),
            onConfirm: () => onConfirm(original, true),
          })}>{text('从计划移除', 'Remove from plan')}</Button>} />
      </Stack>
    </form>
  </DraggableModal>
}
