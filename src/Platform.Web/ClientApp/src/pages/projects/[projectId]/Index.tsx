import { useParams } from 'react-router'
import { isUuid } from '@Shared/utils/uuid'
import Error404 from '../../[...all]'
import MarketWorkspace from '@Features/projects/public/MarketWorkspace'
import ProjectFile from '@Features/projects/public/ProjectFile'

export default function Project() {
  const { projectId = '' } = useParams()
  if (!isUuid(projectId)) return <Error404 />
  const id = projectId.toLowerCase()
  return <MarketWorkspace section="detail">{(meta) => <ProjectFile key={id} id={id} meta={meta} />}</MarketWorkspace>
}
