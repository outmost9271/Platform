import { Stack } from '@mantine/core'
import { mdiClipboardListOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { IconTabs } from '@Components/IconTabs'
import { WithNavBar } from '@Components/WithNavbar'
import { ReportsWorkspace } from '@Components/reports/DailyReports'
import {
  nextReportListMode,
  nextReportMode,
  readReportListMode,
  type ReportListMode,
} from '@Components/reports/reportModes'
import { usePageTitle } from '@Hooks/usePageTitle'

export default function Reports() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const listMode = readReportListMode(searchParams.get('tab'))
  const composerMode = searchParams.get('compose') === 'weekly' ? 'weekly' : 'daily'
  const title = t('common.tab.reports')
  usePageTitle(title)

  const setMode = (key: 'tab' | 'compose', mode: ReportListMode) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (mode === 'daily') next.delete(key)
      else next.set(key, mode)
      return next
    })
  }

  return (
    <WithNavBar width="90%">
      <Stack pt="md">
        <IconTabs
          withIcon
          active={0}
          aria-label={title}
          style={{ justifyContent: 'flex-end' }}
          tabs={[{ tabKey: 'reports', label: title, icon: <Icon path={mdiClipboardListOutline} size={1} /> }]}
          onTabChange={() => {
            if (listMode !== 'all') setMode('tab', 'all')
          }}
        />
        <ReportsWorkspace
          listMode={listMode}
          composerMode={composerMode}
          onToggleList={() => setMode('tab', nextReportListMode[listMode])}
          onToggleComposer={() => setMode('compose', nextReportMode[composerMode])}
        />
      </Stack>
    </WithNavBar>
  )
}
