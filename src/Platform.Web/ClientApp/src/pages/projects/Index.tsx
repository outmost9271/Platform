import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { ApprovalSettingsView } from '@Components/projects/ApprovalSettingsView'
import { ApprovalsWorkbenchView } from '@Components/projects/ApprovalsWorkbenchView'
import { LeadsWorkspaceView } from '@Components/projects/LeadsWorkspaceView'
import { ProjectDetailWorkspace } from '@Components/projects/ProjectDetailWorkspace'
import { ProjectsListView } from '@Components/projects/ProjectsListView'
import { ProjectsShell, type ProjectsTabKey } from '@Components/projects/ProjectsShell'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function ProjectsIndexPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const projectId = searchParams.get('project')
  const tabParam = searchParams.get('tab')

  const activeTab: ProjectsTabKey =
    tabParam === 'leads' ? 'leads' : tabParam === 'approvals' || tabParam === 'settings' ? 'approvals' : 'projects'

  usePageTitle(
    projectId
      ? t('projects.detail.title')
      : tabParam === 'leads'
        ? t('projects.tabs.leads')
        : tabParam === 'approvals'
          ? t('projects.tabs.approvals')
          : tabParam === 'settings'
            ? t('projects.settings.title')
            : t('projects.title')
  )

  return (
    <ProjectsShell activeTab={activeTab}>
      {(metadata) => {
        if (projectId) return <ProjectDetailWorkspace key={projectId} projectId={projectId} metadata={metadata} />
        if (tabParam === 'leads') return <LeadsWorkspaceView metadata={metadata} />
        if (tabParam === 'approvals') return <ApprovalsWorkbenchView metadata={metadata} />
        if (tabParam === 'settings') return <ApprovalSettingsView metadata={metadata} />
        return <ProjectsListView metadata={metadata} />
      }}
    </ProjectsShell>
  )
}
