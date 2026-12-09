import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { LeadsWorkspaceView } from '@Components/projects/LeadsWorkspaceView'
import { ProjectsShell } from '@Components/projects/ProjectsShell'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function ProjectLeadsPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const converting = Boolean(searchParams.get('convert'))
  usePageTitle(t(converting ? 'projects.leads.convert_page.title' : 'projects.tabs.leads'))

  return (
    <ProjectsShell activeTab="leads">
      {(metadata) => <LeadsWorkspaceView metadata={metadata} />}
    </ProjectsShell>
  )
}
