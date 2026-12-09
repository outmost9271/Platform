import { useTranslation } from 'react-i18next'
import { ProjectCreateView } from '@Components/projects/ProjectCreateView'
import { ProjectsShell } from '@Components/projects/ProjectsShell'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function NewProjectPage() {
  const { t } = useTranslation()
  usePageTitle(t('projects.create.title'))

  return (
    <ProjectsShell activeTab="projects">
      {(metadata) => <ProjectCreateView metadata={metadata} />}
    </ProjectsShell>
  )
}
