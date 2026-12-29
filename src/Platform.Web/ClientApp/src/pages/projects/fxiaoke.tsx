import FxiaokeProjects from '@Features/projects/public/FxiaokeProjects'
import MarketWorkspace from '@Features/projects/public/MarketWorkspace'

export default function Fxiaoke() {
  return <MarketWorkspace section="fxiaoke">{(meta) => <FxiaokeProjects userId={meta.userId} />}</MarketWorkspace>
}
