import { Accordion, Group, SimpleGrid, Stack, Text } from '@mantine/core'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { ProjectDetail, ProjectSummary } from '../api/projectApi'
import css from './Journey.module.css'

export function SourceStage({ project }: { project: ProjectSummary }) {
  const text = useBilingualText()
  if (!project.sourceStage && !project.sourceId) return null
  return <Text span display="block" size="xs" c="dimmed">{text('原阶段：', 'Source stage: ')}{project.sourceStage || '—'}</Text>
}

export function ProjectSource({ project }: { project: ProjectDetail }) {
  const text = useBilingualText()
  const { sourceId, sourceStage, sourceStatus, sourceType, sourceIssue, sourceFields } = project
  if (!sourceId && !sourceStage && !sourceStatus && !sourceType && !sourceIssue && !sourceFields?.length) return null
  const fields = [
    { label: text('来源编号', 'Source ID'), value: sourceId },
    { label: text('原状态', 'Source status'), value: sourceStatus },
    { label: text('原类型', 'Source type'), value: sourceType },
    ...(sourceFields ?? []),
  ]
  return <Accordion style={{ gridColumn: '1 / -1' }}>
    <Accordion.Item value="source" style={{ borderBottom: 0 }}>
      <Accordion.Control px={0}>
        <Group component="span" gap="sm">
          <Text span size="sm" fw={500}>{text('来源信息', 'Source information')}</Text>
          <SourceStage project={project} />
          {sourceIssue && <Text span size="sm" className={css.prose}>{sourceIssue}</Text>}
        </Group>
      </Accordion.Control>
      <Accordion.Panel>
        <SimpleGrid cols={2} spacing="sm">
          {fields.map(({ label, value }, index) => <Stack key={`${label}-${index}`} gap={2}>
            <Text size="xs" c="dimmed">{label}</Text>
            <Text size="sm" className={css.prose}>{value || '—'}</Text>
          </Stack>)}
        </SimpleGrid>
      </Accordion.Panel>
    </Accordion.Item>
  </Accordion>
}
