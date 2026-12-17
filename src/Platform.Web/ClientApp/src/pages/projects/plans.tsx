import { Plans } from '@Features/marketing'
import MarketWorkspace from '@Features/projects/public/MarketWorkspace'

export default function ProjectPlans() {
  return <MarketWorkspace section="plans">{() => <Plans inProjects />}</MarketWorkspace>
}
