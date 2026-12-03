import { Stack } from '@mantine/core'
import { mdiCalendarTodayOutline, mdiCalendarWeekOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function Reports() {
  const { t } = useTranslation()

  const [searchParams, setSearchParams] = useSearchParams()
  const title = t('common.tab.reports')
  usePageTitle(title)

  return (
    <WithNavBar width="90%" minWidth={0}>
      <Stack pt="md">
        <IconTabs
          withIcon
          aria-label={title}
          active={searchParams.get('tab') === 'weekly' ? 1 : 0}
          onTabChange={(_, tabKey) => {
            const next = new URLSearchParams(searchParams)
            if (tabKey === 'weekly') next.set('tab', tabKey)
            else next.delete('tab')
            if (next.toString() !== searchParams.toString()) setSearchParams(next)
          }}
          tabs={[
            {
              tabKey: 'daily',
              label: t('common.tab.daily_report'),
              icon: <Icon path={mdiCalendarTodayOutline} size={1} />,
            },
            {
              tabKey: 'weekly',
              label: t('common.tab.weekly_report'),
              icon: <Icon path={mdiCalendarWeekOutline} size={1} />,
            },
          ]}
        />
      </Stack>
    </WithNavBar>
  )
}
