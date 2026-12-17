import { useLocation, useParams } from 'react-router'
import { isRetiredProjectPath } from '@App/navigation/publicNavigation'
import Error404 from '../../[...all]'
import MarketWorkspace from '@Features/projects/public/MarketWorkspace'
import ProjectFile from '@Features/projects/public/ProjectFile'

export default function Project() {
  const { projectId = '' } = useParams()
  const { pathname } = useLocation()
  if (isRetiredProjectPath(pathname)) return <Error404 />
  return <MarketWorkspace section="detail">{(meta) => <ProjectFile key={projectId} id={projectId} meta={meta} />}</MarketWorkspace>
}
