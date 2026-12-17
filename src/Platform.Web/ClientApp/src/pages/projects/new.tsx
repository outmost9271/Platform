import MarketWorkspace from '@Features/projects/public/MarketWorkspace'
import { Portfolio } from '@Features/projects/public/Portfolio'

export default function NewProject() {
  return <MarketWorkspace section="projects">{(meta) => <Portfolio meta={meta} direct />}</MarketWorkspace>
}
