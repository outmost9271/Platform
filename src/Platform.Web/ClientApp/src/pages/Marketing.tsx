import { mdiAccountGroupOutline, mdiAccountOutline, mdiCalendarMonthOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { Plans, planTabParams } from '@Features/marketing'

export default function Marketing() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const title = t('common.tab.marketing')
  const tabs = [
    { tabKey: 'personal' as const, label: t('common.tab.personal_board'), icon: mdiAccountOutline },
    { tabKey: 'team' as const, label: t('common.tab.team_board'), icon: mdiAccountGroupOutline },
    { tabKey: 'weekly-monthly' as const, label: t('common.tab.plan_management'), icon: mdiCalendarMonthOutline },
  ]
  const selected = searchParams.get('tab')
  const active = Math.max(0, tabs.findIndex((tab) => tab.tabKey === selected))
  const current = tabs[active]
  usePageTitle(current.label)

  return (
    <WorkspacePage title={title} navigation={{
      tabs,
      active,
      onTabChange: (index) => {
        if (index === active) return
        const board = current.tabKey === 'weekly-monthly' ? null : searchParams
        setSearchParams(planTabParams(tabs[index].tabKey, board?.get('date') ?? null, board?.get('kind') ?? null))
      },
    }}>
      <Plans tab={current.tabKey} />
    </WorkspacePage>
  )
}
