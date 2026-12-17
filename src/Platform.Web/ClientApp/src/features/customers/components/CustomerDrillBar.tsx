import { Button, Text } from '@mantine/core'
import { mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { customerDrillFilters, type DetailTab } from '../model/customerDrill'

export function CustomerDrillBar({ tab, params, selectTab }: {
  tab: DetailTab; params: URLSearchParams; selectTab: (key: string) => void
}) {
  const { t } = useTranslation()
  const filters = customerDrillFilters(params, tab)
  const labels = [filters.has('from') ? `${filters.get('from')} – ${filters.get('to')}` : t('customers.overview.all')]
  if (filters.has('employment')) labels.push(t(`customers.overview.${filters.get('employment')}`))
  if (filters.has('result')) labels.push(t(`customers.related.${filters.get('result')}`))
  if (filters.has('stage')) labels.push(`${t('customers.related.stage')} ${filters.get('stage')}`)
  if (filters.has('overdue')) labels.push(t('customers.overview.overdue'))
  if (filters.has('priority')) labels.push(filters.get('priority')!)
  if (filters.has('status')) labels.push(t(`customers.overview.${filters.get('status')}`))
  return (
    <WorkspaceToolbar aria-label={t('customers.overview.rangeHint')} role="group">
      <Button variant="default" size="compact-sm" leftSection={<Icon path={mdiArrowLeft} size={0.72} aria-hidden />}
        onClick={() => selectTab('overview')}>{t('customers.overview.back')}</Button>
      <Text size="sm">{labels.join(' · ')}</Text>
      {filters.size > 0 && <Button variant="subtle" size="compact-sm" onClick={() => selectTab(tab)}>
        {t('customers.overview.allRecords')}
      </Button>}
    </WorkspaceToolbar>
  )
}
