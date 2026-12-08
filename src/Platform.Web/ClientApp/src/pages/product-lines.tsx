import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { WithNavBar } from '@Components/WithNavbar'
import { ProductLinesWorkspace } from '@Components/productLines/ProductLinesWorkspace'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function ProductLines() {
  const { t } = useTranslation()
  const previous: unknown = useLocation().state?.ticketListSearch
  const backSearch = typeof previous === 'string' && new URLSearchParams(previous).get('section') === 'service-tickets'
    ? previous : 'section=service-tickets'
  usePageTitle(t('productLines.title'))
  return <WithNavBar width="90%"><ProductLinesWorkspace backSearch={backSearch} /></WithNavBar>
}
