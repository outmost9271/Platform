import { Badge, Group, Radio, ScrollArea, Stack, Text, Textarea, Title } from '@mantine/core'
import { mdiCheck } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppSelect } from '@Shared/ui/AppSelect'
import { Empty } from '@Shared/ui/Empty'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { candidates, checkDecision, reasonLimit, type Decision, type Evidence, type ReviewInput, type ReviewKind } from '../model/review'
import { usePlanGroups } from './PlanGroup'
import { PlanProjectLink, usePlanStages } from './PlanItems'
import classes from '../Plans.module.css'

type Props = { kind: ReviewKind; data: Evidence; draft: ReviewInput; validate: boolean; change: (row: Decision) => void }

function Matching({ data, row, claimed, change }: Pick<Props, 'data' | 'change'> & { row: Decision; claimed: Set<string> }) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const options = candidates(data, row.index).map((deal) => {
    const disabled = claimed.has(deal.id) && row.projectId !== deal.id
    const label = `${deal.name} · ${deal.date} · ${Number.isFinite(deal.amount) ? money(deal.amount) : '—'}`
    return { value: deal.id, label: disabled ? label + text('（已匹配）', ' (in use)') : label, disabled }
  })
  if (!options.length) return <Text c="dimmed" size="sm">
    {text('本期该客户没有由你负责的新增项目。', 'No new projects for this customer were assigned to you this period.')}
  </Text>
  return <AppSelect label={text('匹配实际项目', 'Matching project')} placeholder={text('选择一个新增项目', 'Select a new project')}
    searchable clearable allowDeselect={false} data={options} value={row.projectId}
    nothingFoundMessage={text('未找到匹配的项目', 'No matching projects')}
    onChange={(projectId) => change({ ...row, projectId })} />
}

export function ReviewWork({ kind, data, draft, validate, change }: Props) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const { label, icon } = usePlanGroups()[kind]
  const { plan } = data
  const rows = draft.decisions.filter((row) => row.kind === kind)
  const stages = usePlanStages(kind === 'projects' && !!rows.length)
  if (!rows.length) return <Empty appearance="compact" mdiPath={icon} title={text(`本期未安排${label}`, `No ${label.toLowerCase()} planned for this period`)} />
  const claimed = new Set(rows.flatMap((row) => row.projectId ? [row.projectId] : []))
  const tips = {
    opportunities: text('请选择同一客户本期新增且由你负责的项目。每个项目只能匹配一项商机。',
      'Select a project created this period for the same customer and owned by you. Each project can be used only once.'),
    projects: text('本期有跟进，且实际阶段不低于记录阶段和目标阶段，才算完成。进入「项目完结」阶段不等于「已完结」。',
      'Completion requires a follow-up this period and an actual stage at or above both the recorded and target stages. Projects in the closing stage are still open.'),
    breakthroughs: text('本期所有联系人均有成功的关键人突破跟进，才算完成。',
      'Every listed contact needs a successful key contact follow-up this period.'),
  }
  return <Stack gap="xs">
    <Stack gap={4}>
      <Title order={3} fz="var(--app-section-title-size)" fw={600}>
        {label}<Text span size="sm" c="dimmed" fw={400}> · {rows.length}</Text>
      </Title>
      <Text size="sm" c="dimmed">{tips[kind]}</Text>
    </Stack>
    {stages.feedback}
    <ScrollArea.Autosize mah="max(16rem, 100dvh - 21rem)" offsetScrollbars="y" scrollbarSize={5}>
      {rows.map((row) => {
        const { index } = row
        const target = kind === 'opportunities' ? plan.opportunityItems[index] : plan[kind][index]
        const status = checkDecision(plan, row)
        const actionError = validate && status.missingAction
        const reasonError = row.reason.length > reasonLimit ? text('原因说明不能超过 1000 字', 'Use at most 1,000 characters')
          : validate && status.invalidReason && text('请填写原因说明', 'Explain why this was not completed')
        return <Stack key={index} className={classes.reviewItem} gap="xs">
          <Group justify="space-between" align="flex-start" gap="xs">
            <Text fw={600} miw={0} flex="1 1 16rem">
              <Text span inherit c="dimmed" fw={400}>{index + 1}. </Text>
              {'id' in target ? <PlanProjectLink period={plan} id={target.id} name={target.name} />
                : 'name' in target ? target.name : target.customerName}
              {'amount' in target && <Text span size="sm" fw={400} c="dimmed"> · {target.customerName} · {money(target.amount)}</Text>}
            </Text>
            <Badge variant="light" mt={2} color={status.completed ? undefined : status.missing ? 'orange' : 'gray'}
              leftSection={status.completed && <Icon path={mdiCheck} size={0.6} aria-hidden />}>
              {status.completed ? text('已完成', 'Completed') : status.missing ? text('未完成 · 待说明', 'Incomplete · Reason needed')
                : text('未完成 · 已说明', 'Incomplete · Explained')}
            </Badge>
          </Group>
          <Text size="sm" className={classes.description}>{target.description}</Text>
          {'id' in target ? <div className={classes.evidence}>
            <span>{text('记录阶段：', 'Recorded stage: ')}<b>{stages.label(target.currentStage)}</b></span>
            <span>{text('目标阶段：', 'Target stage: ')}<b>{stages.label(target.targetStage)}</b></span>
            <span>{text('实际阶段：', 'Actual stage: ')}<b>{target.actualStage === null ? '—' : stages.label(target.actualStage)}</b></span>
            <span>{text('本期跟进：', 'Follow-up: ')}<b>{target.followUpDate ?? text('未跟进', 'None')}</b></span>
          </div> : 'contacts' in target ? <div className={classes.evidence}>
            <span>{text('联系人：', 'Contacts: ')}<b>{target.contacts.map((contact) => contact.name).join(text('、', ', '))}</b></span>
            <span>{target.followUpDate ? text(`全部成功跟进 · ${target.followUpDate}`, `All reached · ${target.followUpDate}`)
              : text('尚未全部成功跟进', 'Not all contacts reached')}</span>
          </div> : <Matching row={row} data={data} claimed={claimed} change={change} />}
          {!status.completed && <Group align="flex-start" gap="lg">
            {kind === 'opportunities' && <Radio.Group required label={text('未完成原因', 'Reason for non-completion')}
              value={row.action} onChange={(action) => change({ ...row, action })}
              error={actionError && text('请选择未完成原因', 'Select a reason')}>
              <Group gap="md" mt="xs">
                <Radio required aria-invalid={actionError} value="adjust" label={text('调整计划', 'Adjust plan')} />
                <Radio required aria-invalid={actionError} value="stop" label={text('不在跟进', 'Stop following up')} />
              </Group>
            </Radio.Group>}
            <Textarea required miw={0} flex="1 1 18rem" label={text('原因说明', 'Explanation')} autosize minRows={1} maxRows={6}
              maxLength={reasonLimit} error={reasonError} value={row.reason}
              onChange={(event) => change({ ...row, reason: event.currentTarget.value })} />
          </Group>}
        </Stack>
      })}
    </ScrollArea.Autosize>
  </Stack>
}
