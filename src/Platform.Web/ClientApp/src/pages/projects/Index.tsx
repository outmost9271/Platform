import MarketWorkspace from '@Components/projects/MarketWorkspace'
import { Portfolio } from '@Components/projects/Portfolio'

export default function Projects() {
  return <MarketWorkspace section="projects">{(meta) => <Portfolio meta={meta} />}</MarketWorkspace>
}
