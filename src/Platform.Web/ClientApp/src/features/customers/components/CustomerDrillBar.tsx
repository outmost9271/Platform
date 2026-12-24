import { Button, Text } from '@mantine/core'
import { mdiArrowLeft } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useTranslation } from 'react-i18next'
import { useStageText } from '@Features/projects/public/customerRecords'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { closedProjectStage, customerDrillFilters, type DetailTab } from '../model/customerDrill'

export function CustomerDrillBar({ tab, params, selectTab }: {
  tab: DetailTab; params: URLSearchParams; selectTab: (key: string) => void
}) {
  const { t } = useTranslation()
  const stageText = useStageText()
  const filters = customerDrillFilters(params, tab)
  const labels = [filters.has('from') ? `${filters.get('from')} – ${filters.get('to')}` : t('customers.overview.all')]
  if (filters.has('employment')) labels.push(t(`customers.overview.${filters.get('employment')}`))
  if (filters.has('result')) labels.push(t(`customers.related.${filters.get('result')}`))
  const stage = filters.get('stage')
  if (stage) labels.push(stage === String(closedProjectStage) ? t('customers.related.closed')
    : stage === '6' ? stageText('项目完结') : `${t('customers.related.stage')} ${stage}`)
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
