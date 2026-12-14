import { useParams } from 'react-router'
import MarketWorkspace from '@Components/projects/MarketWorkspace'
import ProjectFile from '@Components/projects/ProjectFile'

export default function Project() {
  const { projectId = '' } = useParams()
  return <MarketWorkspace section="detail">{(meta) => <ProjectFile key={projectId} id={projectId} meta={meta} />}</MarketWorkspace>
}
