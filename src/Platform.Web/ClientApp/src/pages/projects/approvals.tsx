import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { ApprovalsWorkbenchView } from '@Components/projects/ApprovalsWorkbenchView'
import { ProjectsShell } from '@Components/projects/ProjectsShell'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function ProjectApprovalsPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const reviewing = Boolean(searchParams.get('review'))
  usePageTitle(t(reviewing ? 'projects.approvals.review.title' : 'projects.tabs.approvals'))

  return (
    <ProjectsShell activeTab="approvals">
      {(metadata) => <ApprovalsWorkbenchView metadata={metadata} />}
    </ProjectsShell>
  )
}
