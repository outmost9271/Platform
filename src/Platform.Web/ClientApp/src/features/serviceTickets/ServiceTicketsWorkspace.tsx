import { Alert, Button, Group, Pill, Skeleton, Stack, Text } from '@mantine/core'
import { mdiChevronDown, mdiChevronUp, mdiMagnify, mdiPackageVariantClosed, mdiPlus, mdiTicketConfirmationOutline } from '@mdi/js'
import axios from 'axios'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { WorkspaceToolbar } from '@Shared/layout/WorkspaceToolbar'
import { Empty } from '@Shared/ui/Empty'
import { WorkDatePickerInput } from '@Shared/ui/WorkDatePickerInput'
import { AppSelect } from '@Shared/ui/AppSelect'
import { ListFooter } from '@Shared/ui/ListFooter'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { RecordList } from '@Shared/ui/RecordList'
import { RefreshButton } from '@Shared/ui/RefreshButton'
import { SearchInput } from '@Shared/ui/SearchInput'
import { ProductLinesModal } from './components/ProductLinesModal'
import { RemoteChoiceSelect } from './components/RemoteChoiceSelect'
import { TicketEditorModal } from './components/TicketEditorModal'
import { MutationFeedback, TicketLeaveDialog, TicketLoadError } from './components/TicketFeedback'
import { TicketListHeader, TicketListRow } from './components/TicketListRow'
import { showTicketSuccess, TicketIcon } from './components/TicketVisuals'
import styles from './TicketWorkspace.module.css'
import { deleteTicketDraft } from './model/ticketDrafts'
import { invalidRange, readTicketFilters, type TicketFilters, writeTicketFilters } from './model/ticketFilters'
import { ticketPageState } from './model/ticketReads'
import { loadProblemLevels, loadTickets, type OperationReceipt, productLineOptionsUrl, ticketPath, ticketsUrl } from './api/serviceTicketsApi'
import type { DraftControl, DraftRegistration } from './hooks/useTicketDraft'
import { useTicketBusinessDay } from './hooks/useTicketBusinessDay'
import { useTicketMutation } from './hooks/useTicketMutation'

const scrollPositions = new Map<string, number>()
export interface TicketListOrigin { ticketList: string; ticketScroll: number }

