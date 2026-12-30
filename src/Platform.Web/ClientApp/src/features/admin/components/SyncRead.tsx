import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'
import { getApiErrorMessage } from '@Shared/api/httpError'
import { useLanguage } from '@Shared/i18n/I18n'
import { WorkspacePending } from '@Shared/layout/ReadFeedback'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { readPhase } from '@Shared/utils/readPhase'
import type { Run, SyncScope } from '../api/directorySync'

const scopeByRules: Record<Run['rules'], SyncScope> = {
  'directory-v1': 'directory',
  'organization-v1': 'organization',
  'projects-v1': 'projects',
  'projects-v2': 'projects',
  'sales-orders-v1': 'sales-orders',
}

export const scopeKey = (scope: SyncScope) => scope === 'sales-orders' ? 'salesOrders' : scope

export function useSyncLabels() {
  const { t } = useTranslation(undefined, { keyPrefix: 'directorySync' })
  const { locale } = useLanguage()
  const time = (date: string | null) => date ? dayjs(date).locale(locale).format('L HH:mm:ss') : '—'
  const trigger = (value: string) => {
    if (value === 'manual') return t('manual')
    if (value === 'scheduled' || value === 'timer') return t('scheduled')
    return value
  }
  const runScope = (rules: Run['rules']) => t(scopeKey(scopeByRules[rules]))
  return { t, time, trigger, runScope }
}

export function SyncRead({ query }: {
  query: { data?: unknown; error?: unknown; isValidating: boolean; mutate: () => Promise<unknown> }
}) {
  const { t } = useTranslation()
  const phase = readPhase({ hasData: !!query.data, error: query.error, validating: query.isValidating, empty: false })
  if (phase === 'pending') return <WorkspacePending />
  if (phase !== 'failed' && phase !== 'stale') return null
  return <RetryNotice retryLabel={t('common.button.retry')} loading={query.isValidating} onRetry={() => void query.mutate()}>
    {getApiErrorMessage(query.error, t('directorySync.readFailed'))}
  </RetryNotice>
}
