import { Badge, Button, Group, Stack, Text, Timeline } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiNoteTextOutline, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSWRConfig } from 'swr'
import { affectedPlanProgress } from '@Features/marketing/public/planLinks'
import { loadModule } from '@Shared/api/moduleApi'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { formatDateTime } from '@Shared/utils/businessDate'
import type { CustomerDetailsData } from '../api/customerModulesApi'
import { customerUrl } from '../api/customersApi'
import { customerPageSize, useCustomerPanelPage } from '../hooks/useCustomerPage'
import { useCustomerResource } from '../hooks/useCustomerResource'
import { followUpPageTarget, followUpSummary, followUpsUrl, type CustomerFollowUp, type FollowUpPage } from '../model/customerFollowUps'
import { affectedCustomerFollowUp } from '../public/followUps'
import { CustomerFollowUpEditor } from './CustomerFollowUpEditor'
import { CustomerPanelActions } from './CustomerPanelActions'
import styles from './CustomerFollowUps.module.css'

interface CustomerFollowUpsProps {
  customerId: string
  requestToken: string
  channels: CustomerDetailsData['channels']
  onTotalChange: (total: number) => void
}

export function CustomerFollowUps(props: CustomerFollowUpsProps) {
  return <FollowUpPanel key={followUpsUrl(props.customerId)} {...props} />
}

function FollowUpPanel({ customerId, requestToken, channels, onTotalChange }: CustomerFollowUpsProps) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const { filters, page, setPage } = useCustomerPanelPage(customerId, 'follow-ups')
  const key = `${followUpsUrl(customerId)}?${new URLSearchParams({ page: String(page), ...filters })}`
  const [opened, setOpened] = useState(false)
  const [correction, setCorrection] = useState<{ from: string; to: number } | null>(null)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const { data, phase, notice, unavailable, isValidating, mutate } = useCustomerResource(
    key,
    async (url) => {
      const result = await loadModule<FollowUpPage>(url)
      return { ...result, target: followUpPageTarget(result, page, customerPageSize) }
    },
    {
      customerId,
      pageState: (result) => result.target !== page ? 'pending' : result.items.length ? 'ready' : 'empty',
      onSuccess: ({ target, total }) => {
        if (!mounted.current) return
        if (!filters) onTotalChange(total)
        setCorrection(target === page ? null : { from: key, to: target })
      },
    }
  )
  if (opened && unavailable) setOpened(false)
  if (!opened && correction !== null) {
    setCorrection(null)
    if (!unavailable && correction.from === key) setPage(correction.to)
  }
  const saved = (affectsPlan: boolean) => {
    setOpened(false)
    setCorrection(null)
    const detail = customerUrl(customerId)
    void updateCache((cached) => {
      if (affectsPlan && affectedPlanProgress(cached)) return true
      if (typeof cached !== 'string' || !affectedCustomerFollowUp(customerId, cached)) return false
      return !mounted.current || (cached !== detail && (cached !== key || page !== 1))
    }, undefined, { revalidate: false })
    if (!mounted.current) return
    void updateCache(detail)
    // Backdated entries may belong to another page. Let the server reconcile order and total together.
    if (page === 1) void mutate().catch(() => {})
    else setPage(1)
    notifications.show({ color: 'teal', message: t('customerModules.follow_up.saved') })
  }
  const result = data?.target === page ? data : undefined
  const pending = phase === 'pending'
  const linked = result?.items.some((item) => item.channels === null) ? null : channels
  return (
    <Stack gap="md" miw={0} aria-busy={isValidating || pending}>
      {!unavailable && (
        <CustomerPanelActions>
          <Button
            h="var(--app-toolbar-field-size)"
            leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
            aria-haspopup="dialog"
            disabled={!requestToken || !result}
            onClick={() => setOpened(true)}
          >
            {t('customerModules.follow_up.add')}
          </Button>
        </CustomerPanelActions>
      )}
      {notice}
      {pending && (
        <PendingRegion minHeight={225}>
          <Text c="dimmed" role="status">{t('customerModules.follow_up.loading')}</Text>
        </PendingRegion>
      )}
      {result && (result.items.length ? <FollowUpTimeline items={result.items} channelsAllowed={!!linked} /> : (
        <Empty appearance="panel" mdiPath={mdiNoteTextOutline} title={t('customerModules.follow_up.empty')} />
      ))}
      {(pending || (result && result.total > customerPageSize)) && (
        <ListFooter pending={pending} total={result?.total ?? 0} page={page} pageSize={customerPageSize} onPageChange={setPage}>
          {result && t('customerModules.follow_up.total', { count: result.total })}
        </ListFooter>
      )}
      {opened && !unavailable && (
        <CustomerFollowUpEditor customerId={customerId} requestToken={requestToken} channels={linked}
          onClose={() => setOpened(false)} onSaved={saved} onRecheck={mutate} />
      )}
    </Stack>
  )
}

function FollowUpLabels({ item, channelsAllowed }: { item: CustomerFollowUp; channelsAllowed: boolean }) {
  const { t } = useTranslation()
  const { type, related } = followUpSummary(item, t, channelsAllowed)
  return <>
    <Badge variant="light" tt="none">{type}</Badge>
    {related && <Text size="sm">{related}</Text>}
  </>
}

function FollowUpTimeline({ items, channelsAllowed }: { items: CustomerFollowUp[]; channelsAllowed: boolean }) {
  const { t } = useTranslation()
  return (
    <Timeline active={-1} bulletSize={24} lineWidth={1} role="list" className={styles.timeline}>
      {items.map((item) => (
        <Timeline.Item key={item.id} role="listitem" bullet={<Icon path={mdiNoteTextOutline} size={0.65} aria-hidden />}>
          <Stack gap="xs" miw={0}>
            <Group gap="sm" justify="space-between">
              <Group gap="sm">
                <Text component="time" dateTime={item.date} fw={600}>{item.date}</Text>
                <FollowUpLabels item={item} channelsAllowed={channelsAllowed} />
              </Group>
              <Text size="sm" className={styles.metadata}>
                {t('customerModules.follow_up.recorded', { name: item.authorName, time: formatDateTime(item.createdAt) })}
              </Text>
            </Group>
            <Text className={styles.prose}>{item.content}</Text>
            {item.nextPlan && (
              <div className={styles.plan}>
                <Text size="sm" fw={600} className={styles.metadata}>{t('customerModules.follow_up.next_plan')}</Text>
                <Text size="sm" className={styles.prose}>{item.nextPlan}</Text>
              </div>
            )}
          </Stack>
        </Timeline.Item>
      ))}
    </Timeline>
  )
}
