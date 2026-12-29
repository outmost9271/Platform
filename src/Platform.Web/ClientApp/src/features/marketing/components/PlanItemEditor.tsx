import { Button, SimpleGrid, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useState, type FormEvent } from 'react'
import { projectChoices, projectsBaseUrl } from '@Features/projects/public/customerRecords'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { wanNumber, wanToYuan } from '@Shared/utils/currency'
import { useBoardRead } from '../hooks/useBoardRead'
import {
  chooseProject, maxPlanAmount, opportunityAmountError, targetStages, workErrors, workLimit,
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

export function PlanItemEditor({ userId, period, dimension, index, original, work, savedProjects, onClose, onConfirm }: {
  userId: string; period: Period; dimension: Dimension; index: number; original?: WorkItem
  work: PlanWork; savedProjects: ProjectItem[]; onClose: () => void; onConfirm: (item: WorkItem, remove?: boolean) => void
}) {
  const text = useBilingualText()
  const labels = useWorkLabels()[dimension]
  const [initial] = useState(() => original ?? emptyItem(dimension))
  const [item, setItem] = useState(initial)
  const initialAmount = original && 'amount' in original ? wanNumber(original.amount) : ''
  const [amount, setAmount] = useState(initialAmount)
  const [submitted, setSubmitted] = useState(false)
  const [picker, setPicker] = useState(false)
  const { confirmLeave } = useWorkspaceGuard(amount !== initialAmount || JSON.stringify(initial) !== JSON.stringify(item), false)
  const remove = useActionConfirmation()
  const stages = usePlanStages('id' in item)
  const customerId = 'contacts' in item && item.customerId
  const people = useBoardRead<NamedRecord[]>(customerId ? `${projectsBaseUrl}/contacts?customerId=${encodeURIComponent(customerId)}` : null,
    userId, false)
  const available = !people.error && !people.isValidating ? people.data : undefined
  const contacts = projectChoices(available, 'contacts' in item ? item.contacts : [], text('已失效', 'Unavailable'))
  const retained = 'id' in item && !item.restart && savedProjects.some(({ id }) => id === item.id)
  const blocked = Boolean(customerId && (!available?.length || contacts.invalid)) || ('id' in item && !stages.ready)
  const errors = workErrors(item, work.projects, index)
  const amountError = 'amount' in item && opportunityAmountError(amount, work.opportunityItems, index)
  const maxWan = wanNumber(maxPlanAmount)
  const amountMessages = {
    required: text('请填写商机金额', 'Enter an opportunity amount'),
    invalid: text(`请输入 0 至 ${maxWan} 万元，最多六位小数`, `Enter 0–${maxWan} with up to six decimal places`),
    total: text(`商机金额合计不能超过 ${maxWan} 万元`, `Total opportunity amount cannot exceed ${maxWan} units of CNY 10,000`),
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
    if ('id' in item || 'contacts' in item) onConfirm({ ...item, description })
    else onConfirm({ ...item, name: item.name.trim(), amount: wanToYuan(amount), description })
  }

  const title = original ? labels.edit : labels.add
  return <DraggableModal opened title={title} size="lg" onClose={close}
    returnFocus={false} closeOnEscape={!picker} closeOnClickOutside={!picker}>
    <form noValidate onSubmit={submit}>
      <Stack gap="md">
        {'id' in item ? <>
          <PlanProjectSelect userId={userId} selected={item.id ? item : undefined} onPickerChange={setPicker}
            error={errors.duplicate ? text('该项目已在本期计划中', 'Already in this plan')
              : submitted && errors.project ? text('请选择未完结项目', 'Choose an open project') : undefined}
            select={(choice) => setItem(chooseProject(choice, item, work.projects, savedProjects))} />
          <SimpleGrid cols={2} spacing="sm">
            <TextInput readOnly label={retained ? text('首次保存时阶段', 'Stage at first save') : text('当前阶段', 'Current stage')}
              value={item.id ? stages.label(item.currentStage) : ''} placeholder={text('选择项目后自动显示', 'Shown after selection')} />
            <AppSelect {...dropdown} required label={text('目标阶段', 'Target stage')} disabled={!item.id || !stages.ready}
              placeholder={text('选择要推进到的阶段', 'Choose a target stage')} allowDeselect={false}
              value={item.targetStage ? String(item.targetStage) : null} onChange={(value) => setItem({ ...item, targetStage: Number(value) })}
              data={targetStages(item).map((stage) => ({ value: String(stage), label: stages.label(stage) }))}
              error={submitted && item.id && errors.stage && text('请选择目标阶段', 'Choose a target stage')} />
          </SimpleGrid>
          {item.id && <Text size="sm" c="dimmed">{retained
            ? text('沿用首次保存时的阶段和流程。如需更新，请移除后重新添加。', 'The original stage and path are retained. Remove and re-add this project to update them.')
            : text('当前阶段仅供参考，以保存计划时的实际阶段为准。', 'The stage shown is for reference. The actual stage is recorded when you save the plan.')}</Text>}
          {stages.feedback}
        </> : <>
          <FollowUpTargetSelect scope={{ period }} userId={userId} onPickerChange={setPicker}
            selected={item.customerId ? { id: item.customerId, name: item.customerName } : undefined}
            error={submitted && errors.customer ? text('请选择客户', 'Choose a customer') : undefined}
            select={({ id, name }) => {
              if (item.customerId === id) return
              const customer = { customerId: id, customerName: name }
              setItem('contacts' in item ? { ...item, ...customer, contacts: [] } : { ...item, ...customer })
            }} />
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
            <TextInput label={text('商机名称', 'Opportunity name')} required maxLength={200} value={item.name}
              onChange={(event) => setItem({ ...item, name: event.currentTarget.value })}
              error={submitted && errors.name && text('请填写商机名称', 'Enter an opportunity name')} />
            <TextInput label={text('商机金额（万元）', 'Opportunity amount (CNY 10,000)')} required inputMode="decimal"
              placeholder={text('最多六位小数，可填 0', 'Up to six decimal places, including zero')} value={amount}
              onChange={(event) => setAmount(event.currentTarget.value)}
              error={submitted && amountError && amountMessages[amountError]} />
          </>}
        </>}
        <Textarea label={text('描述', 'Description')} required autosize minRows={4} maxRows={8} maxLength={1000}
          value={item.description} onChange={(event) => setItem({ ...item, description: event.currentTarget.value })}
          error={submitted && errors.description && text('请填写描述', 'Enter a description')} />
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={text('确认', 'Confirm')} submitDisabled={blocked}
          secondaryAction={original && <Button type="button" color="red" variant="light" onClick={() => remove({
            action: 'delete', title: text('从计划移除？', 'Remove from plan?'),
            message: text('保存计划后，此项安排将被移除。', 'This item will be removed when you save the plan.'),
            onConfirm: () => onConfirm(original, true),
          })}>{text('从计划移除', 'Remove from plan')}</Button>} />
      </Stack>
    </form>
  </DraggableModal>
}