export function ServiceTicketsWorkspace({ owner }: { owner: string }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { mutate: mutateCache } = useSWRConfig()
  const filters = readTicketFilters(params)
  const listSearch = writeTicketFilters(filters, true).toString()
  const badRange = invalidRange(filters)
  const [more, setMore] = useState(Boolean(filters.priority || filters.startFrom || filters.startTo))
  const moreTrigger = useRef<HTMLButtonElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState<{ entry: string; text: string }>()
  // Discard the draft when leaving its history entry, even if Back later restores the same key.
  if (input && input.entry !== location.key) setInput(undefined)
  const search = input?.text ?? filters.q
  const searching = search.trim() !== filters.q
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [editorDay, setEditorDay] = useState<string>()
  const [catalog, showCatalog] = useState(false)
  const catalogTrigger = useRef<HTMLButtonElement>(null)
  const returnToCatalogTrigger = useRef(false)
  useLayoutEffect(() => {
    if (catalog || !returnToCatalogTrigger.current) return
    // Nested confirmations can change Mantine's return target. Cancel this handoff on a rapid reopen.
    const frame = requestAnimationFrame(() => {
      returnToCatalogTrigger.current = false
      catalogTrigger.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [catalog])
  const committedNavigation = useRef(false)
  const [draft, setDraft] = useState<DraftControl | null>(null)
  const register = useCallback<DraftRegistration>((_, control) => setDraft(control), [])
  const controller = useRef<AbortController | null>(null)
  const fetch = useCallback((url: string) => {
    controller.current?.abort()
    controller.current = new AbortController()
    return loadTickets(url, controller.current.signal)
  }, [])
  useEffect(() => () => controller.current?.abort(), [])
  const url = badRange ? null : `${ticketsUrl}?${writeTicketFilters(filters)}`
  const [verifiedUrl, setVerifiedUrl] = useState<string>()
  if (verifiedUrl !== undefined && verifiedUrl !== url) setVerifiedUrl(undefined)
  const { data: response, error: readError, isValidating, mutate } = useSWR(url, fetch, {
    keepPreviousData: false,
    shouldRetryOnError: false,
    // Even a quick return needs a current page check before we rewrite the URL or restore scroll.
    dedupingInterval: 0,
    onSuccess: (_, key) => setVerifiedUrl(key),
  })
  const error = axios.isCancel(readError) ? undefined : readError
  const { data, phase, correctedPage, canRestore } = ticketPageState({
    enabled: !badRange, page: filters.page, response, error, validating: isValidating, verified: verifiedUrl === url,
  })
  useTicketBusinessDay(useCallback(() => { void mutate().catch(() => {}) }, [mutate]))
  const { data: levels } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const canonical = correctedPage === undefined ? listSearch : writeTicketFilters({ ...filters, page: correctedPage }, true).toString()
  const entry = `${owner}:${location.key}`
  const origin = (): TicketListOrigin => {
    const ticketScroll = window.scrollY
    scrollPositions.delete(entry)
    scrollPositions.set(entry, ticketScroll)
    if (scrollPositions.size > 40) scrollPositions.delete(scrollPositions.keys().next().value!)
    return { ticketList: `/reports?${canonical}`, ticketScroll }
  }
  const applied = (receipt: OperationReceipt) => {
    deleteTicketDraft('create')
    setEditorDay(undefined)
    void mutateCache((key) => typeof key === 'string' && key.startsWith(`${ticketsUrl}?`)).catch(() => {})
    if (receipt.ticketId) {
      showTicketSuccess(t('serviceTickets.created_ok'))
      committedNavigation.current = true
      void navigate(ticketPath(receipt.ticketId), { state: { ...origin(), focusTicketComposer: true } })
      queueMicrotask(() => { committedNavigation.current = false })
    }
  }
  const mutation = useTicketMutation(owner, null, applied)
  const replacing = params.toString() !== canonical
  const restore = useRef<{ entry: string; top?: number; initial: number } | null>(null)
  const ready = canRestore && !replacing && !searching
  useLayoutEffect(() => {
    if (restore.current?.entry !== entry) {
      const top = scrollPositions.get(entry) ?? (location.state as Partial<TicketListOrigin> | null)?.ticketScroll
      restore.current = { entry, top, initial: window.scrollY }
    }
    const target = restore.current
    if (target.top === undefined) return
    const cancelIfMoved = () => { if (window.scrollY !== target.initial) target.top = undefined }
    window.addEventListener('scroll', cancelIfMoved)
    const frame = ready ? requestAnimationFrame(() => {
      cancelIfMoved()
      if (target.top !== undefined) window.scrollTo(0, target.top)
      target.top = undefined
    }) : undefined
    return () => {
      window.removeEventListener('scroll', cancelIfMoved)
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [entry, location.state, ready])
  useEffect(() => {
    if (replacing && !searching) {
      setParams(canonical, { replace: true, preventScrollReset: true, state: { ...location.state, ticketScroll: restore.current?.top } })
    }
  }, [canonical, replacing, searching, location.state, setParams])
  useLayoutEffect(() => () => clearTimeout(timer.current), [location.key])
  const changeFilters = (changed: Partial<TicketFilters>, replace = false) => {
    clearTimeout(timer.current)
    const next = { ...filters, q: search.trim(), page: 1, ...changed }
    setParams(writeTicketFilters(next, true), { replace, preventScrollReset: true })
  }
  const changeSearch = (text: string) => {
    setInput({ entry: location.key, text })
    clearTimeout(timer.current)
    const q = text.trim()
    if (q !== filters.q) timer.current = setTimeout(() => changeFilters({ q }, true), 300)
  }
  const clear = () => {
    clearTimeout(timer.current)
    setInput(undefined)
    setParams('section=service-tickets', { preventScrollReset: true })
    searchField.current?.focus({ preventScroll: true })
  }
  const locked = mutation.busy || Boolean(mutation.pending)
  const unauthorized = axios.isAxiosError(error) && error.response?.status === 401
  const advanced = [
    { key: 'priority', label: t('serviceTickets.problem_level') },
    { key: 'startFrom', label: t('serviceTickets.start_from') },
    { key: 'startTo', label: t('serviceTickets.start_to') },
  ] as const
  const appliedFilters = advanced.filter(({ key }) => filters[key])
  const filtered = Boolean(filters.q || filters.status || filters.productLineId || appliedFilters.length)
  const openEditor = () => {
    if (!data) return
    mutation.clearError()
    setEditorDay(data.businessToday)
  }
  const catalogChanged = (deletedId?: string) => {
    void mutateCache((key) => typeof key === 'string' && key.startsWith(`${productLineOptionsUrl}?`), undefined, { revalidate: true }).catch(() => {})
    if (deletedId && filters.productLineId === deletedId) changeFilters({ productLineId: '' }, true)
    else void mutateCache((key) => typeof key === 'string' && key.startsWith(`${ticketsUrl}?`)).catch(() => {})
  }
  return <Stack gap="md" className={styles.workspace}>
    <WorkspaceToolbar align="flex-start" actions={<>
      <Button ref={catalogTrigger} type="button" h="var(--app-toolbar-field-size)" px="sm" variant="default" className={styles.secondaryAction}
        leftSection={<TicketIcon path={mdiPackageVariantClosed} />} aria-haspopup="dialog" onClick={() => showCatalog(true)}>
        {t('serviceTickets.product_line_management')}
      </Button>
      <Button h="var(--app-toolbar-field-size)" leftSection={<TicketIcon path={mdiPlus} />} disabled={!data || locked || unauthorized} onClick={openEditor}>
        {t('serviceTickets.add')}
      </Button>
    </>}>
      <section aria-label={t('serviceTickets.filters')} className={styles.filterBar}>
        <div className={styles.filters}>
          <SearchInput ref={searchField} aria-label={t('serviceTickets.search')} placeholder={t('serviceTickets.search')}
            value={search} loading={searching} maxLength={120} onChange={(event) => changeSearch(event.currentTarget.value)} />
          <AppSelect appearance="toolbar" filterActive={Boolean(filters.status)}
            aria-label={t('serviceTickets.status')} value={filters.status || 'all'} allowDeselect={false}
            data={['all', 'active', 'completed'].map((value) => ({ value, label: t(`serviceTickets.${value}`) }))}
            onChange={(status) => changeFilters({ status: status === 'all' ? '' : status ?? '' })} />
          <RemoteChoiceSelect appearance="toolbar" url={productLineOptionsUrl} label={t('serviceTickets.product_line')}
            placeholder={t('serviceTickets.all_products')} value={filters.productLineId || null} onChange={(productLineId) => changeFilters({ productLineId: productLineId ?? '' })} />
          <Button ref={moreTrigger} h="var(--app-toolbar-field-size)" px="xs" className={styles.secondaryAction}
            variant={more || appliedFilters.length ? 'light' : 'default'} rightSection={<TicketIcon path={more ? mdiChevronUp : mdiChevronDown} size={0.7} />}
            aria-expanded={more} aria-controls="ticket-extra-filters" onClick={() => setMore(!more)}>
            {t(more ? 'serviceTickets.hide_filters' : 'serviceTickets.more_filters')}
          </Button>
          <RefreshButton label={t('serviceTickets.refresh')} loading={Boolean(data && isValidating)}
            disabled={badRange || searching} onClick={() => void mutate().catch(() => {})} />
          {/* Keep the search width stable while a query becomes active. */}
          <Button h="var(--app-toolbar-field-size)" px={4} variant="subtle" style={{ visibility: filtered ? 'visible' : 'hidden' }}
            onClick={clear}>{t('serviceTickets.clear_filters')}</Button>
        </div>
        <div id="ticket-extra-filters" hidden={!more}>
          {more && <div className={styles.advanced}>
            <AppSelect appearance="toolbar" filterActive={Boolean(filters.priority)}
              aria-label={t('serviceTickets.problem_level')} placeholder={t('serviceTickets.all_levels')}
              clearable value={filters.priority || null} data={['P1', 'P2', 'P3', 'P4']}
              onChange={(priority) => changeFilters({ priority: priority ?? '' })} />
            <Text size="sm" className={styles.rangeLabel}>{t('serviceTickets.date')}</Text>
            <WorkDatePickerInput appearance="toolbar" aria-label={t('serviceTickets.start_from')} placeholder={t('serviceTickets.start_from')}
              clearable value={filters.startFrom || null} minDate="0001-01-02" onChange={(startFrom) => changeFilters({ startFrom: startFrom ?? '' })} />
            <Text size="sm" c="dimmed" aria-hidden="true" className={styles.rangeLabel}>–</Text>
            <WorkDatePickerInput appearance="toolbar" aria-label={t('serviceTickets.start_to')} placeholder={t('serviceTickets.start_to')}
              clearable value={filters.startTo || null} minDate="0001-01-02" error={badRange ? t('serviceTickets.bad_range') : undefined}
              errorProps={{ role: 'alert' }}
              onChange={(startTo) => changeFilters({ startTo: startTo ?? '' })} />
          </div>}
        </div>
        {!more && appliedFilters.length > 0 && <Group gap="xs" mt="xs">
          {appliedFilters.map(({ key, label }) => (
            <Pill key={key} size="md" radius="sm" bg="var(--app-page-field)" withRemoveButton
              removeButtonProps={{ 'aria-hidden': false, tabIndex: 0, 'aria-label': t('serviceTickets.remove_filter', { label }) }}
              onRemove={() => {
                changeFilters({ [key]: '' })
                moreTrigger.current?.focus({ preventScroll: true })
              }}>
              {label} · {filters[key]}
            </Pill>
          ))}
        </Group>}
      </section>
    </WorkspaceToolbar>
    {!editorDay && <MutationFeedback mutation={mutation} />}
    {badRange ? (!more && <Alert color="yellow">{t('serviceTickets.bad_range')}</Alert>) : unauthorized ? <Alert>{t('serviceTickets.login')} <Link to="/account/login">{t('serviceTickets.login_again')}</Link></Alert>
      : <Stack aria-busy={isValidating || searching || phase === 'pending'} inert={searching || undefined}>
        {(phase === 'failed' || phase === 'stale') && <TicketLoadError retry={() => void mutate().catch(() => {})}>{data ? t('serviceTickets.stale_list') : undefined}</TicketLoadError>}
        {phase === 'pending' && <PendingRegion minHeight="calc(224px + 3 * var(--mantine-spacing-md))">
          <Stack>{[1, 2, 3, 4].map((i) => <Skeleton key={i} height={56} />)}</Stack>
        </PendingRegion>}
        {data?.items.length ? <section className={styles.resultsPanel} aria-label={t('serviceTickets.results')}>
          <TicketListHeader />
          <RecordList variant="clickable" aria-label={t('common.tab.service_tickets')}>
            {data.items.map((item) => <TicketListRow key={item.id} item={item} levels={levels} onOpen={(event) => {
              if (searching) { event.preventDefault(); return }
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return
              event.preventDefault()
              void navigate(ticketPath(item.id), { state: origin() })
            }} />)}
          </RecordList>
          <ListFooter className={styles.footer} appearance="compact" total={data.total} page={data.page} pageSize={data.pageSize}
            onPageChange={(page) => { if (!searching) changeFilters({ page }) }}>
            {t(data.total > data.pageSize ? 'serviceTickets.total_page' : 'serviceTickets.total', { count: data.total })}
          </ListFooter>
        </section> : data?.total === 0 && <section aria-label={t('serviceTickets.results')}>
          <Empty iconSize={2} fontSize="sm" gap="xs" className={styles.emptyList} mdiPath={filtered ? mdiMagnify : mdiTicketConfirmationOutline} title={t(filtered ? 'serviceTickets.filtered_empty' : 'serviceTickets.empty')}
            description={t(filtered ? 'serviceTickets.filtered_empty_hint' : 'serviceTickets.empty_hint')} />
        </section>}
      </Stack>}
    <ProductLinesModal opened={catalog} onClose={() => {
      returnToCatalogTrigger.current = true
      showCatalog(false)
    }} onChanged={catalogChanged} />
    {editorDay && <TicketEditorModal owner={owner} today={data?.businessToday ?? editorDay} mutation={mutation} register={register}
      onClose={() => { mutation.clearError(); setEditorDay(undefined) }} />}
    <TicketLeaveDialog dirty={Boolean(draft)} locked={locked} onKeep={() => draft?.keep()} onDiscard={() => draft?.discard()}
      allowNavigation={() => committedNavigation.current} />
  </Stack>
}
