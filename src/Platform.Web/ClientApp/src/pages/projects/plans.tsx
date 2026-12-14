import { Plans } from '@Components/marketing/Plans'
import MarketWorkspace from '@Components/projects/MarketWorkspace'

export default function ProjectPlans() {
  return <MarketWorkspace section="plans">{() => <Plans inProjects />}</MarketWorkspace>
}
