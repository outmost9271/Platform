import { Alert, Button, Collapse, Group, SimpleGrid, Skeleton, Stack, Text } from '@mantine/core'
import { mdiFilterVariant, mdiMagnify, mdiPackageVariantClosed, mdiPlus, mdiTicketConfirmationOutline } from '@mdi/js'
import axios from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { Empty } from '@Components/Empty'
import { WorkDatePickerInput } from '@Components/WorkDatePickerInput'
import { AppSelect } from '@Components/ui/AppSelect'
import { ListFooter } from '@Components/ui/ListFooter'
import { RecordList } from '@Components/ui/RecordList'
import { RefreshButton } from '@Components/ui/RefreshButton'
import { SearchInput } from '@Components/ui/SearchInput'
import { ProductLinesModal } from './ProductLinesModal'
import { RemoteChoiceSelect } from './RemoteChoiceSelect'
import { TicketEditorModal } from './TicketEditorModal'
import { MutationFeedback, TicketLeaveDialog, TicketLoadError } from './TicketFeedback'
import { TicketListHeader, TicketListRow } from './TicketListRow'
import { showTicketSuccess, TicketIcon, TicketPageHeader } from './TicketVisuals'
import styles from './TicketWorkspace.module.css'
import { deleteTicketDraft } from './ticketDrafts'
import { invalidRange, readTicketFilters, type TicketFilters, writeTicketFilters } from './ticketFilters'
import { loadProblemLevels, loadTickets, type OperationReceipt, productLineOptionsUrl, ticketPath, ticketsUrl } from './serviceTicketsApi'
import type { DraftControl, DraftRegistration } from './useTicketDraft'
import { useTicketBusinessDay } from './useTicketBusinessDay'
import { useTicketMutation } from './useTicketMutation'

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
  const [input, setInput] = useState({ original: filters.q, text: filters.q })
  const search = input.original === filters.q ? input.text : filters.q
  const setSearch = (text: string) => setInput({ original: filters.q, text })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [editor, showEditor] = useState(false)
  const [catalog, showCatalog] = useState(false)
  const catalogTrigger = useRef<HTMLButtonElement>(null)
  const committedNavigation = useRef(false)
  const [draft, setDraft] = useState<DraftControl | null>(null)
  const register = useCallback<DraftRegistration>((_, control) => setDraft(control), [])
  const controller = useRef<AbortController | null>(null)
  const fetch = useCallback((url: string) => {
    controller.current?.abort()
    controller.current = new AbortController()
    return loadTickets(url, controller.current.signal)
  }, [])
  useEffect(() => () => { controller.current?.abort(); clearTimeout(timer.current) }, [])
  const url = `${ticketsUrl}?${writeTicketFilters(filters)}`
  const { data, error, isValidating, mutate } = useSWR(badRange ? null : url, fetch, { keepPreviousData: true, shouldRetryOnError: false })
  useTicketBusinessDay(useCallback(() => { void mutate().catch(() => {}) }, [mutate]))
  const { data: levels } = useSWR(`${ticketsUrl}/options/problem-levels`, loadProblemLevels)
  const origin = (): TicketListOrigin => ({ ticketList: `/reports?${listSearch}`, ticketScroll: window.scrollY })
  const applied = (receipt: OperationReceipt) => {
    deleteTicketDraft('create')
    showEditor(false)
    void mutateCache((key) => typeof key === 'string' && key.startsWith(`${ticketsUrl}?`)).catch(() => {})
    if (receipt.ticketId) {
      showTicketSuccess(t('serviceTickets.created_ok'))
      committedNavigation.current = true
      void navigate(ticketPath(receipt.ticketId), { state: { ...origin(), focusTicketComposer: true } })
      queueMicrotask(() => { committedNavigation.current = false })
    }
  }
  const mutation = useTicketMutation(owner, null, applied)
  useEffect(() => () => clearTimeout(timer.current), [filters.q])
  useEffect(() => {
    if (params.toString() !== listSearch) setParams(listSearch, { replace: true, preventScrollReset: true })
  }, [listSearch, params, setParams])
  useEffect(() => {
    if (data && !badRange && !isValidating && !error && data.page !== filters.page) {
      setParams(writeTicketFilters({ ...readTicketFilters(params), page: data.page }, true), { replace: true, preventScrollReset: true })
    }
  }, [data, badRange, isValidating, error, filters.page, params, setParams])
  const restored = useRef(false)
  useEffect(() => {
    if (!data || restored.current) return
    restored.current = true
    const from = (location.state as Partial<TicketListOrigin> | null)?.ticketScroll ?? scrollPositions.get(location.key)
    if (from !== undefined) requestAnimationFrame(() => window.scrollTo(0, from))
  }, [data, location.key, location.state])
  const changeFilters = (changed: Partial<TicketFilters>, replace = false) => {
    clearTimeout(timer.current)
    setParams(writeTicketFilters({ ...filters, q: search.trim().slice(0, 120), page: 1, ...changed }, true), { replace, preventScrollReset: true })
  }
  const clear = () => { clearTimeout(timer.current); setSearch(''); setParams('section=service-tickets') }
  const locked = mutation.busy || Boolean(mutation.pending)
  const unauthorized = axios.isAxiosError(error) && error.response?.status === 401
  const filtered = (listSearch !== 'section=service-tickets') && Object.entries(filters).some(([key, value]) => key !== 'page' && Boolean(value))
  const openEditor = () => { mutation.clearError(); showEditor(true) }
  const catalogChanged = (deletedId?: string) => {
    void mutateCache((key) => typeof key === 'string' && key.startsWith(`${productLineOptionsUrl}?`), undefined, { revalidate: true }).catch(() => {})
    if (deletedId && filters.productLineId === deletedId) changeFilters({ productLineId: '' }, true)
    else void mutateCache((key) => typeof key === 'string' && key.startsWith(`${ticketsUrl}?`)).catch(() => {})
  }
  return <Stack gap="sm" pb="xl" className={styles.workspace}>
    <TicketPageHeader title={t('common.tab.service_tickets')} icon={mdiTicketConfirmationOutline} actions={<>
      <Button ref={catalogTrigger} type="button" h="var(--app-toolbar-field-size)" variant="default" aria-haspopup="dialog" leftSection={<TicketIcon path={mdiPackageVariantClosed} />}
        onClick={() => showCatalog(true)}>
        {t('serviceTickets.product_line_management')}
      </Button>
      <Button h="var(--app-toolbar-field-size)" leftSection={<TicketIcon path={mdiPlus} />} disabled={!data || locked || unauthorized} onClick={openEditor}>{t('serviceTickets.add')}</Button>
      <RefreshButton label={t('serviceTickets.refresh')} loading={Boolean(data && isValidating)}
        disabled={badRange} onClick={() => void mutate().catch(() => {})} />
    </>} />
    {!editor && <MutationFeedback mutation={mutation} />}
    <section aria-label={t('serviceTickets.filters')} className={`${styles.panel} ${styles.filterBar}`}>
    <div className={styles.filterHeader}>
      <Group gap={6}><TicketIcon path={mdiFilterVariant} /><Text size="sm" fw={650}>{t('serviceTickets.filters')}</Text></Group>
      {filtered && <Button variant="subtle" size="compact-xs" onClick={clear}>{t('serviceTickets.clear_filters')}</Button>}
    </div>
    <div className={styles.filters}>
      <SearchInput label={t('serviceTickets.search')} value={search} onChange={(event) => {
        const value = event.currentTarget.value.slice(0, 120)
        setSearch(value)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => changeFilters({ q: value.trim() }, true), 300)
      }} />
      <AppSelect appearance="toolbar" label={t('serviceTickets.status')} value={filters.status || 'all'} allowDeselect={false}
        data={['all', 'active', 'completed'].map((value) => ({ value, label: t(`serviceTickets.${value}`) }))}
        onChange={(status) => changeFilters({ status: status === 'all' ? '' : status ?? '' })} />
      <RemoteChoiceSelect appearance="toolbar" url={productLineOptionsUrl} label={t('serviceTickets.product_line')} value={filters.productLineId || null}
        onChange={(productLineId) => changeFilters({ productLineId: productLineId ?? '' })} />
      {/* Reserve the input wrapper's label line only when the button shares a row with fields. */}
      <Button h="var(--app-toolbar-field-size)" className={styles.moreFilters}
        variant={more ? 'light' : 'default'} leftSection={<TicketIcon path={mdiFilterVariant} />} aria-expanded={more} onClick={() => setMore(!more)}>
        {t('serviceTickets.more_filters')}
      </Button>
    </div>
    <Collapse expanded={more}>
      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} className={styles.advanced}>
        <AppSelect appearance="toolbar" label={t('serviceTickets.problem_level')} clearable value={filters.priority || null} data={['P1', 'P2', 'P3', 'P4']}
          onChange={(priority) => changeFilters({ priority: priority ?? '' })} />
        <WorkDatePickerInput appearance="toolbar" label={t('serviceTickets.start_from')} clearable value={filters.startFrom || null} minDate="0001-01-02"
          onChange={(startFrom) => changeFilters({ startFrom: startFrom ?? '' })} />
        <WorkDatePickerInput appearance="toolbar" label={t('serviceTickets.start_to')} clearable value={filters.startTo || null} minDate="0001-01-02"
          onChange={(startTo) => changeFilters({ startTo: startTo ?? '' })} error={badRange ? t('serviceTickets.bad_range') : undefined} />
      </SimpleGrid>
    </Collapse>
    </section>
    {badRange ? <Alert color="yellow">{t('serviceTickets.bad_range')}</Alert> : unauthorized ? <Alert>{t('serviceTickets.login')} <Link to="/account/login">{t('serviceTickets.login_again')}</Link></Alert>
      : <Stack aria-busy={isValidating}>
        {error && <TicketLoadError retry={() => void mutate().catch(() => {})}>{data ? t('serviceTickets.stale_list') : undefined}</TicketLoadError>}
        {!data && !error && <Stack>{[1, 2, 3, 4].map((i) => <Skeleton key={i} height={56} />)}</Stack>}
        {data?.items.length ? <section className={`${styles.panel} ${styles.resultsPanel}`} aria-label={t('serviceTickets.results')}>
          <TicketListHeader />
          <RecordList aria-label={t('common.tab.service_tickets')}>
            {data.items.map((item) => <TicketListRow key={item.id} item={item} levels={levels} onOpen={(event) => {
              if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return
              event.preventDefault()
              scrollPositions.set(location.key, window.scrollY)
              if (scrollPositions.size > 40) scrollPositions.delete(scrollPositions.keys().next().value!)
              void navigate(ticketPath(item.id), { state: origin() })
            }} />)}
          </RecordList>
          <div className={styles.footer}><ListFooter total={data.total} page={data.page} onPageChange={(page) => changeFilters({ page })}>{t('serviceTickets.total_page', { count: data.total })}</ListFooter></div>
        </section> : data && !error && !isValidating && <section className={styles.panel} aria-label={t('serviceTickets.results')}>
          <Empty appearance="panel" className={styles.emptyPanel} mdiPath={filtered ? mdiMagnify : mdiTicketConfirmationOutline} title={t(filtered ? 'serviceTickets.filtered_empty' : 'serviceTickets.empty')}
            description={t(filtered ? 'serviceTickets.filtered_empty_hint' : 'serviceTickets.empty_hint')} />
        </section>}
      </Stack>}
    <ProductLinesModal opened={catalog} onClose={() => {
      showCatalog(false)
      // Nested confirmations temporarily hand off the focus trap and its return target.
      requestAnimationFrame(() => catalogTrigger.current?.focus({ preventScroll: true }))
    }} onChanged={catalogChanged} />
    {editor && data && <TicketEditorModal owner={owner} today={data.businessToday} mutation={mutation} register={register}
      onClose={() => { mutation.clearError(); showEditor(false) }} />}
    <TicketLeaveDialog dirty={Boolean(draft)} locked={locked} onKeep={() => draft?.keep()} onDiscard={() => draft?.discard()}
      allowNavigation={() => committedNavigation.current} />
  </Stack>
}
