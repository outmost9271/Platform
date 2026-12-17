import { Alert, Anchor, Button, Group, Stack, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountNetworkOutline, mdiMagnify, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Components/Empty'
import { WithNavBar } from '@Components/WithNavbar'
import { useChannelEditor } from '@Components/channels/ChannelEditor'
import { ChannelFollowUps } from '@Components/channels/ChannelFollowUps'
import { ChannelList } from '@Components/channels/ChannelList'
import {
  channelFollowUpsUrl, channelPageUrl, channelsUrl, channelTypes, channelUrl, lastPage, pageSize, responseStatus, updateChannelPage,
  type Channel, type ChannelPage,
} from '@Components/channels/channels'
import { planReturn } from '@Components/marketing/public/planLinks'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { RetryNotice } from '@Components/ui/RetryNotice'
import { SearchInput } from '@Components/ui/SearchInput'
import { usePageTitle } from '@Hooks/usePageTitle'
import { usePagedSearch } from '@Hooks/usePagedSearch'
import { usePermission } from '@App/session/useUser'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { readPhase } from '@Utils/readPhase'

const isChannelPage = (key: unknown) => typeof key === 'string' && key.startsWith(`${channelsUrl}?`)

export default function Channels() {
  const { t } = useTranslation()
  const session = usePermission()
  const location = useLocation()
  const { mutate } = useSWRConfig()
  const [denied, setDenied] = useState(false)
  const title = t('common.tab.channels')
  usePageTitle(title)
  const revoke = () => {
    setDenied(true)
    void mutate((key) => isChannelPage(key) || (typeof key === 'string' && key.startsWith(`${channelsUrl}/`)),
      undefined, { revalidate: false })
    void session.mutate()
  }
  function content() {
    if (session.status === 'pending') return <PendingRegion minHeight={225}>{t('channels.loading')}</PendingRegion>
    if (session.status === 'anonymous') return (
      <Alert><Anchor component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>
        {t('channels.login')}
      </Anchor></Alert>
    )
    if (session.status === 'unavailable') return (
      <RetryNotice retryLabel={t('common.button.retry')} onRetry={() => void session.mutate()} loading={session.isValidating}>
        {t('channels.loadError')}
      </RetryNotice>
    )
    if (denied || !session.allows('channels.access')) return <Alert color="orange">{t('channels.forbidden')}</Alert>
    return <ChannelDirectory onDenied={revoke} />
  }
  return (
    <WithNavBar width="min(90%, 96rem)">
      <Stack py="xl" gap="lg" miw={0}>{content()}</Stack>
    </WithNavBar>
  )
}

function ChannelDirectory({ onDenied }: { onDenied: () => void }) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const channelId = params.get('channelId')?.toLowerCase()
  // A direct visit needs only the history request, including its own antiforgery token.
  // Keep an already mounted list alive under the dialog so filters and expansion survive.
  const [directoryStarted, setDirectoryStarted] = useState(channelId === undefined)
  if (!directoryStarted && channelId === undefined) setDirectoryStarted(true)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (channelId !== undefined) return
    trigger.current?.focus({ preventScroll: true })
    trigger.current = null
  }, [channelId])
  const showFollowUps = (id?: string, button?: HTMLButtonElement) => {
    const plan = planReturn(state?.marketPlan)
    if (!id && plan) return void navigate(plan, { replace: true, state })
    if (button) trigger.current = button
    const next = new URLSearchParams(params)
    if (id) next.set('channelId', id)
    else next.delete('channelId')
    setParams(next, { replace: !id, preventScrollReset: true })
  }
  const [page, setPage] = useState(1)
  const [type, setType] = useState('')
  const search = usePagedSearch('', setPage)
  const searchBox = useRef<HTMLInputElement>(null)
  const filtered = Boolean(search.input.trim() || type)
  const url = channelPageUrl(page, search.query, type)
  const { data: result, error, mutate, isValidating } = useSWR(!directoryStarted || search.pending ? null : url, loadModule<ChannelPage>, {
    keepPreviousData: false,
    dedupingInterval: 0,
    shouldRetryOnError: false,
    onError: (error) => {
      const status = responseStatus(error)
      if (status === 401 || status === 403) onDenied()
    },
  })
  const data = result && page <= lastPage(result.total) ? result : undefined
  const phase = readPhase({ enabled: directoryStarted, hasData: !!data, empty: data?.total === 0, error, validating: isValidating })
  const refresh = () => { void mutate() }
  const reset = () => {
    search.setInput('')
    setType('')
    setPage(1)
  }

  // A deletion may finish after changing pages. Never apply it to a different row or query.
  const forget = (id: string) => {
    void updateCache(channelFollowUpsUrl(id), undefined, { revalidate: false })
    void updateCache<ChannelPage>(isChannelPage, (current) => current && updateChannelPage(current, id))
  }
  const saved = (channel: Channel, created: boolean) => {
    const target = created ? channelPageUrl(1) : url
    if (created) reset()
    else void updateCache(channelFollowUpsUrl(channel.id), undefined, { revalidate: false })
    void updateCache((key) => isChannelPage(key) && key !== target, undefined, { revalidate: false })
    void updateCache<ChannelPage>(target, (current) => {
      if (!current) return current
      if (!created) return updateChannelPage(current, channel.id, channel, search.query, type)
      if (current.items.some(({ id }) => id === channel.id)) return current
      return { ...current, items: [channel, ...current.items].slice(0, pageSize), total: current.total + 1 }
    })
  }
  const editor = useChannelEditor({
    items: result?.items, token: result?.requestToken, showingFollowUps: channelId !== undefined,
    onSaved: saved, onMissing: forget, onDenied,
  })
  if (result && !editor.opened && !isValidating && page > lastPage(result.total)) setPage(lastPage(result.total))

  const deletingRef = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const remove = async ({ id }: Channel) => {
    if (!data?.requestToken || deletingRef.current.has(id)) return
    deletingRef.current.add(id)
    setDeleting(new Set(deletingRef.current))
    try {
      await axios.delete(channelUrl(id), moduleMutationOptions(data.requestToken))
      forget(id)
      notifications.show({ message: t('channels.deleted'), color: 'teal' })
    } catch (exception) {
      const status = responseStatus(exception)
      if (status === 401 || status === 403) return onDenied()
      if (status === 404) forget(id)
      notifications.show({ message: t(status === 404 ? 'channels.missing' : 'channels.deleteError'), color: 'red' })
    } finally {
      deletingRef.current.delete(id)
      setDeleting(new Set(deletingRef.current))
    }
  }

  const title = t('common.tab.channels')
  return (
    <>
      <Group component="header" gap="xl">
        <Title order={2}>{title}</Title>
        <Group gap="xs" role="search" aria-label={title}>
          <SearchInput
            ref={searchBox}
            w="clamp(17rem, 25vw, 24rem)"
            placeholder={t('channels.search')}
            maxLength={200}
            value={search.input}
            loading={search.pending}
            onChange={(event) => search.setInput(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape') search.setInput('')
              if (event.key === 'Enter') search.apply()
            }}
          />
          <AppSelect
            appearance="toolbar"
            w="10rem"
            aria-label={t('channels.channelType')}
            value={type || 'all'}
            allowDeselect={false}
            data={[
              { value: 'all', label: t('channels.allTypes') },
              ...channelTypes.map((value) => ({ value, label: t(`channels.types.${value}`) })),
            ]}
            onChange={(value) => {
              setType(value === 'all' ? '' : (value ?? ''))
              search.apply()
            }}
          />
          <RefreshButton label={t('common.button.refresh')} loading={isValidating} disabled={search.pending} onClick={refresh} />
          {filtered && (
            <Button variant="subtle" px="xs" h="var(--app-toolbar-field-size)" onClick={() => {
              reset()
              searchBox.current?.focus()
            }}>{t('channels.clearFilters')}</Button>
          )}
        </Group>
        <Button ms="auto" h="var(--app-toolbar-field-size)" leftSection={<Icon path={mdiPlus} size={0.8} />}
          disabled={!data?.requestToken || !!error} onClick={() => editor.open()}>
          {t('channels.add')}
        </Button>
      </Group>
      {error && (
        <RetryNotice appearance={data ? 'quiet' : 'default'} loading={isValidating} retryLabel={t('common.button.retry')} onRetry={refresh}>
          {t(data ? 'channels.refreshError' : 'channels.loadError')}
        </RetryNotice>
      )}
      {phase === 'pending' && (
        <PendingRegion minHeight={225}><Text c="dimmed" role="status">{t('channels.loading')}</Text></PendingRegion>
      )}
      {data && (data.items.length ? (
        <ChannelList key={url} items={data.items} deleting={deleting} onFollowUps={showFollowUps} onEdit={editor.open} onDelete={remove} />
      ) : (
        <Empty appearance="panel" mdiPath={filtered ? mdiMagnify : mdiAccountNetworkOutline} iconSize={1.6}
          title={t(filtered ? 'channels.noMatch' : 'channels.empty')}
          description={t(filtered ? 'channels.noMatchHint' : 'channels.emptyHint')} />
      ))}
      {(phase === 'pending' || !!data?.total) && (
        <ListFooter px="md" pending={!data} total={data?.total ?? 0} pageSize={pageSize} page={page} onPageChange={setPage}>
          {data && t('channels.total', { count: data.total })}
        </ListFooter>
      )}
      {editor.dialog}
      {channelId !== undefined && (
        <ChannelFollowUps key={channelId} channelId={channelId} onClose={() => showFollowUps()}
          onDenied={onDenied} onMissing={forget} />
      )}
    </>
  )
}
