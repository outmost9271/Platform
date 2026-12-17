import { useParams } from 'react-router'
import MarketWorkspace from '@Features/projects/public/MarketWorkspace'
import ProjectFile from '@Features/projects/public/ProjectFile'

export default function Project() {
  const { projectId = '' } = useParams()
  return <MarketWorkspace section="detail">{(meta) => <ProjectFile key={projectId} id={projectId} meta={meta} />}</MarketWorkspace>
}
