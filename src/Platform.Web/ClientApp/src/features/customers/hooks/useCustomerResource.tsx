import { Alert, Anchor } from '@mantine/core'
import axios from 'axios'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { readPhase } from '@Shared/utils/readPhase'

function unavailableStatus(error: unknown) {
  const status = axios.isAxiosError(error) && error.response?.status
  return status === 401 || status === 403 || status === 404 ? status : undefined
}

export function useCustomerResource<T>(
  url: string | null,
  load: (url: string) => Promise<T>,
  { customerId, onSuccess, pageState }: {
    customerId?: string
    onSuccess?: (data: T) => void
    pageState?: (data: T) => 'pending' | 'empty' | 'ready'
  } = {}
) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const { data, error, isValidating, mutate } = useSWR<T | null>(url, load, {
    keepPreviousData: false,
    // Returning to a page (including after correction) must fetch its current total.
    ...(pageState && { dedupingInterval: 0 }),
    onSuccess: (fresh) => { if (fresh !== null) onSuccess?.(fresh) },
    // A later transient error replaces SWR's error, but must not restore the invalidated snapshot.
    onError: (error, key) => {
      if (unavailableStatus(error)) void updateCache(key, null, { revalidate: false })
    },
    shouldRetryOnError: (error) => !unavailableStatus(error),
  })
  const status = unavailableStatus(error)
  const unavailable = Boolean(status) || data === null
  const state = unavailable || data == null ? 'pending' : pageState?.(data) ?? 'ready'
  const phase = readPhase({
    hasData: state !== 'pending',
    empty: state === 'empty',
    error,
    validating: isValidating,
  })
  let notice = null
  if (status === 401) {
    const from = customerId ? encodeURIComponent(`/customers?customer=${encodeURIComponent(customerId)}`) : '/customers'
    notice = (
      <Alert color="gray">
        <Anchor component={Link} to={`/account/login?from=${from}`}>
          {t(customerId ? 'common.tab.account.login' : 'customers.login')}
        </Anchor>
      </Alert>
    )
  } else if (status) {
    notice = <Alert color="red">{t(status === 404 ? 'customerModules.missing' : 'customers.forbidden')}</Alert>
  } else if (error) {
    notice = (
      <RetryNotice appearance={phase === 'stale' ? 'quiet' : 'default'} loading={isValidating}
        onRetry={() => void mutate()} retryLabel={t('customers.retry')}>
        {t(phase === 'stale' ? 'customers.refresh_error' : 'customers.load_error')}
      </RetryNotice>
    )
  }
  return { data: unavailable ? undefined : data, notice, mutate, unavailable, phase, isValidating }
}
