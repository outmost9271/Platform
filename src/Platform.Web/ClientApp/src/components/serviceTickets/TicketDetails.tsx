import { Alert, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { mdiAlertOutline, mdiArrowLeft, mdiCalendarClock, mdiCheck, mdiClipboardTextClockOutline, mdiLockOutline, mdiPlus, mdiRefresh } from '@mdi/js'
import axios from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import useSWR, { useSWRConfig } from 'swr'
import { loadModule } from '@Utils/ModuleApi'
import type { TicketListOrigin } from './ServiceTicketsWorkspace'
import { type LifecycleAction, TicketCompletionModal } from './TicketCompletionModal'
import { TicketEditorModal } from './TicketEditorModal'
import { MutationFeedback, TicketLeaveDialog, TicketLoadError } from './TicketFeedback'
import { addFollowUpFormId, TicketFollowUpForm } from './TicketFollowUpForm'
import { CopyTicketNumber, TicketMore, TicketStatus, TicketSummary, ticketTime } from './TicketPresentation'
import { FollowUpTimeline, TicketLifecycleHistory } from './TicketTimeline'
import { showTicketSuccess, TicketDialog, TicketIcon, TicketPanel } from './TicketVisuals'
import { isTicketId } from './ticketFilters'
import { deleteTicketDraft, deleteTicketDraftsFor, getTicketDraft } from './ticketDrafts'
import { type FollowUp, type FollowUpDates, type FollowUpLocation, loadFollowUps, loadProblemLevels, loadTicketDetails,
  type OperationReceipt, ticketListPath, ticketsUrl } from './serviceTicketsApi'
import type { DraftControl, DraftRegistration } from './useTicketDraft'
import { useTicketBusinessDay } from './useTicketBusinessDay'
import { useTicketMutation } from './useTicketMutation'
import styles from './TicketWorkspace.module.css'

type Action = { type: 'edit' } | { type: 'edit_follow_up'; item: FollowUp } | LifecycleAction
const status = (error: unknown) => axios.isAxiosError(error) ? error.response?.status : undefined

export function TicketDetails({ owner, id }: { owner: string; id: string }) {
  const { t } = useTranslation()
  const { state } = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { mutate: mutateCache } = useSWRConfig()
  const url = `${ticketsUrl}/${id}`
  const followUrl = `${url}/follow-ups`
  const deepLink = params.get('followUpId') ?? ''
  const invalidId = !isTicketId(id)
  const [page, setPage] = useState(1)
  const [focused, setFocused] = useState<string | null>(null)
  const [mode, setMode] = useState<'auto' | 'closed' | 'open' | 'backfill'>('auto')
  const [formEpoch, setFormEpoch] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  const [nextAction, setNextAction] = useState<Action | null>(null)
  const continueAfterSave = useRef<Action | null>(null)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [saved, setSaved] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, DraftControl>>({})
  const [locateError, setLocateError] = useState(false)
  const focusAfterRefresh = useRef(Boolean(state?.focusTicketComposer))
  const committedNavigation = useRef(false)
  const composerKey = `${id}:follow-up`
  const register = useCallback<DraftRegistration>((key, control) => setDrafts((previous) => {
    if (control) return { ...previous, [key]: control }
    if (!(key in previous)) return previous
    const next = { ...previous }; delete next[key]; return next
  }), [])

  const detail = useSWR(invalidId ? null : url, loadTicketDetails, { shouldRetryOnError: false })
  const data = detail.data
  const dates = useSWR(data ? `${followUrl}/dates` : null, loadModule<FollowUpDates>, { shouldRetryOnError: false })
  const followUps = useSWR(data ? `${followUrl}?page=${page}` : null, loadFollowUps, { shouldRetryOnError: false })
  const { data: levels } = useSWR(data ? `${ticketsUrl}/options/problem-levels` : null, loadProblemLevels)
  const listState = state as Partial<TicketListOrigin> | null
  const listUrl = typeof listState?.ticketList === 'string' && /^\/reports\?section=service-tickets(?:&|$)/.test(listState.ticketList) ? listState.ticketList : ticketListPath
  const backState = { ticketScroll: listState?.ticketScroll }
  const refresh = async () => {
    setRefreshFailed(false)
    const results = await Promise.allSettled([detail.mutate(), dates.mutate(), followUps.mutate(),
      mutateCache((key) => typeof key === 'string' && (key.startsWith(`${ticketsUrl}?`) || key.startsWith(`${url}/history?`)))])
    if (results.some((result) => result.status === 'rejected')) setRefreshFailed(true)
    return results[0].status === 'fulfilled' ? results[0].value : undefined
  }
  const recheckDetails = useCallback(() => { void detail.mutate().catch(() => {}) }, [detail.mutate])
  useTicketBusinessDay(recheckDetails)
  useEffect(() => {
    if (!data) return
    const other = [dates.data?.ticketVersion, followUps.data?.ticketVersion].filter(Boolean)
    if (other.some((version) => version !== data.ticket.version)) {
      void Promise.allSettled([detail.mutate(), dates.mutate(), followUps.mutate()])
    }
  }, [data?.ticket.version, dates.data?.ticketVersion, followUps.data?.ticketVersion, detail.mutate, dates.mutate, followUps.mutate])
  useEffect(() => {
    if (!deepLink) return
    if (!isTicketId(deepLink)) return
    const controller = new AbortController()
    void axios.get<FollowUpLocation>(`${followUrl}/${deepLink}`, { signal: controller.signal }).then(({ data: item }) => {
      setLocateError(false); setPage(item.page); setFocused(deepLink)
    }, (error) => { if (!axios.isCancel(error)) setLocateError(true) })
    return () => controller.abort()
  }, [deepLink, followUrl])
  useEffect(() => { window.scrollTo(0, 0) }, [id])
  const goToFollowUp = (target: string) => {
    setLocateError(false)
    if (deepLink === target) {
      void loadModule<FollowUpLocation>(`${followUrl}/${target}`).then(({ page }) => {
        setPage(page); setFocused(target)
        document.getElementById(`follow-up-${target}`)?.focus()
      }, () => setLocateError(true))
    } else setParams({ followUpId: target }, { replace: true, state, preventScrollReset: true })
  }
  const focusComposer = () => {
    window.requestAnimationFrame(() => document.getElementById('ticket-composer-heading')?.focus())
  }
  useEffect(() => {
    if (data && !data.ticket.completedAt && focusAfterRefresh.current) {
      focusAfterRefresh.current = false
      focusComposer()
    }
  }, [data])
  const applied = (receipt: OperationReceipt) => {
    setSaved(true)
    setAction(null)
    const kind = receipt.operationType
    const draftKey = kind === 'follow_up.create' ? composerKey : kind === 'follow_up.update' ? `${id}:${receipt.followUpId}` :
      kind === 'ticket.update' ? `${id}:edit` : `${id}:${kind?.split('.')[1]}`
    deleteTicketDraft(draftKey)
    if (kind === 'ticket.delete') {
      deleteTicketDraftsFor(id)
      void mutateCache((key) => typeof key === 'string' && key.startsWith(url), undefined, { revalidate: false })
      showTicketSuccess(t('serviceTickets.deleted_ok'))
      committedNavigation.current = true
      void navigate(listUrl, { replace: true, state: backState })
      queueMicrotask(() => { committedNavigation.current = false })
      return
    }
    showTicketSuccess(t(kind?.startsWith('follow_up.') && kind !== 'follow_up.delete' ? 'serviceTickets.follow_up_saved' : 'serviceTickets.saved_ok'))
    setFormEpoch((current) => current + 1)
    if (kind === 'follow_up.create' || kind === 'ticket.reopen' || kind === 'follow_up.delete') setMode('auto')
    if (kind === 'ticket.reopen') focusAfterRefresh.current = true
    const next = continueAfterSave.current
    continueAfterSave.current = null
    setNextAction(null)
    if (kind === 'follow_up.delete' && deepLink === receipt.followUpId) {
      setFocused(null); setParams({}, { replace: true, state, preventScrollReset: true })
    }
    void refresh().then((latest) => {
      if (kind === 'follow_up.create' || kind === 'follow_up.update') {
        if (receipt.followUpId) goToFollowUp(receipt.followUpId)
      }
      if (kind === 'follow_up.delete') document.getElementById('ticket-follow-up-heading')?.focus()
      if (next && latest) setAction(next)
    })
  }
  const mutation = useTicketMutation(owner, id, applied)
  const locked = mutation.busy || Boolean(mutation.pending)
  useEffect(() => {
    if (mutation.error && !mutation.pending) continueAfterSave.current = null
    const code = mutation.error?.code
    if (code === 'ticket_state_changed' || code === 'ticket_not_found' || code === 'follow_up_not_found') {
      void Promise.allSettled([detail.mutate(), dates.mutate(), followUps.mutate()])
    }
  }, [mutation.error, mutation.pending, detail.mutate, dates.mutate, followUps.mutate])
  const openAction = (requested: Action) => {
    if (locked) return
    if (drafts[composerKey]) setNextAction(requested)
    else { mutation.clearError(); setAction(requested) }
  }
  const close = () => { mutation.clearError(); setAction(null) }
  const goToComposer = () => { setMode(data?.todayFollowUpId ? 'backfill' : 'open'); focusComposer() }
  const renderMissing = invalidId || status(detail.error) === 404
  const unauthorized = status(detail.error) === 401
  const occupiedDates = (dates.data?.items ?? []).map(({ date }) => date)
  const followUpReload = async (item?: FollowUp) => {
    const latest = await detail.mutate()
    if (!latest) return
    if (!item) return { detail: latest }
    const found = await loadModule<FollowUpLocation>(`${followUrl}/${item.id}`)
    return found.ticketVersion === latest.ticket.version ? { detail: latest, item: found.item } : undefined
  }
  const active = Boolean(data && !data.ticket.completedAt)
  const hasDraft = Boolean(drafts[composerKey] || getTicketDraft(owner, composerKey))
  const todayRecorded = active && Boolean(data?.todayFollowUpId)
  const showComposer = Boolean(data) && (hasDraft || active && (!todayRecorded || mode === 'backfill' || mode === 'open'))
  const collapsed = mode === 'closed' && !locked
  const composerTitle = !todayRecorded ? 'serviceTickets.new_follow_up'
    : showComposer && !collapsed ? 'serviceTickets.backfill' : 'serviceTickets.today_follow_up'
  const waitingOnDates = !dates.data || dates.data.ticketVersion !== data?.ticket.version
  const stalePage = detail.error && !renderMissing && !unauthorized
  return <Stack gap="sm" pb="xl" className={styles.workspace}>
    <nav aria-label={t('serviceTickets.detail')}>
      <Group gap="xs">
        <Button component={Link} to={listUrl} state={backState} leftSection={<TicketIcon path={mdiArrowLeft} />} variant="subtle" size="compact-sm">{t('serviceTickets.back')}</Button>
        <Text size="sm" c="dimmed" aria-hidden="true">/</Text>
        <Text size="sm" fw={600} aria-current="page">{t('serviceTickets.detail')}</Text>
      </Group>
    </nav>
    {(!data || (!action && !showComposer)) && <MutationFeedback mutation={mutation} />}
    {renderMissing && <Alert color="yellow">{t('serviceTickets.error_ticket_not_found')}</Alert>}
    {unauthorized && <Alert>{t('serviceTickets.login')} <Link to="/account/login">{t('serviceTickets.login_again')}</Link></Alert>}
    {!data && !detail.error && !renderMissing && <Stack><Skeleton h={45} /><Skeleton h={170} /></Stack>}
    {stalePage && <TicketLoadError retry={() => void refresh()} />}
    {refreshFailed && <TicketLoadError retry={() => void refresh()}>{t(saved ? 'serviceTickets.saved_refresh_failed' : 'serviceTickets.load_error')}</TicketLoadError>}
    {data && !renderMissing && <>
      <section className={styles.panel} aria-labelledby="ticket-title">
        <header className={styles.detailHeader}>
          <div>
            <div className={styles.detailHeading}>
              <Title order={1} size="h2" id="ticket-title">{data.ticket.customerName}</Title>
              <CopyTicketNumber value={data.ticket.displayNumber} />
              <TicketStatus completed={!active} />
            </div>
          </div>
          <div className={styles.detailActions}>
            <TicketMore label={t('serviceTickets.ticket_actions')} disabled={locked || unauthorized}
              edit={active ? () => openAction({ type: 'edit' }) : undefined}
              refresh={() => void refresh()} remove={() => openAction({ type: 'delete' })} />
            {active ? data.followUpCount > 0
              ? <Button size="sm" leftSection={<TicketIcon path={mdiCheck} />} disabled={locked || unauthorized} onClick={() => openAction({ type: 'complete' })}>{t('serviceTickets.complete')}</Button>
              : <Button size="sm" variant="light" leftSection={<TicketIcon path={mdiPlus} />} disabled={locked || unauthorized} onClick={goToComposer}>{t('serviceTickets.add_first')}</Button>
              : <Button size="sm" variant="light" leftSection={<TicketIcon path={mdiRefresh} />} disabled={locked || unauthorized} onClick={() => openAction({ type: 'reopen' })}>{t('serviceTickets.reopen')}</Button>}
          </div>
        </header>
        <TicketSummary ticket={data.ticket} levels={levels} />
      </section>
      {!active && <TicketPanel headingId="ticket-completion" className={styles.completionNote} icon={mdiLockOutline} title={t('serviceTickets.completion_details')}
        description={t('serviceTickets.read_only')} aside={<Text size="xs" c="dimmed">{data.completedByName} · {ticketTime(data.ticket.completedAt!)} {t('serviceTickets.beijing')}</Text>}>
        <Text size="sm" className={styles.prose}>{data.ticket.completionDetails}</Text>
      </TicketPanel>}
      {(active || hasDraft) && <TicketPanel icon={mdiCalendarClock} title={t(composerTitle)}
        headingId="ticket-composer-heading" focusable description={active && data.followUpCount === 0 ? t('serviceTickets.completion_needs_follow_up') : undefined}>
        <Stack gap="sm">
        {todayRecorded && <Group className={styles.todayRow} justify="space-between">
          <Group gap={7}><TicketIcon path={mdiCheck} /><Text size="sm" fw={600}>{t('serviceTickets.today_exists')}</Text></Group>
          <Group gap={6}>
            <Button variant="light" size="compact-sm" onClick={() => goToFollowUp(data.todayFollowUpId!)}>{t('serviceTickets.view_today')}</Button>
            {(!showComposer || collapsed) && <Button variant="subtle" size="compact-sm" disabled={locked} onClick={goToComposer}>
              {t(hasDraft ? 'serviceTickets.continue_backfill' : 'serviceTickets.backfill')}
            </Button>}
          </Group>
        </Group>}
        {dates.error && <TicketLoadError retry={() => void dates.mutate().catch(() => {})}>{t('serviceTickets.dates_error')}</TicketLoadError>}
        {!todayRecorded && collapsed && <Button variant="subtle" style={{ alignSelf: 'flex-start' }} onClick={goToComposer}>{t('serviceTickets.new_follow_up')}{hasDraft && ` · ${t('serviceTickets.unsaved')}`}</Button>}
        {showComposer && <TicketFollowUpForm key={formEpoch} owner={owner} register={register} url={followUrl} detail={data}
          initialDate={mode === 'backfill' || data.todayFollowUpId ? null : data.businessToday} occupiedDates={occupiedDates}
          mutation={mutation} reload={() => followUpReload()} disabled={waitingOnDates || unauthorized || Boolean(action)} showOccupied={goToFollowUp}
          onInvalid={() => { continueAfterSave.current = null }} showFeedback={!action}
          collapsed={collapsed} onCollapse={() => { setMode('closed'); focusComposer() }} />}
        </Stack>
      </TicketPanel>}
      <TicketPanel icon={mdiClipboardTextClockOutline} title={`${t('serviceTickets.follow_ups')} (${data.followUpCount})`}
        headingId="ticket-follow-up-heading" focusable description={t('serviceTickets.sort_follow_up')}>
        {(locateError || Boolean(deepLink && !isTicketId(deepLink))) && <Alert color="yellow">{t('serviceTickets.error_follow_up_not_found')}</Alert>}
        <FollowUpTimeline data={followUps.data} error={followUps.error} refresh={() => void followUps.mutate().catch(() => {})}
          setPage={(next) => { setPage(next); setFocused(null); if (deepLink) setParams({}, { replace: true, state, preventScrollReset: true }) }}
          active={active} locked={locked || unauthorized || followUps.data?.ticketVersion !== data.ticket.version} focused={focused}
          onEdit={(item) => openAction({ type: 'edit_follow_up', item })} onDelete={(item) => openAction({ type: 'remove_follow_up', item })} />
      </TicketPanel>
      <TicketLifecycleHistory url={url} version={data.ticket.version} completed={!active} onMismatch={recheckDetails} />
      {action?.type === 'edit' && <TicketEditorModal owner={owner} detail={data} today={data.businessToday} mutation={mutation} register={register}
        unavailable={!active || unauthorized} reload={detail.mutate} onClose={close} />}
      {action?.type === 'edit_follow_up' && <TicketFollowUpForm owner={owner} register={register} url={followUrl} detail={data}
        occupiedDates={occupiedDates} item={action.item} mutation={mutation} disabled={waitingOnDates || unauthorized} onClose={close}
        reload={() => followUpReload(action.item)} showOccupied={goToFollowUp} />}
      {action && action.type !== 'edit' && action.type !== 'edit_follow_up' && <TicketCompletionModal owner={owner} register={register}
        action={action} detail={data} url={url} mutation={mutation} reload={detail.mutate} onClose={close} />}
      <TicketDialog opened={Boolean(nextAction)} onClose={() => setNextAction(null)} title={t('serviceTickets.unsaved')} icon={mdiAlertOutline} tone="warning">
        <Stack><Text>{t('serviceTickets.before_action')}</Text><Group>
          <Button variant="default" onClick={() => setNextAction(null)}>{t('serviceTickets.continue_editing')}</Button>
          <Button disabled={!active || waitingOnDates} onClick={() => {
            if (!nextAction) return
            const form = document.getElementById(addFollowUpFormId) as HTMLFormElement | null
            continueAfterSave.current = nextAction; setNextAction(null)
            if (mode === 'closed') setMode('open')
            window.requestAnimationFrame(() => form?.requestSubmit())
          }}>{t('serviceTickets.save_continue')}</Button>
          <Button color="red" variant="light" onClick={() => {
            if (!nextAction) return
            drafts[composerKey]?.discard(); mutation.clearError(); setFormEpoch((current) => current + 1)
            setAction(nextAction); setNextAction(null)
          }}>{t('serviceTickets.discard_continue')}</Button>
        </Group></Stack>
      </TicketDialog>
    </>}
    <TicketLeaveDialog dirty={Object.keys(drafts).length > 0} locked={locked}
      onKeep={() => Object.values(drafts).forEach((draft) => draft.keep())} onDiscard={() => Object.values(drafts).forEach((draft) => draft.discard())}
      allowNavigation={() => committedNavigation.current} />
  </Stack>
}
