import { useNavigate, useSearchParams } from 'react-router'
import MarketWorkspace from '@Components/projects/MarketWorkspace'
import { LeadPool } from '@Components/projects/Portfolio'
import { LinkedEntry } from '@Components/projects/ProjectEntry'

export default function Leads() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const id = params.get('convert')
  return <MarketWorkspace section="leads">{(meta) => id ?
    <LinkedEntry key={id} leadId={id} meta={meta} onClose={() => void navigate('/projects/leads', { replace: true })} /> :
    <LeadPool meta={meta} />}</MarketWorkspace>
}
