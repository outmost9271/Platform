import ApprovalFlow from '@Components/projects/ApprovalFlow'
import MarketWorkspace from '@Components/projects/MarketWorkspace'

export default function Settings() {
  return <MarketWorkspace section="settings">{(meta) => <ApprovalFlow meta={meta} />}</MarketWorkspace>
}
