import { Badge, Button, Group, ScrollArea, Stack, Table, Text, Textarea } from '@mantine/core'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { AppMultiSelect, AppSelect } from '@Shared/ui/AppSelect'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { usePlanLabels } from '../hooks/usePlanLabels'
import { candidates, checkDecision, projectCheck, type Decision, type Evidence, type ReviewInput, type ReviewKind } from '../model/review'
import { usePlanGroups } from './PlanGroup'
import { usePlanStages } from './PlanItems'
import classes from '../Plans.module.css'

type RowProps = { data: Evidence; row: Decision; readOnly: boolean; change: (row: Decision) => void }

function Matching({ data, row, readOnly, change, draft }: RowProps & { draft: ReviewInput }) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const taken = new Set(draft.decisions.filter((item) => item !== row).flatMap((item) => item.projectIds))
  const options = candidates(data, row.index).map((d) => {
    const label = `${d.name} · ${d.date} · ${money(d.amount)}`
    return { value: d.id, label: label + (taken.has(d.id) ? text('（已匹配）', ' (in use)') : ''), disabled: taken.has(d.id) }
  })
  const hint = text('同客户、本期本人负责的新增项目，可多选', 'New projects for this customer owned by you; multiple allowed')
  if (readOnly) return <Text size="sm">{options.filter((item) => row.projectIds.includes(item.value)).map((item) => item.label).join('；') || text('未落实', 'Not matched')}</Text>
  if (!options.length) return <Text c="dimmed" size="sm">{text('本期没有该客户名下由你负责的新增项目。', 'No eligible project for this customer.')}</Text>
  return <AppMultiSelect label={text('匹配实际项目', 'Linked projects')} placeholder={row.projectIds.length ? undefined : hint}
    searchable clearable data={options} value={row.projectIds} onChange={(projectIds) => change({ ...row, projectIds })} />
}

function Stage({ data, row, label }: { data: Evidence; row: Decision; label: (stage: number) => string }) {
  const text = useBilingualText()
  const target = data.plan.projects[row.index]
  const { stage, result, rolledBack, pathChanged, followUps, mine, lastDate } = data.projects[row.index]
  const { reached } = projectCheck(data, row.index)
  const resultName = result === 'won' ? text('赢单', 'Won') : result === 'lost' ? text('输单', 'Lost') : result === 'invalid' ? text('无效', 'Invalid') : ''
  const progress = pathChanged ? text('流程已变化', 'Path changed') : !stage ? text('历史阶段无法核验', 'Stage unverifiable')
    : !reached ? text('未达阶段', 'Below target') : stage === target.targetStage ? text('阶段已达成', 'Stage reached') : text('超额推进', 'Beyond target')
  return <Stack gap={6}>
    <Group gap="lg" fz="sm">
      <Text inherit>{text('原计划：', 'Plan: ')}{label(target.currentStage)} → {label(target.targetStage)}</Text>
      <Text inherit>{text('截至本期：', 'As of period: ')}{stage ? label(stage) : '—'}{resultName && ` · ${resultName}`}</Text>
      <Badge variant="light" color={reached ? 'teal' : 'orange'}>{progress}</Badge>
      {rolledBack && <Badge variant="light" color="orange">{text('本期有回退', 'Rollback')}</Badge>}
    </Group>
    <Text size="sm" c="dimmed">{text(`跟进 ${followUps} 次 · 本人录入 ${mine} 次 · 他人录入 ${followUps - mine} 次`,
      `${followUps} follow-ups · ${mine} logged by you · ${followUps - mine} by others`)}
      {lastDate && text(` · 最近 ${lastDate}`, ` · Latest ${lastDate}`)}</Text>
  </Stack>
}

function Effects({ data, row, readOnly, change }: RowProps) {
  const text = useBilingualText()
  const contacts = data.contacts[row.index]
  const { covered } = checkDecision(data, row)
  const outcomes = [
    { value: 'achieved', label: text('已实现预期目标', 'Goal achieved'), disabled: covered !== contacts.length },
    { value: 'contacted', label: text('已建立联系，尚未达成', 'Contact made, goal not reached'), disabled: !covered },
    { value: 'stalled', label: text('未取得实质进展', 'No substantial progress') },
    { value: 'changed', label: text('联系人离职或变更', 'Contact changed') },
    { value: 'other', label: text('其他', 'Other') },
  ]
  return <>
    <BusinessTable layout="fixed" tabularNums aria-label={text('关键人覆盖情况', 'Coverage by contact')}>
      <Table.Thead><Table.Tr><Table.Th>{text('关键人', 'Contact')}</Table.Th><Table.Th>{text('最近跟进', 'Latest')}</Table.Th>
        <Table.Th>{text('本人 / 他人录入', 'You / others')}</Table.Th><Table.Th>{text('覆盖情况', 'Coverage')}</Table.Th></Table.Tr></Table.Thead>
      <Table.Tbody>{contacts.map((contact) => <Table.Tr key={contact.id}>
        <Table.Td>{contact.name}</Table.Td><Table.Td>{contact.lastDate ?? '—'}</Table.Td>
        <Table.Td>{contact.mine} / {contact.followUps - contact.mine}</Table.Td>
        <Table.Td>{contact.mine ? text('已覆盖', 'Covered') : contact.followUps ? text('仅他人录入', 'Others only') : text('未覆盖', 'Missing')}</Table.Td>
      </Table.Tr>)}</Table.Tbody>
    </BusinessTable>
    {readOnly ? <Text size="sm">{text('突破效果：', 'Outcome: ')}{outcomes.find((item) => item.value === row.outcome)?.label}</Text>
      : <AppSelect label={text('实际突破效果', 'Actual outcome')} required placeholder={text('请确认跟进效果', 'Select outcome')}
        data={outcomes} value={row.outcome || null} onChange={(outcome) => change({ ...row, outcome: outcome ?? '' })} />}
  </>
}

