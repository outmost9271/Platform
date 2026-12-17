import MarketWorkspace from '@Features/projects/public/MarketWorkspace'
import ReviewInbox from '@Features/projects/public/ReviewInbox'

export default function Approvals() {
  return <MarketWorkspace section="approvals">{(meta) => <ReviewInbox meta={meta} />}</MarketWorkspace>
}
