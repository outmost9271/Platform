import { Badge, Table, Text } from '@mantine/core'
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import useSWR from 'swr'
import type { ProjectMetadata } from '@Features/projects/public/contracts'
import { getStageName, projectsBaseUrl, useStageText } from '@Features/projects/public/customerRecords'
import { loadModule } from '@Shared/api/moduleApi'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError } from '@Shared/layout/ReadFeedback'
import { BusinessTable, TableTrigger } from '@Shared/ui/BusinessTable'
import { Empty } from '@Shared/ui/Empty'
import table from '@Shared/styles/ResponsiveTable.module.css'
import { usePlanLabels } from '../hooks/usePlanLabels'
import type { Period, Plan, PlanWork, WorkItem } from '../model/plans'
import { planWorkspace } from '../public/planLinks'
import { usePlanGroups, type Dimension } from './PlanGroup'
import classes from '../Plans.module.css'

export function usePlanStages(enabled: boolean) {
  const text = useBilingualText()
  const stageText = useStageText()
  const request = useSWR(enabled ? `${projectsBaseUrl}/metadata` : null, loadModule<ProjectMetadata>, {
    keepPreviousData: false, shouldRetryOnError: false, refreshInterval: 0,
  })
  const { data, error } = request
  return {
    ready: !!data && !error,
    label: (stage: number) => data && stage ? stageText(getStageName(data.stages, stage, text('项目完结', 'Closed'))) : '—',
    feedback: error && <ReadError error={error} retry={() => void request.mutate()} loading={request.isValidating} />,
  }
}

export function PlanProjectLink({ period, dimension, id, name }: {
  period: Period; dimension: 'opportunities' | 'projects'; id: string; name: string
}) {
  const { state } = useLocation()
  const restored = state?.marketPlan
  const target = useRef<HTMLAnchorElement>(null)
  useEffect(() => { target.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return <Link className={classes.target} to={`/projects/${id}${dimension === 'projects' ? '?view=follow-ups' : ''}`}
    state={{ listKey: state?.listKey, marketPlan: { workspace: planWorkspace, kind: period.kind, start: period.start, dimension, id } }}
    ref={restored?.dimension === dimension && restored.id === id ? target : undefined}>{name}</Link>
}

export function planItems(work: PlanWork, dimension: Dimension): WorkItem[] {
  return dimension === 'opportunities' ? work.opportunityItems : work[dimension]
}

// In edit mode the whole row reopens its draft. In view mode only projects link out.
export function PlanItems({ dimension, ...props }: { dimension: Dimension } & (
  { work: PlanWork; edit: (index: number) => void; returnIndex?: number } | { work: Plan; edit?: undefined }
)) {
  const text = useBilingualText()
  const items = planItems(props.work, dimension)
  const project = dimension === 'projects'
  const opportunity = dimension === 'opportunities'
  const stages = usePlanStages(project && !!items.length)
  const { label, icon } = usePlanGroups()[dimension]
  const { money } = usePlanLabels()
  const title = project ? text('项目名称', 'Project') : opportunity ? text('商机名称', 'Opportunity') : text('客户', 'Customer')
  const related = opportunity ? text('客户', 'Customer') : text('联系人', 'Contacts')
  const amount = text('商机金额', 'Opportunity amount')
  const current = text('起始阶段', 'Starting stage')
  const goal = text('目标阶段', 'Target stage')
  const description = text('描述', 'Description')
  const status = !props.edit && !opportunity ? text('完成状态', 'Status') : null
  if (!items.length) return <Empty appearance="compact" mdiPath={icon} title={text(`暂未安排${label}`, `No ${label.toLowerCase()} planned`)} />
  return <>
    {stages.feedback}
    <div className={table.wide}>
      <BusinessTable variant={props.edit || project ? 'clickable' : 'plain'} layout="fixed" stickyHeader tabularNums={opportunity} aria-label={label}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="25%">{title}</Table.Th>
          {project ? <><Table.Th scope="col" w="15%">{current}</Table.Th><Table.Th scope="col" w="15%">{goal}</Table.Th></>
            : <Table.Th scope="col" w="25%">{related}</Table.Th>}
          {opportunity && <Table.Th scope="col" w="20%" ta="right">{amount}</Table.Th>}
          <Table.Th scope="col">{description}</Table.Th>
          {status && <Table.Th scope="col" w={195}>{status}</Table.Th>}
        </Table.Tr></Table.Thead>
        <Table.Tbody>{items.map((item, index) => {
          const name = 'name' in item ? item.name : item.customerName
          const progress = !props.edit && dimension !== 'opportunities' ? props.work[dimension][index] : null
          const completed = progress && ('completed' in progress ? progress.completed : progress.followUpDate != null)
          return <Table.Tr key={index}>
            <Table.Td className={table.full}>
              {props.edit ? <TableTrigger data-autofocus={props.returnIndex === index || undefined} onClick={() => props.edit(index)}>{name}</TableTrigger>
                : 'id' in item ? <PlanProjectLink period={props.work} dimension="projects" id={item.id} name={name} /> : name}
            </Table.Td>
            {'id' in item ? <>
              <Table.Td data-label={current}>{stages.label(item.currentStage)}</Table.Td>
              <Table.Td data-label={goal}>{stages.label(item.targetStage)}</Table.Td>
            </> : <Table.Td data-label={related}>{'contacts' in item ? item.contacts.map((c) => c.name).join('、') : item.customerName}</Table.Td>}
            {'amount' in item && <Table.Td data-label={amount} ta="right">{money(item.amount)}</Table.Td>}
            <Table.Td data-label={description} className={table.full}>
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{item.description}</Text>
            </Table.Td>
            {status && progress && <Table.Td data-label={status}>
              <Badge color={completed ? 'teal' : 'gray'} variant="light">{completed ? text('已完成', 'Done') : text('未完成', 'Open')}</Badge>
              {'actualStage' in progress
                ? <Text size="sm">{text('实际阶段', 'Actual stage')}：{progress.actualStage == null ? '—' : stages.label(progress.actualStage)}</Text>
                : progress.followUpDate && <Text size="sm">{progress.followUpDate}</Text>}
            </Table.Td>}
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
  </>
}