function Disposition({ row, data, readOnly, change, previous }: RowProps & { previous?: Decision }) {
  const text = useBilingualText()
  const { joint, needsAction, jointOnly, effectMissing } = checkDecision(data, row)
  if (!needsAction || effectMissing) return null
  const actions = [
    { value: 'carry', label: text('延续下期', 'Carry forward') }, { value: 'adjust', label: text('调整计划', 'Adjust plan') },
    { value: 'stop', label: text('不再跟进', 'Stop pursuing') }, { value: 'handoff', label: text('已由他人承接', 'Handed off') },
    { value: 'other', label: text('其他', 'Other') },
  ]
  const collaboration = { value: 'joint', label: text('协作处理', 'Team effort') }
  if (joint) actions.push(collaboration)
  if (readOnly) return <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
    {actions.find((item) => item.value === row.action)?.label} · {row.reason}</Text>
  return <Stack gap={6}>
    <Group align="flex-start" gap="sm" grow>
      <AppSelect required label={text('处理方式', 'Disposition')} placeholder={text('请选择', 'Select')}
        data={jointOnly ? [collaboration] : actions} allowDeselect={!jointOnly} value={row.action || null}
        onChange={(action) => change({ ...row, action: action ?? '' })} />
      <Textarea required flex={2} label={text('原因或协作说明', 'Reason or contribution')} autosize minRows={1} maxRows={5} maxLength={1000}
        placeholder={text('简述情况及下一步安排', 'What happened and what comes next?')}
        value={row.reason} onChange={(event) => change({ ...row, reason: event.currentTarget.value })} />
    </Group>
    {row.action === 'carry' && <Text c="dimmed" size="xs">{text('填写下期计划时可选择带入，不会自动改写下期计划。', 'Pick this up in the next plan. Nothing is copied automatically.')}</Text>}
    {previous && !row.action && !row.reason && previous.action && previous.reason.trim() && previous.action !== 'joint' &&
      <Button variant="subtle" size="compact-sm" style={{ alignSelf: 'flex-start' }} type="button"
        onClick={() => change({ ...row, action: previous.action, reason: previous.reason })}>{text('沿用上一项处理方式和说明', 'Use preceding disposition and reason')}</Button>}
  </Stack>
}

export function ReviewWork({ data, kind, draft, readOnly, change }: Omit<RowProps, 'row'> & { kind: ReviewKind; draft: ReviewInput }) {
  const text = useBilingualText()
  const { money } = usePlanLabels()
  const groups = usePlanGroups()
  const stages = usePlanStages(kind === 'projects' && !!data.projects.length)
  const rows = draft.decisions.filter((d) => d.kind === kind)
  const tips = {
    opportunities: text('同客户且名称唯一一致时预选，提交前可调整。一个实际项目只能匹配一项计划。', 'Unique same-name matches are preselected. Assign each project only once.'),
    projects: text('跟进和达成目标阶段分别核对。仅他人录入时，请说明本人参与情况。', 'Activity and stage are separate. Explain your role if only others logged activity.'),
    breakthroughs: text('可合并多次关键人跟进。全部覆盖后，仍需确认实际效果。', 'Multiple contacts can be covered across follow-ups. Confirm the actual outcome.'),
  }
  return <Stack gap="sm">
    <Text fw={600}>{groups[kind].label} · {rows.length}</Text>
    {!readOnly && <Text size="sm" c="dimmed">{tips[kind]}</Text>}
    {stages.feedback}
    <ScrollArea.Autosize mah="max(16rem, 100dvh - 22rem)" offsetScrollbars="y" scrollbarSize={5}>
    {rows.map((row, index) => {
      const target = kind === 'opportunities' ? data.plan.opportunityItems[index] : data.plan[kind][index]
      const name = 'name' in target ? target.name : target.customerName
      const state = checkDecision(data, row)
      const props = { data, row, change, readOnly }
      return <Stack className={classes.reviewItem} key={index} gap="sm" data-review-row={index} tabIndex={-1}>
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" fw={600}>{index + 1}. {name}
            {'amount' in target && ` · ${target.customerName} · ${text('计划金额', 'Planned amount')} ${money(target.amount)}`}
          </Text>
          <Group gap="xs" wrap="nowrap">
            {kind === 'breakthroughs' && <Text size="sm" c="dimmed" textWrap="nowrap">{text('覆盖', 'Covered')} {state.covered}/{data.contacts[index].length}</Text>}
            {kind === 'opportunities' && !!row.projectIds.length && <Badge variant="light">{text(`匹配 ${row.projectIds.length} 个`, `${row.projectIds.length} matched`)}</Badge>}
            <Badge variant="light" color={state.missing ? 'orange' : 'teal'}>{state.missing ? text('待核对', 'Review') : text('已核对', 'Checked')}</Badge>
          </Group>
        </Group>
        <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{target.description}</Text>
        {kind === 'opportunities' ? <Matching {...props} draft={draft} /> : kind === 'projects' ? <Stage {...props} label={stages.label} /> : <Effects {...props} />}
        <Disposition {...props} previous={rows[index - 1]} />
      </Stack>
    })}
    </ScrollArea.Autosize>
  </Stack>
}
