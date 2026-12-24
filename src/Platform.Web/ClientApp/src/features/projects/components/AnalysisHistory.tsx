import { Button, Group, Stack, Table, Text, Title } from '@mantine/core'
import { mdiHistory } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useState, type ReactNode } from 'react'
import useSWR from 'swr'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'
import { BusinessTable } from '@Shared/ui/BusinessTable'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import { formatDateTime } from '@Shared/utils/businessDate'
import { readArchive, readHistory } from '../api/analysisApi'
import type { ProjectMetadata } from '../api/projectApi'
import { analysisGroups, analysisSummary, winOutlook, type ArchiveRef } from '../model/analysis'
import { useAnalysisLabels } from '../model/analysisLabels'
import { getStageName, useStageText } from '../model/projectLabels'
import { AnalysisScore } from './AnalysisOverview'
import css from './ProjectAnalysis.module.css'

const options = { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 0 }

function ArchiveDialog({ entry, meta, close }: { entry: ArchiveRef; meta: ProjectMetadata; close: () => void }) {
  const text = useBilingualText()
  const labels = useAnalysisLabels()
  const stageText = useStageText()
  const { data, error, mutate, isValidating } = useSWR(['analysis-archive', meta.userId, entry.projectId, entry.version], () => readArchive(entry), options)
  return <DraggableModal opened title={text('历史存档', 'Archived analysis')} size="min(58rem, 95%)" onClose={close}>
    {error ? <ReadError error={error} retry={() => void mutate()} loading={isValidating} /> : !data ? <WorkspacePending /> :
      <Stack gap="md">
        <Title order={3} fz="var(--app-section-title-size)">{data.name}</Title>
        <Group justify="space-between">
          <Text size="sm" c="dimmed">{formatDateTime(data.time)} · {data.userName} · {stageText(getStageName(meta.stages, data.stage, ''))}</Text>
          <AnalysisScore goals={analysisSummary(data.items).goals} />
        </Group>
        <BusinessTable aria-label={text('存档内容', 'Archived details')} layout="fixed">
          <Table.Thead><Table.Tr>
            <Table.Th scope="col" w="20%">{text('分析要素', 'Factor')}</Table.Th>
            <Table.Th scope="col">{text('信息录入', 'Details')}</Table.Th>
            <Table.Th scope="col" w="17%" ta="center">{text('目标是否达成', 'Goal achieved')}</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>{analysisGroups.map(({ keys }) => keys.map(key => {
            const item = data.items[key]
            return <Table.Tr key={key}>
              <Table.Th scope="row">{labels.fields[key].title}</Table.Th>
              <Table.Td className={css.answer}>{item?.text || '—'}</Table.Td>
              <Table.Td ta="center">{item?.achieved ? text('是', 'Yes') : text('否', 'No')}</Table.Td>
            </Table.Tr>
          }))}</Table.Tbody>
        </BusinessTable>
      </Stack>}
  </DraggableModal>
}

interface Props {
  projectId: string
  meta: ProjectMetadata
  version: number
  refreshId: number
  feedback: ReactNode
  busy: boolean
  actions: (archiveReady: boolean) => ReactNode
}

export function AnalysisHistory({ projectId, meta, version, refreshId, feedback, busy, actions }: Props) {
  const text = useBilingualText()
  const [selected, select] = useState<number>()
  const request = useSWR(['analysis-history', projectId, meta.userId, version, refreshId], () => readHistory(projectId), options)
  const archives = request.error ? undefined : request.data?.archives
  return <Stack gap="xs" className={css.commands}>
    {feedback}
    {request.error && <ReadError error={request.error} retry={() => void request.mutate()} loading={request.isValidating} />}
    <Group gap="sm">
      <Group gap={6} wrap="nowrap">
        <Icon path={mdiHistory} size={0.85} aria-hidden />
        <Text size="sm" fw={600}>{text('历史存档', 'Archives')}{archives?.length ? ` (${archives.length})` : ''}</Text>
      </Group>
      <div className={css.timeline} inert={busy || undefined}>
        {!archives ? <Text size="sm" c="dimmed">{request.error ? text('存档读取失败', 'Archives unavailable') : text('正在读取…', 'Loading…')}</Text> :
          !archives.length ? <Text size="sm" c="dimmed">{text('暂无存档记录', 'No archives yet')}</Text> : archives.map(entry =>
            <Button key={entry.version} size="compact-sm" variant="light" aria-haspopup="dialog" onClick={() => select(entry.version)}
              aria-label={text(`查看存档 ${entry.version}，${formatDateTime(entry.time)}`, `View archive ${entry.version}, ${formatDateTime(entry.time)}`)}>
              {formatDateTime(entry.time)} · {winOutlook(entry.goals).score}
            </Button>)}
      </div>
      {actions(!!archives && archives[0]?.version !== version)}
    </Group>
    {selected !== undefined && <ArchiveDialog entry={{ projectId, version: selected }} meta={meta} close={() => select(undefined)} />}
  </Stack>
}
