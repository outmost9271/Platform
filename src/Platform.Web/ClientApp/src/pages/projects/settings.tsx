import { useTranslation } from 'react-i18next'
import { ApprovalSettingsView } from '@Components/projects/ApprovalSettingsView'
import { ProjectsShell } from '@Components/projects/ProjectsShell'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function ProjectApprovalSettingsPage() {
  const { t } = useTranslation()
  usePageTitle(t('projects.settings.title'))

  return (
    <ProjectsShell activeTab="approvals">
      {(metadata) => <ApprovalSettingsView metadata={metadata} />}
    </ProjectsShell>
  )
}
