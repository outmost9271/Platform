import { Button, Stack } from '@mantine/core'
import { mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { WithNavBar } from '@Components/WithNavbar'
import { ProductLinesWorkspace } from '@Components/productLines/ProductLinesWorkspace'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function ProductLines() {
  const { t } = useTranslation()
  const ticketListSearch: unknown = useLocation().state?.ticketListSearch
  const search = typeof ticketListSearch === 'string' && new URLSearchParams(ticketListSearch).get('section') === 'service-tickets'
    ? ticketListSearch : 'section=service-tickets'
  usePageTitle(t('productLines.title'))
  return (
    <WithNavBar width="90%">
      <Stack pt="md" gap="lg">
        <Button
          component={Link}
          to={{ pathname: '/reports', search }}
          variant="subtle"
          leftSection={<Icon path={mdiArrowLeft} size={0.8} />}
          style={{ alignSelf: 'flex-start' }}
        >
          {t('serviceTickets.back')}
        </Button>
        <ProductLinesWorkspace />
      </Stack>
    </WithNavBar>
  )
}
