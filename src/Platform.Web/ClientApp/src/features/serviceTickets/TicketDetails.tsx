import { Alert, Button, Skeleton, Stack } from '@mantine/core'
import { mdiCheck, mdiPlus, mdiRefresh } from '@mdi/js'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import { useSWRConfig } from 'swr'
import { customerReturn } from '@Features/customers/public/customerLinks'
import { DetailBackLink } from '@Shared/ui/DetailBackLink'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { useUser } from '@App/session/useUser'
import { loadModule } from '@Shared/api/moduleApi'
import type { TicketListOrigin } from './ServiceTicketsWorkspace'
import { type LifecycleAction, TicketCompletionModal } from './components/TicketCompletionModal'
import { TicketEditorModal } from './components/TicketEditorModal'
import { MutationFeedback, TicketLeaveDialog, TicketLoadError } from './components/TicketFeedback'
import { TicketFollowUpForm } from './components/TicketFollowUpForm'
import { TicketCompletion, TicketHeading, TicketMore, TicketSummary } from './components/TicketPresentation'
import { FollowUpTimeline } from './components/TicketTimeline'
import { showTicketSuccess, TicketIcon } from './components/TicketVisuals'
import { isTicketId } from './model/ticketFilters'
import { deleteTicketDraft, deleteTicketDraftsFor } from './model/ticketDrafts'
import { type FollowUp, type FollowUpLocation, type OperationReceipt, ticketListPath, ticketsUrl } from './api/serviceTicketsApi'
import type { DraftControl, DraftRegistration } from './hooks/useTicketDraft'
import { useFollowUpNavigation } from './hooks/useFollowUpNavigation'
import { followUpReadFailure, type TicketUnavailableStatus, useTicketReads } from './hooks/useTicketReads'
import { type TicketMutation, useTicketMutation } from './hooks/useTicketMutation'
import workspace from './TicketWorkspace.module.css'
import styles from './TicketDetails.module.css'

type Action = { type: 'edit' } | { type: 'follow_up'; item?: FollowUp } | LifecycleAction

function TicketUnavailable({ status, mutation, draft }: { status: TicketUnavailableStatus; mutation?: TicketMutation; draft?: DraftControl }) {
  const { t } = useTranslation()
  // Capture only the active input before the form unregisters. Never persist it with the receipt.
  const [copy] = useState(() => status === 401 ? draft?.text() : undefined)
  if (status === 403) return <Alert color="red">{t('serviceTickets.error_403')}</Alert>
  if (status === 404) return <>
    {mutation?.pending && <MutationFeedback mutation={mutation} />}
    <Alert color="yellow">{t('serviceTickets.error_ticket_not_found')}</Alert>
  </>
  if (copy && mutation) return <MutationFeedback mutation={{ ...mutation, pending: null, error: { status: 401 } }} copyText={() => copy} />
  return <Alert>{t('serviceTickets.login')} <Link to="/account/login">{t('serviceTickets.login_again')}</Link></Alert>
}

function TicketPending() {
  return <PendingRegion minHeight={231}><Stack><Skeleton h={45} /><Skeleton h={170} /></Stack></PendingRegion>
}

export function TicketDetails({ owner, id }: { owner: string; id: string }) {
  const { user, error, mutate } = useUser()
  const status = error?.status
  const denied = status === 401 || status === 403 ? status : undefined
  const ready = !denied && user?.userId === owner
  // Never start receipt recovery for a fallback owner. On expiry let the mounted form hand off its text.
  const [started, setStarted] = useState(ready)
  if (ready && !started) setStarted(true)
  if (denied && !started) return <TicketUnavailable status={denied} />
  return <>
    {error && !denied && <TicketLoadError retry={() => void mutate()} />}
    {ready || denied ? <TicketContent owner={owner} id={id} denied={denied} /> : !error && <TicketPending />}
  </>
}

