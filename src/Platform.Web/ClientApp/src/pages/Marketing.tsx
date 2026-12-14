import { Stack } from '@mantine/core'
import { mdiCalendarMonthOutline, mdiViewDashboardOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { usePageTitle } from '@Hooks/usePageTitle'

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
    <WithNavBar width="90%">
      <Stack pt="md">
        <IconTabs
          withIcon
          aria-label={t('common.tab.marketing')}
          tabs={tabs}
          active={active}
          onTabChange={(index, key) => setSearchParams(index === 0 ? {} : { tab: key })}
        >
          {/* 保留标签关联的空面板。 */}
          {null}
        </IconTabs>
      </Stack>
    </WithNavBar>
  )
}
