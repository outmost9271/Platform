import { useParams } from 'react-router'
import { ProjectDetailWorkspace } from '@Components/projects/ProjectDetailWorkspace'
import { ProjectsShell } from '@Components/projects/ProjectsShell'

export default function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>()

  return (
    <ProjectsShell activeTab="projects">
      {(metadata) =>
        projectId ? <ProjectDetailWorkspace key={projectId} projectId={projectId} metadata={metadata} /> : null
      }
    </ProjectsShell>
  )
}
