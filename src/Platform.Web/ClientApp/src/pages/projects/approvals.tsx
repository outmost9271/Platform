import MarketWorkspace from '@Components/projects/MarketWorkspace'
import ReviewInbox from '@Components/projects/ReviewInbox'

export default function Approvals() {
  return <MarketWorkspace section="approvals">{(meta) => <ReviewInbox meta={meta} />}</MarketWorkspace>
}
