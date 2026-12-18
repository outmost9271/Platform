import { Alert, Anchor, Button, Group, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountNetworkOutline, mdiMagnify, mdiPlus } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Shared/ui/Empty'
import { WorkspacePage } from '@App/layout/WorkspacePage'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { ChannelContacts } from './ChannelContacts'
import { useChannelEditor } from './ChannelEditor'
import { ChannelFollowUps } from './ChannelFollowUps'
import { ChannelList } from './ChannelList'
import {
  channelContactsUrl, channelFollowUpsUrl, channelPageUrl, channelsUrl, channelTypes, channelUrl, lastPage, pageSize, responseStatus, updateChannelPage,
  type Channel, type ChannelPage,
} from './channels'
import { planReturn } from '@Features/marketing/public/planLinks'
import { AppSelect } from '@Shared/ui/AppSelect'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { usePermission } from '@App/session/useUser'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { readPhase } from '@Shared/utils/readPhase'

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
  return <WorkspacePage title={title}>{content()}</WorkspacePage>
}

function ChannelDirectory({ onDenied }: { onDenied: () => void }) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const channelId = params.get('channelId')?.toLowerCase()
  const [contactsFor, setContactsFor] = useState<Channel>()
  if (channelId !== undefined && contactsFor) setContactsFor(undefined)
  // A direct visit needs only the history request, including its own antiforgery token.
  // A visit from the directory keeps its page, scroll position and record selection.
  const [directoryStarted, setDirectoryStarted] = useState(channelId === undefined)
  if (!directoryStarted && channelId === undefined) setDirectoryStarted(true)
  const showFollowUps = (id?: string) => {
    const plan = planReturn(state?.marketPlan)
    if (!id && plan) return void navigate(plan, { replace: true, state })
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
    setContactsFor((active) => active?.id === id ? undefined : active)
    void updateCache((key) => key === channelFollowUpsUrl(id) ||
      (typeof key === 'string' && key.startsWith(`${channelContactsUrl(id)}?`)), undefined, { revalidate: false })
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

  return (
    <>
      <WorkspaceToolbar
        actions={
          <Button
            h="var(--app-toolbar-field-size)"
            leftSection={<Icon path={mdiPlus} size={0.85} aria-hidden />}
            disabled={!data?.requestToken || !!error}
            onClick={() => editor.open()}
          >
            {t('channels.add')}
          </Button>
        }
      >
        <Group gap="xs" miw={0} role="search" aria-label={t('common.tab.channels')}>
          <SearchInput
            ref={searchBox}
            w="clamp(17rem, 25vw, 24rem)"
            maw="100%"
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
      </WorkspaceToolbar>
      {error && (
        <RetryNotice appearance={data ? 'quiet' : 'default'} loading={isValidating} retryLabel={t('common.button.retry')} onRetry={refresh}>
          {t(data ? 'channels.refreshError' : 'channels.loadError')}
        </RetryNotice>
      )}
      {phase === 'pending' && (
        <PendingRegion minHeight={225}><Text c="dimmed" role="status">{t('channels.loading')}</Text></PendingRegion>
      )}
      {data && (data.items.length ? (
        <ChannelList key={url} items={data.items} deleting={deleting} replaced={editor.opened || !!contactsFor || channelId !== undefined}
          onContacts={setContactsFor} onFollowUps={showFollowUps} onEdit={editor.open} onDelete={remove} />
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
      {contactsFor && (
        <ChannelContacts key={contactsFor.id} channel={data?.items.find((item) => item.id === contactsFor.id) ?? contactsFor}
          onClose={() => setContactsFor(undefined)} onDenied={onDenied} onRecheck={refresh} />
      )}
      {channelId !== undefined && (
        <ChannelFollowUps key={channelId} channelId={channelId} onClose={() => showFollowUps()}
          onDenied={onDenied} onMissing={forget} />
      )}
    </>
  )
}
