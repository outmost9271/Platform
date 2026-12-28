import { Alert, Button, Group, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { mdiAccountNetworkOutline, mdiMagnify, mdiPlus, mdiTruckOutline } from '@mdi/js'
import { Icon } from '@mdi/react'
import axios from 'axios'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { PartnerWorkspace } from '@App/layout/PartnerWorkspace'
import { usePermission } from '@App/session/useUser'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { usePagedSearch } from '@Shared/hooks/usePagedSearch'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { AppSelect } from '@Shared/ui/AppSelect'
import { Empty } from '@Shared/ui/Empty'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { RetryNotice } from '@Shared/ui/RetryNotice'
import { SearchInput } from '@Shared/ui/SearchInput'
import { readPhase } from '@Shared/utils/readPhase'
import { PartnerContacts } from './PartnerContacts'
import { usePartnerEditor } from './PartnerEditor'
import { PartnerList } from './PartnerList'
import {
  channelTypes, contactsUrl, directoryUrl, lastPage, pageSize, pageUrl, partnerUrl, responseStatus, updatePartnerPage,
  type Directory, type Partner, type PartnerPage,
} from './partners'

export function Channels() {
  return <DirectoryPage kind="channels" />
}

export function Suppliers() {
  return <DirectoryPage kind="suppliers" />
}

function DirectoryPage({ kind }: { kind: Directory }) {
  const { t } = useTranslation()
  const session = usePermission()
  const location = useLocation()
  const { mutate } = useSWRConfig()
  const [denied, setDenied] = useState(false)
  const revoke = () => {
    setDenied(true)
    const root = directoryUrl(kind)
    void mutate((key) => typeof key === 'string' && (key.startsWith(`${root}?`) || key.startsWith(`${root}/`)),
      undefined, { revalidate: false })
    void session.mutate()
  }
  function content() {
    if (session.status === 'pending') return <PendingRegion minHeight={225}>{t(`${kind}.loading`)}</PendingRegion>
    if (session.status === 'anonymous') return (
      <Alert>
        <Button component={Link} to={`/account/login?from=${encodeURIComponent(location.pathname + location.search)}`}>
          {t(`${kind}.login`)}
        </Button>
      </Alert>
    )
    if (session.status === 'unavailable') return (
      <RetryNotice retryLabel={t('common.button.retry')} onRetry={() => void session.mutate()} loading={session.isValidating}>
        {t(`${kind}.loadError`)}
      </RetryNotice>
    )
    if (denied || !session.allows(`${kind}.access`)) return <Alert color="orange">{t(`${kind}.forbidden`)}</Alert>
    return <PartnerDirectory kind={kind} onDenied={revoke} />
  }
  return <PartnerWorkspace denied={denied}>{content()}</PartnerWorkspace>
}

function PartnerDirectory({ kind, onDenied }: { kind: Directory; onDenied: () => void }) {
  const { t } = useTranslation()
  const { mutate: updateCache } = useSWRConfig()
  const [contactsFor, setContactsFor] = useState<Partner>()
  const [page, setPage] = useState(1)
  const [type, setType] = useState('')
  const search = usePagedSearch('', setPage)
  const searchBox = useRef<HTMLInputElement>(null)
  const filtered = Boolean(search.input.trim() || type)
  const url = pageUrl(kind, page, search.query, type)
  const isPage = (key: unknown) => typeof key === 'string' && key.startsWith(`${directoryUrl(kind)}?`)
  const { data: result, error, mutate, isValidating } = useSWR(search.pending ? null : url, loadModule<PartnerPage>, {
    keepPreviousData: false,
    dedupingInterval: 0,
    shouldRetryOnError: false,
    onError: (error) => {
      const status = responseStatus(error)
      if (status === 401 || status === 403) onDenied()
    },
  })
  const data = result && page <= lastPage(result.total) ? result : undefined
  const phase = readPhase({ hasData: !!data, empty: data?.total === 0, error, validating: isValidating })
  const refresh = () => { void mutate() }
  const reset = () => {
    search.setInput('')
    setType('')
    setPage(1)
  }

  // A deletion may finish after changing pages. Never apply it to a different directory or query.
  const forget = (id: string) => {
    setContactsFor((active) => active?.id === id ? undefined : active)
    void updateCache((key) => typeof key === 'string' && key.startsWith(`${contactsUrl(kind, id)}?`), undefined, { revalidate: false })
    void updateCache<PartnerPage>(isPage, (current) => current && updatePartnerPage(current, id))
  }
  const saved = (item: Partner, created: boolean) => {
    const target = created ? pageUrl(kind, 1) : url
    if (created) reset()
    void updateCache((key) => isPage(key) && key !== target, undefined, { revalidate: false })
    void updateCache<PartnerPage>(target, (current) => {
      if (!current) return current
      if (!created) return updatePartnerPage(current, item.id, item, search.query, type)
      if (current.items.some(({ id }) => id === item.id)) return current
      return { ...current, items: [item, ...current.items].slice(0, pageSize), total: current.total + 1 }
    })
  }
  const editor = usePartnerEditor({
    kind, items: result?.items, token: result?.requestToken, onSaved: saved, onMissing: forget, onDenied,
  })
  if (result && !editor.opened && !isValidating && page > lastPage(result.total)) setPage(lastPage(result.total))

  const deletingRef = useRef(new Set<string>())
  const [deleting, setDeleting] = useState(new Set<string>())
  const remove = async ({ id }: Partner) => {
    if (!data?.requestToken || deletingRef.current.has(id)) return
    deletingRef.current.add(id)
    setDeleting(new Set(deletingRef.current))
    try {
      await axios.delete(partnerUrl(kind, id), moduleMutationOptions(data.requestToken))
      forget(id)
      notifications.show({ message: t(`${kind}.deleted`), color: 'teal' })
    } catch (exception) {
      const status = responseStatus(exception)
      if (status === 401 || status === 403) return onDenied()
      if (status === 404) forget(id)
      notifications.show({ message: t(status === 404 ? `${kind}.missing` : `${kind}.deleteError`), color: 'red' })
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
            {t(`${kind}.add`)}
          </Button>
        }
      >
        <Group gap="xs" miw={0} role="search" aria-label={t(`common.tab.${kind}`)}>
          <SearchInput
            ref={searchBox}
            w="clamp(17rem, 25vw, 24rem)"
            maw="100%"
            placeholder={t(`${kind}.search`)}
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
          {kind === 'channels' && <AppSelect
            appearance="toolbar"
            filterActive={Boolean(type)}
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
          />}
          <RefreshButton label={t('common.button.refresh')} loading={isValidating} disabled={search.pending} onClick={refresh} />
          {filtered && (
            <Button variant="subtle" px="xs" h="var(--app-toolbar-field-size)" onClick={() => {
              reset()
              searchBox.current?.focus()
            }}>{t(`${kind}.clearFilters`)}</Button>
          )}
        </Group>
      </WorkspaceToolbar>
      {error && (
        <RetryNotice appearance={data ? 'quiet' : 'default'} loading={isValidating} retryLabel={t('common.button.retry')} onRetry={refresh}>
          {t(data ? `${kind}.refreshError` : `${kind}.loadError`)}
        </RetryNotice>
      )}
      {phase === 'pending' && (
        <PendingRegion minHeight={225}><Text c="dimmed" role="status">{t(`${kind}.loading`)}</Text></PendingRegion>
      )}
      {data && (data.items.length ? (
        <PartnerList key={url} kind={kind} items={data.items} deleting={deleting} replaced={editor.opened || !!contactsFor}
          onContacts={setContactsFor} onEdit={editor.open} onDelete={remove} />
      ) : (
        <Empty appearance="panel" mdiPath={filtered ? mdiMagnify : kind === 'suppliers' ? mdiTruckOutline : mdiAccountNetworkOutline} iconSize={1.6}
          title={t(filtered ? `${kind}.noMatch` : `${kind}.empty`)}
          description={t(filtered ? `${kind}.noMatchHint` : `${kind}.emptyHint`)} />
      ))}
      {(phase === 'pending' || !!data?.total) && (
        <ListFooter px="md" pending={!data} total={data?.total ?? 0} pageSize={pageSize} page={page} onPageChange={setPage}>
          {data && t(`${kind}.total`, { count: data.total })}
        </ListFooter>
      )}
      {editor.dialog}
      {contactsFor && (
        <PartnerContacts key={contactsFor.id} kind={kind} partner={data?.items.find((item) => item.id === contactsFor.id) ?? contactsFor}
          onClose={() => setContactsFor(undefined)} onDenied={onDenied} onRecheck={refresh} />
      )}
    </>
  )
}
