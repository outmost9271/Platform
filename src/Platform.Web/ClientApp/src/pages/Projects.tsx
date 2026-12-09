import { WithNavBar } from '@Components/WithNavbar'
import { ProjectsWorkspace } from '@Components/projects/ProjectsWorkspace'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function Projects() {
  usePageTitle('项目管理')
  return (
    <WithNavBar width="94%">
      <ProjectsWorkspace />
    </WithNavBar>
  )
}