function TicketContent({ owner, id, denied }: { owner: string; id: string; denied?: 401 | 403 }) {
  const { t } = useTranslation()
  const { state, pathname, search } = useLocation()
  const navigate = useNavigate()
  const { mutate: mutateCache } = useSWRConfig()
  const url = `${ticketsUrl}/${id}`
  const followUrl = `${url}/follow-ups`
  const [blocked, setBlocked] = useState<TicketUnavailableStatus | undefined>(isTicketId(id) ? undefined : 404)
  const { detail, dates, followUps, levels, setPage, unavailable, reloadDetail, refresh, refreshFailed } = useTicketReads(owner, url, Boolean(denied || blocked))
  const data = detail.data
  const active = Boolean(data && !data.ticket.completedAt)
  const navigation = useFollowUpNavigation(followUrl, Boolean(data && !denied && !blocked && !unavailable), setPage, setBlocked)
  const { interrupt, goToFollowUp } = navigation
  const mounted = useRef(false)
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [action, setAction] = useState<Action | null>(() => state?.focusTicketComposer && !search ? { type: 'follow_up' } : null)
  const [saved, setSaved] = useState(false)
  const [draft, setDraft] = useState<DraftControl | null>(null)
  const register = useCallback<DraftRegistration>((_, control) => setDraft(control), [])
  const committedNavigation = useRef(false)
  const listState = state as Partial<TicketListOrigin> | null
  const listUrl = typeof listState?.ticketList === 'string' && /^\/reports\?section=service-tickets(?:&|$)/.test(listState.ticketList) ? listState.ticketList : ticketListPath
  const customer = customerReturn(state?.customerOrigin, 'tickets')
  const backState = customer ? customer.state : { ticketScroll: listState?.ticketScroll }
  useEffect(() => { window.scrollTo(0, 0) }, [id])
  const applied = (receipt: OperationReceipt) => {
    if (!mounted.current) return
    setSaved(true)
    setAction(null)
    const kind = receipt.operationType
    const draftKey = kind === 'follow_up.create' ? `${id}:follow-up` : kind === 'follow_up.update' ? `${id}:${receipt.followUpId}` :
      kind === 'ticket.update' ? `${id}:edit` : `${id}:${kind?.split('.')[1]}`
    deleteTicketDraft(draftKey)
    if (kind === 'ticket.delete') {
      deleteTicketDraftsFor(id)
      void mutateCache((key) => typeof key === 'string' && key.startsWith(url), undefined, { revalidate: false })
      showTicketSuccess(t('serviceTickets.deleted_ok'))
      committedNavigation.current = true
      void navigate(customer?.to ?? listUrl, { replace: true, state: backState })
      queueMicrotask(() => { committedNavigation.current = false })
      return
    }
    showTicketSuccess(t(kind?.startsWith('follow_up.') && kind !== 'follow_up.delete' ? 'serviceTickets.follow_up_saved' : 'serviceTickets.saved_ok'))
    const finish = navigation.afterSave(kind, receipt.followUpId)
    void refresh().then(finish)
  }
  const mutation = useTicketMutation(owner, id, applied)
  const locked = mutation.busy || Boolean(mutation.pending)
  const writeStatus = mutation.error?.status
  const failure = denied ?? (writeStatus === 401 || writeStatus === 403 ? writeStatus : undefined) ??
    blocked ?? unavailable ?? (mutation.error?.code === 'ticket_not_found' ? 404 : undefined)
  // Keep the terminal status after clearing the cache that reported it.
  if (failure && failure !== blocked) setBlocked(failure)
  useLayoutEffect(() => {
    if (failure && isTicketId(id)) void mutateCache((key) => typeof key === 'string' && key.startsWith(url), undefined, { revalidate: false })
  }, [failure, id, mutateCache, url])
  useEffect(() => {
    const code = mutation.error?.code
    if (!failure && (code === 'ticket_state_changed' || code === 'follow_up_not_found')) {
      void Promise.allSettled([detail.mutate(), dates.mutate(), followUps.mutate()])
    }
  }, [failure, mutation.error, detail.mutate, dates.mutate, followUps.mutate])
  useEffect(() => {
    // Consume “创建并开始跟进” once; refresh and Back should only show the timeline.
    if (!state?.focusTicketComposer) return
    void navigate({ pathname, search }, { replace: true, state: { ...state, focusTicketComposer: false }, preventScrollReset: true })
  }, [state, navigate, pathname, search])
  const openAction = (requested: Action) => {
    if (locked) return
    mutation.clearError()
    setAction(requested)
  }
  const close = () => { mutation.clearError(); setAction(null) }
  const keepAndClose = () => { draft?.keep(); close() }
  const followUpReload = async (item?: FollowUp) => {
    const latest = await reloadDetail()
    if (!latest) return
    if (!item) return { detail: latest }
    try {
      const found = await loadModule<FollowUpLocation>(`${followUrl}/${item.id}`)
      return found.ticketVersion === latest.ticket.version ? { detail: latest, item: found.item } : undefined
    } catch (error) {
      const status = followUpReadFailure(error)
      if (status) setBlocked(status)
      return undefined
    }
  }
  const waitingOnDates = !dates.data || dates.data.ticketVersion !== data?.ticket.version
  const datesNotice = dates.error && <TicketLoadError retry={() => void dates.mutate().catch(() => {})}>{t('serviceTickets.dates_error')}</TicketLoadError>
  const back = <DetailBackLink label={t(customer ? 'customers.back_to_profile' : 'serviceTickets.back')}
    to={customer?.to ?? listUrl} state={backState} />
  if (failure) return <Stack gap="sm" className={workspace.workspace}>
    {back}
    <TicketUnavailable status={failure} mutation={mutation} draft={draft ?? undefined} />
  </Stack>
  return <Stack gap="md" className={`${workspace.workspace} ${styles.detail}`} onPointerDownCapture={interrupt} onKeyDownCapture={interrupt}>
    {!data && back}
    {!action && <MutationFeedback mutation={mutation} />}
    {!data && !detail.error && <TicketPending />}
    {(detail.error || refreshFailed) && <TicketLoadError retry={() => void refresh()}>{t(saved ? 'serviceTickets.saved_refresh_failed' : 'serviceTickets.load_error')}</TicketLoadError>}
    {data && <>
      <TicketHeading ticket={data.ticket} back={back} actions={<>
        <TicketMore label={t('serviceTickets.ticket_actions')} disabled={locked}
          edit={active ? () => openAction({ type: 'edit' }) : undefined}
          refresh={() => void refresh()} remove={() => openAction({ type: 'delete' })} />
        {active && data.followUpCount > 0 &&
          <Button h="var(--app-toolbar-field-size)" variant="light" leftSection={<TicketIcon path={mdiCheck} />} disabled={locked}
            onClick={() => openAction({ type: 'complete' })}>{t('serviceTickets.complete')}</Button>}
        {!active && <Button h="var(--app-toolbar-field-size)" leftSection={<TicketIcon path={mdiRefresh} />} disabled={locked}
          onClick={() => openAction({ type: 'reopen' })}>{t('serviceTickets.reopen')}</Button>}
      </>} />
      <TicketSummary ticket={data.ticket} levels={levels} />
      {!active && <TicketCompletion ticket={data.ticket} completedByName={data.completedByName} />}
      <Stack component="section" aria-labelledby="ticket-follow-up-heading" gap="sm">
        {navigation.locateError === 'missing' && <Alert color="yellow">{t('serviceTickets.error_follow_up_not_found')}</Alert>}
        {navigation.locateError === 'failed' && <TicketLoadError retry={navigation.retry} />}
        {action?.type !== 'follow_up' && datesNotice}
        <FollowUpTimeline count={data.followUpCount} dates={waitingOnDates ? undefined : dates.data} goToFollowUp={goToFollowUp}
          addAction={active && <Button h="var(--app-toolbar-field-size)" leftSection={<TicketIcon path={mdiPlus} />} disabled={locked}
            onClick={() => openAction({ type: 'follow_up' })}>{t('serviceTickets.new_follow_up')}</Button>}
          data={followUps.data} error={followUps.error} refresh={() => void followUps.mutate().catch(() => {})}
          setPage={navigation.changePage} active={active} locked={locked || followUps.data?.ticketVersion !== data.ticket.version} focused={navigation.focused}
          onEdit={(item) => openAction({ type: 'follow_up', item })} onDelete={(item) => openAction({ type: 'remove_follow_up', item })} />
      </Stack>
      {action?.type === 'edit' && <TicketEditorModal owner={owner} detail={data} today={data.businessToday} mutation={mutation} register={register}
        unavailable={!active} reload={reloadDetail} onClose={close} />}
      {action?.type === 'follow_up' && (active || draft) && <TicketFollowUpForm owner={owner} register={register} url={followUrl} detail={data}
        occupiedDates={(dates.data?.items ?? []).map(({ date }) => date)} item={action.item} mutation={mutation} disabled={waitingOnDates}
        datesNotice={datesNotice} onClose={close} onKeep={keepAndClose} reload={() => followUpReload(action.item)}
        showOccupied={(target) => { keepAndClose(); goToFollowUp(target) }} />}
      {action && action.type !== 'edit' && action.type !== 'follow_up' && <TicketCompletionModal owner={owner} register={register}
        action={action} detail={data} url={url} mutation={mutation} reload={reloadDetail} onClose={close} />}
    </>}
    <TicketLeaveDialog dirty={Boolean(draft)} locked={locked} onKeep={() => draft?.keep()} onDiscard={() => draft?.discard()}
      allowNavigation={() => committedNavigation.current} />
  </Stack>
}
