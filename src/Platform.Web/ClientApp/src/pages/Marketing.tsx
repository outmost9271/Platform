import { mdiCalendarMonthOutline, mdiViewDashboardOutline } from '@mdi/js'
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
      icon: mdiViewDashboardOutline,
    },
    {
      tabKey: 'weekly-monthly',
      label: t('common.tab.plan_management'),
      icon: mdiCalendarMonthOutline,
    },
  ]
  const selected = searchParams.get('tab')
  const active = Math.max(0, tabs.findIndex((tab) => tab.tabKey === selected))
  usePageTitle(tabs[active].label)

  return (
    <WorkspacePage title={title} navigation={{
      tabs,
      active,
      onTabChange: (index, key) => {
        if (index !== active) setSearchParams(key === 'board' ? {} : { tab: key })
      },
    }}>
      <Plans board={active === 0} />
    </WorkspacePage>
  )
}
