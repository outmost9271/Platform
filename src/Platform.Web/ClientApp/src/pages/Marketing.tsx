import { mdiCalendarMonthOutline, mdiViewDashboardOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { Plans } from '@Features/marketing'

export default function Marketing() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const title = t('common.tab.marketing')
  const tabs = [
    {
      tabKey: 'board',
      label: t('common.tab.planning_board'),
      icon: <Icon path={mdiViewDashboardOutline} size={0.85} aria-hidden="true" />,
    },
    {
      tabKey: 'weekly-monthly',
      label: t('common.tab.weekly_monthly_plans'),
      icon: <Icon path={mdiCalendarMonthOutline} size={0.85} aria-hidden="true" />,
    },
  ]
  const selected = searchParams.get('tab')
  const active = Math.max(0, tabs.findIndex((tab) => tab.tabKey === selected))
  usePageTitle(tabs[active].label)

  return (
    <WorkspacePage title={title} navigation={{
      tabs,
      active,
      onTabChange: (_, key) => setSearchParams(key === 'board' ? {} : { tab: key }),
    }}>
      <Plans board={active === 0} />
    </WorkspacePage>
  )
}
