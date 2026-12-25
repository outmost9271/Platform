import { mdiStar } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { ProjectSummary } from '../api/projectApi'

export function ProjectName({ project }: { project: Pick<ProjectSummary, 'name' | 'isImportant'> }) {
  const text = useBilingualText()
  if (!project.isImportant) return project.name
  const label = text('重要项目', 'Important project')
  return <>
    <span role="img" aria-label={label} title={label}>
      <Icon path={mdiStar} size="1.2em" aria-hidden
        color="light-dark(var(--mantine-color-yellow-9), var(--mantine-color-yellow-5))"
        style={{ verticalAlign: '-0.2em', marginInlineEnd: '0.25em' }} />
    </span>
    {project.name}
  </>
}
