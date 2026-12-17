import ApprovalFlow from '@Features/projects/public/ApprovalFlow'
import MarketWorkspace from '@Features/projects/public/MarketWorkspace'

export default function Settings() {
  return <MarketWorkspace section="settings">{(meta) => <ApprovalFlow meta={meta} />}</MarketWorkspace>
}
