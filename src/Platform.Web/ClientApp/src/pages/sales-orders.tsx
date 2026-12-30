import { Alert, Button } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePermission } from '@App/session/useUser'
import { SalesOrdersWorkspace } from '@Features/salesOrders'
import { ReadError, WorkspacePending } from '@Shared/layout/ReadFeedback'

export default function SalesOrders() {
  const { t } = useTranslation()
  const title = t('common.tab.sales_orders')
  usePageTitle(title)
  const session = usePermission()
  const location = useLocation()
  const [denied, setDenied] = useState(false)

  function content() {
    if (session.status === 'pending') return <WorkspacePending />
    if (session.status === 'unavailable') return (
      <ReadError error={session.error} loading={session.isValidating} retry={() => void session.mutate()} />
    )
    if (session.status === 'anonymous') return <Alert>
      <Button component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>
        {t('salesOrders.login')}
      </Button>
    </Alert>
    if (denied || !session.user?.userId || !session.allows('salesOrders.access')) {
      return <Alert color="orange">{t('salesOrders.forbidden')}</Alert>
    }
    return <SalesOrdersWorkspace key={session.user.userId} onDenied={() => {
      setDenied(true)
      void session.mutate()
    }} />
  }

  return <WorkspacePage title={title}>{content()}</WorkspacePage>
}
