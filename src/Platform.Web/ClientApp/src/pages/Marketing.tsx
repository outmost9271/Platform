import { Stack } from '@mantine/core'
import { mdiCalendarMonthOutline, mdiViewDashboardOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { IconTabs } from '@App/layout/IconTabs'
import { WithNavBar } from '@App/layout/WithNavbar'
import { Plans } from '@Features/marketing'
import { usePageTitle } from '@App/navigation/usePageTitle'

export default function Marketing() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabs = [
    {
      tabKey: 'board',
      label: t('common.tab.planning_board'),
      icon: <Icon path={mdiViewDashboardOutline} size={1} aria-hidden="true" />,
    },
    {
      tabKey: 'weekly-monthly',
      label: t('common.tab.weekly_monthly_plans'),
      icon: <Icon path={mdiCalendarMonthOutline} size={1} aria-hidden="true" />,
    },
  ]
  const selected = searchParams.get('tab')
  const active = Math.max(0, tabs.findIndex((tab) => tab.tabKey === selected))
  usePageTitle(tabs[active].label)

  return (
    <WithNavBar width="min(90%, 1520px)">
      <Stack pt="xl" pb={56} gap="xl">
        <IconTabs
          withIcon
          aria-label={t('common.tab.marketing')}
          tabs={tabs}
          active={active}
          onTabChange={(index, key) => setSearchParams(index === 0 ? {} : { tab: key })}
        >
          <Plans board={active === 0} />
        </IconTabs>
      </Stack>
    </WithNavBar>
  )
}
