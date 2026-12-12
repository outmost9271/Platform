import { Alert, Anchor, Text } from '@mantine/core'
import axios from 'axios'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { RetryNotice } from '@Components/ui/RetryNotice'

function unavailableStatus(error: unknown) {
  const status = axios.isAxiosError(error) && error.response?.status
  return status === 401 || status === 403 || status === 404 ? status : undefined
}

export function useCustomerResource<T>(
  url: string,
  load: (url: string) => Promise<T>,
  { customerId, onSuccess }: { customerId?: string; onSuccess?: (data: T) => void } = {}
) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const { data, error, isLoading, isValidating, mutate } = useSWR<T | null>(url, load, {
    keepPreviousData: false,
    // Returning immediately from a detail must fetch the current page count.
    ...(!customerId && { dedupingInterval: 0 }),
    onSuccess: (fresh) => { if (fresh !== null) onSuccess?.(fresh) },
    // A later transient error replaces SWR's error, but must not restore the invalidated snapshot.
    onError: (error, key) => {
      if (unavailableStatus(error)) void updateCache(key, null, { revalidate: false })
    },
    shouldRetryOnError: (error) => !unavailableStatus(error),
  })
  const status = unavailableStatus(error)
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
      <RetryNotice loading={isValidating} onRetry={() => void mutate()} retryLabel={t('customers.retry')}>
        {t(data ? 'customers.refresh_error' : 'customers.load_error')}
      </RetryNotice>
    )
  } else if (isLoading && !data) {
    notice = <Text c="dimmed" role="status">{t('customers.loading')}</Text>
  }
  const unavailable = Boolean(status) || data === null
  return { data: unavailable ? undefined : data, notice, mutate, unavailable }
}
