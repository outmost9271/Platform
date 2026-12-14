import MarketWorkspace from '@Components/projects/MarketWorkspace'
import { Portfolio } from '@Components/projects/Portfolio'

export default function NewProject() {
  return <MarketWorkspace section="projects">{(meta) => <Portfolio meta={meta} direct />}</MarketWorkspace>
}
