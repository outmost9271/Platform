import { Anchor, Table, Text } from '@mantine/core'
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
import type { Period, PlanWork, WorkItem } from '../model/plans'
import classes from '../Plans.module.css'
import { planWorkspace } from '../public/planLinks'
import { usePlanGroups, type Dimension } from './PlanGroup'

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

export function PlanProjectLink({ period, id, name }: { period: Period; id: string; name: string }) {
  const { state } = useLocation()
  const restored = state?.marketPlan
  const target = useRef<HTMLAnchorElement>(null)
  useEffect(() => { target.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return <Anchor component={Link} inherit to={`/projects/${id}?view=follow-ups`}
    state={{ listKey: state?.listKey, marketPlan: { workspace: planWorkspace, kind: period.kind, start: period.start, review: true, id } }}
    ref={restored?.review && restored.id === id ? target : undefined}>{name}</Anchor>
}

export function planItems(work: PlanWork, dimension: Dimension): WorkItem[] {
  return dimension === 'opportunities' ? work.opportunityItems : work[dimension]
}

export function PlanItems({ dimension, work, edit, returnIndex }: {
  dimension: Dimension; work: PlanWork; edit: (index: number) => void; returnIndex?: number
}) {
  const text = useBilingualText()
  const items = planItems(work, dimension)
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
  if (!items.length) return <Empty appearance="compact" mdiPath={icon} title={text(`暂未安排${label}`, `No ${label.toLowerCase()} planned`)} />
  return <>
    {stages.feedback}
    <div className={table.wide}>
      <BusinessTable variant="clickable" className={classes.items} layout="fixed" stickyHeader tabularNums={opportunity} aria-label={label}>
        <Table.Thead><Table.Tr>
          <Table.Th scope="col" w="25%">{title}</Table.Th>
          {project ? <><Table.Th scope="col" w="15%">{current}</Table.Th><Table.Th scope="col" w="15%">{goal}</Table.Th></>
            : <Table.Th scope="col" w="25%">{related}</Table.Th>}
          {opportunity && <Table.Th scope="col" w="20%" ta="right">{amount}</Table.Th>}
          <Table.Th scope="col">{description}</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>{items.map((item, index) => {
          const name = 'name' in item ? item.name : item.customerName
          return <Table.Tr key={index}>
            <Table.Td className={table.full}>
              <TableTrigger data-autofocus={returnIndex === index || undefined} onClick={() => edit(index)}>{name}</TableTrigger>
            </Table.Td>
            {'id' in item ? <>
              <Table.Td data-label={current} c="dimmed">{stages.label(item.currentStage)}</Table.Td>
              <Table.Td data-label={goal}>{stages.label(item.targetStage)}</Table.Td>
            </> : <Table.Td data-label={related}>{'contacts' in item ? item.contacts.map((c) => c.name).join('、') : item.customerName}</Table.Td>}
            {'amount' in item && <Table.Td data-label={amount} ta="right" fw={600}>{money(item.amount)}</Table.Td>}
            <Table.Td data-label={description} className={table.full}>
              <Text size="sm" className={classes.description}>{item.description}</Text>
            </Table.Td>
          </Table.Tr>
        })}</Table.Tbody>
      </BusinessTable>
    </div>
  </>
}
