import { Button, SimpleGrid, Stack, Textarea, TextInput } from '@mantine/core'
import { useState, type FormEvent } from 'react'
import { projectChoices, projectsBaseUrl } from '@Features/projects/public/customerRecords'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { useWorkspaceGuard } from '@Shared/layout/WorkspaceGuard'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { useActionConfirmation } from '@Shared/ui/ConfirmRowAction'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { FormActions } from '@Shared/ui/FormActions'
import { useBoardRead } from '../hooks/useBoardRead'
import { targetStages, workErrors, workLimit, type NamedRecord, type Period, type ProjectItem, type WorkItem } from '../model/plans'
import { FollowUpTargetSelect, PlanProjectSelect } from './FollowUpTargets'
import type { Dimension } from './PlanGroup'
import { usePlanStages } from './WeeklyItems'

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
    case 'opportunities': return { ...customer, name: '' }
    case 'projects': return { id: '', name: '', currentStage: 0, targetStage: 0, stagePath: [], description: '' }
    case 'breakthroughs': return { ...customer, contacts: [] }
  }
}

export function WeeklyItemEditor({ userId, week, dimension, index, original, projects, savedProjects, onClose, onConfirm }: {
  userId: string; week: Period; dimension: Dimension; index: number; original?: WorkItem
  projects: ProjectItem[]; savedProjects: ProjectItem[]; onClose: () => void; onConfirm: (item: WorkItem, remove?: boolean) => void
}) {
  const text = useBilingualText()
  const labels = useWorkLabels()[dimension]
  const [initial] = useState(() => original ?? emptyItem(dimension))
  const [item, setItem] = useState(initial)
  const [submitted, setSubmitted] = useState(false)
  const [picker, setPicker] = useState(false)
  const { confirmLeave } = useWorkspaceGuard(JSON.stringify(initial) !== JSON.stringify(item), false)
  const remove = useActionConfirmation()
  const stages = usePlanStages('id' in item)
  const customerId = 'contacts' in item && item.customerId
  const people = useBoardRead<NamedRecord[]>(customerId ? `${projectsBaseUrl}/contacts?customerId=${encodeURIComponent(customerId)}` : null,
    userId, false)
  const available = !people.error && !people.isValidating ? people.data : undefined
  const contacts = projectChoices(available, 'contacts' in item ? item.contacts : [], text('已失效', 'Unavailable'))
  const blocked = Boolean(customerId && (!available?.length || contacts.invalid)) || ('id' in item && !stages.ready)
  const errors = workErrors(item, projects, index)
  const dropdown = { onDropdownOpen: () => setPicker(true), onDropdownClose: () => setPicker(false) }
  const close = () => confirmLeave(onClose)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (blocked) return
    setSubmitted(true)
    if (Object.values(errors).some(Boolean)) {
      const form = event.currentTarget
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled), [data-error] input:not(:disabled)')?.focus())
      return
    }
    const description = item.description.trim()
    if ('id' in item || 'contacts' in item) onConfirm({ ...item, description })
    else onConfirm({ ...item, name: item.name.trim(), description })
  }

  return <DraggableModal opened title={original ? labels.edit : labels.add} size="lg" onClose={close}
    returnFocus={false} closeOnEscape={!picker} closeOnClickOutside={!picker}>
    <form noValidate onSubmit={submit}>
      <Stack gap="md">
        {'id' in item ? <>
          <PlanProjectSelect userId={userId} selected={item.id ? item : undefined} onPickerChange={setPicker}
            error={errors.duplicate ? text('该项目已在周计划中', 'Already in this plan')
              : submitted && errors.project ? text('请选择项目', 'Choose a project') : undefined}
            select={(choice) => {
              // A saved project's original stage is immutable even if it has since advanced.
              const saved = savedProjects.find((project) => project.id === choice.id)
              const project = saved ?? choice
              const keepGoal = project.id === item.id && project.currentStage === item.currentStage && targetStages(project).includes(item.targetStage)
              setItem({ ...project, targetStage: keepGoal ? item.targetStage : 0, description: item.description })
            }} />
          <SimpleGrid cols={2} spacing="sm">
            <TextInput readOnly label={text('当前阶段', 'Starting stage')} value={item.id ? stages.label(item.currentStage) : ''}
              placeholder={text('选择项目后自动带入', 'Filled in after selection')} />
            <AppSelect {...dropdown} required label={text('目标阶段', 'Target stage')} disabled={!item.id || !stages.ready}
              placeholder={text('选择要推进到的阶段', 'Choose a target stage')} allowDeselect={false}
              value={item.targetStage ? String(item.targetStage) : null} onChange={(value) => setItem({ ...item, targetStage: Number(value) })}
              data={targetStages(item).map((stage) => ({ value: String(stage), label: stages.label(stage) }))}
              error={submitted && item.id && errors.stage && text('请选择目标阶段', 'Choose a target stage')} />
          </SimpleGrid>
          {stages.feedback}
        </> : <>
          <FollowUpTargetSelect scope={{ week }} userId={userId} onPickerChange={setPicker}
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
          </> : <TextInput label={text('商机名称', 'Opportunity name')} required maxLength={200} value={item.name}
            onChange={(event) => setItem({ ...item, name: event.currentTarget.value })}
            error={submitted && errors.name && text('请填写商机名称', 'Enter an opportunity name')} />}
        </>}
        <Textarea label={text('描述', 'Description')} required autosize minRows={4} maxRows={8} maxLength={1000}
          value={item.description} onChange={(event) => setItem({ ...item, description: event.currentTarget.value })}
          error={submitted && errors.description && text('请填写描述', 'Enter a description')} />
        <FormActions cancelLabel={text('取消', 'Cancel')} onCancel={close} submitLabel={text('确定', 'Confirm')} submitDisabled={blocked}
          secondaryAction={original && <Button type="button" color="red" variant="light" onClick={() => remove({
            action: 'delete', title: text('从周计划移除？', 'Remove from weekly plan?'),
            message: text('保存周计划后，此项安排将被移除。', 'This item will be removed when you save the plan.'),
            onConfirm: () => onConfirm(original, true),
          })}>{text('从计划移除', 'Remove from plan')}</Button>} />
      </Stack>
    </form>
  </DraggableModal>
}
