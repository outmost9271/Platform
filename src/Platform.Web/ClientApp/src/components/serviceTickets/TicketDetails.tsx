import { ActionIcon, Alert, Button, Group, Skeleton, Stack, Text, Tooltip } from '@mantine/core'
import { mdiAlertOutline, mdiArrowLeft, mdiCheck, mdiCheckCircleOutline, mdiPencilOutline, mdiPlus, mdiRefresh } from '@mdi/js'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router'
import { useSWRConfig } from 'swr'
import { PendingRegion } from '@Components/ui/PendingRegion'
import { useUser } from '@Hooks/useUser'
import { loadModule } from '@Utils/ModuleApi'
import type { TicketListOrigin } from './ServiceTicketsWorkspace'
import { type LifecycleAction, TicketCompletionModal } from './TicketCompletionModal'
import { TicketEditorModal } from './TicketEditorModal'
import { MutationFeedback, TicketLeaveDialog, TicketLoadError } from './TicketFeedback'
import { addFollowUpFormId, TicketFollowUpForm } from './TicketFollowUpForm'
import { TicketCompletion, TicketHeading, TicketMore, TicketSummary } from './TicketPresentation'
import { FollowUpTimeline, TicketLifecycleHistory } from './TicketTimeline'
import { showTicketSuccess, TicketDialog, TicketIcon, TicketPanel } from './TicketVisuals'
import { isTicketId } from './ticketFilters'
import { deleteTicketDraft, deleteTicketDraftsFor, getTicketDraft } from './ticketDrafts'
import { type FollowUp, type FollowUpLocation, type OperationReceipt, ticketListPath, ticketsUrl } from './serviceTicketsApi'
import type { DraftControl, DraftRegistration } from './useTicketDraft'
import { useFollowUpNavigation } from './useFollowUpNavigation'
import { followUpReadFailure, type TicketUnavailableStatus, useTicketReads } from './useTicketReads'
import { type TicketMutation, useTicketMutation } from './useTicketMutation'
import workspace from './TicketWorkspace.module.css'
import styles from './TicketDetails.module.css'

type Action = { type: 'edit' } | { type: 'edit_follow_up'; item: FollowUp } | LifecycleAction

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
  const { state } = useLocation()
  const navigate = useNavigate()
  const { mutate: mutateCache } = useSWRConfig()
  const url = `${ticketsUrl}/${id}`
  const followUrl = `${url}/follow-ups`
  const [blocked, setBlocked] = useState<TicketUnavailableStatus | undefined>(isTicketId(id) ? undefined : 404)
  const { detail, dates, followUps, levels, setPage, history, unavailable, reloadDetail, refresh, refreshFailed } = useTicketReads(owner, url, Boolean(denied || blocked))
  const data = detail.data
  const active = Boolean(data && !data.ticket.completedAt)
  const navigation = useFollowUpNavigation(followUrl, Boolean(data && !denied && !blocked && !unavailable), active, setPage, setBlocked)
  const { interrupt, goToFollowUp, focusComposer } = navigation
  const mounted = useRef(false)
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [mode, setMode] = useState<'auto' | 'closed' | 'open' | 'backfill'>('auto')
  const [formEpoch, setFormEpoch] = useState(0)
  const [action, setAction] = useState<Action | null>(null)
  const [nextAction, setNextAction] = useState<Action | null>(null)
  const continueAfterSave = useRef<Action | null>(null)
  const [saved, setSaved] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, DraftControl>>({})
  const committedNavigation = useRef(false)
  const composerKey = `${id}:follow-up`
  const register = useCallback<DraftRegistration>((key, control) => setDrafts((previous) => {
    if (control) return { ...previous, [key]: control }
    if (!(key in previous)) return previous
    const next = { ...previous }; delete next[key]; return next
  }), [])

  const listState = state as Partial<TicketListOrigin> | null
  const listUrl = typeof listState?.ticketList === 'string' && /^\/reports\?section=service-tickets(?:&|$)/.test(listState.ticketList) ? listState.ticketList : ticketListPath
  const backState = { ticketScroll: listState?.ticketScroll }
  useEffect(() => { window.scrollTo(0, 0) }, [id])
  const applied = (receipt: OperationReceipt) => {
    if (!mounted.current) return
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
    if (kind === 'follow_up.create') setFormEpoch((current) => current + 1)
    if (kind === 'follow_up.create' || kind === 'ticket.reopen') setMode('auto')
    const finish = navigation.afterSave(kind, receipt.followUpId)
    const next = continueAfterSave.current
    continueAfterSave.current = null
    setNextAction(null)
    void refresh().then((latest) => {
      if (finish() && next && latest) setAction(next)
    })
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
    if (mutation.error && !mutation.pending) continueAfterSave.current = null
    const code = mutation.error?.code
    if (!failure && (code === 'ticket_state_changed' || code === 'follow_up_not_found')) {
      void Promise.allSettled([detail.mutate(), dates.mutate(), followUps.mutate()])
    }
  }, [failure, mutation.error, mutation.pending, detail.mutate, dates.mutate, followUps.mutate])
  const openAction = (requested: Action) => {
    if (locked) return
    if (drafts[composerKey]) setNextAction(requested)
    else { mutation.clearError(); setAction(requested) }
  }
  const close = () => { mutation.clearError(); setAction(null) }
  const goToComposer = () => { setMode(data?.todayFollowUpId ? 'backfill' : 'open'); focusComposer() }
  const occupiedDates = (dates.data?.items ?? []).map(({ date }) => date)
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
  const hasDraft = Boolean(drafts[composerKey] || getTicketDraft(owner, composerKey))
  const todayRecorded = active && Boolean(data?.todayFollowUpId)
  const showComposer = Boolean(data) && (hasDraft || active && (!todayRecorded || mode === 'backfill' || mode === 'open'))
  const collapsed = mode === 'closed'
  const expanded = showComposer && !collapsed
  const composerFeedback = expanded && !action && (!mutation.pending || mutation.pending.type === 'follow_up.create')
  const composerTitle = !todayRecorded ? 'serviceTickets.new_follow_up'
    : expanded ? 'serviceTickets.backfill' : 'serviceTickets.today_exists'
  const composerAction = todayRecorded ? (hasDraft ? 'serviceTickets.continue_backfill' : 'serviceTickets.backfill')
    : hasDraft ? 'serviceTickets.continue_editing' : data?.followUpCount ? 'serviceTickets.add_follow_up' : 'serviceTickets.add_first'
  const waitingOnDates = !dates.data || dates.data.ticketVersion !== data?.ticket.version
  const back = <Tooltip label={t('serviceTickets.back')}>
    <ActionIcon component={Link} to={listUrl} state={backState} aria-label={t('serviceTickets.back')}
      variant="default" size="lg" className={styles.back}><TicketIcon path={mdiArrowLeft} /></ActionIcon>
  </Tooltip>
  if (failure) {
    const key = !action ? composerKey : `${id}:${action.type === 'edit_follow_up' ? action.item.id : action.type}`
    return <Stack gap="sm" className={workspace.workspace}>
      {back}
      <TicketUnavailable status={failure} mutation={mutation} draft={drafts[key]} />
    </Stack>
  }
  return <Stack gap="md" pb="xl" className={`${workspace.workspace} ${styles.detail}`} onPointerDownCapture={interrupt} onKeyDownCapture={interrupt}>
    {!data && back}
    {!action && !composerFeedback && <MutationFeedback mutation={mutation} />}
    {!data && !detail.error && <TicketPending />}
    {(detail.error || refreshFailed) && <TicketLoadError retry={() => void refresh()}>{t(saved ? 'serviceTickets.saved_refresh_failed' : 'serviceTickets.load_error')}</TicketLoadError>}
    {data && <>
      <TicketHeading ticket={data.ticket} back={back} actions={<>
        <TicketMore label={t('serviceTickets.ticket_actions')} disabled={locked}
          edit={active ? () => openAction({ type: 'edit' }) : undefined}
          refresh={() => void refresh()} remove={() => openAction({ type: 'delete' })} />
        {active && data.followUpCount > 0 &&
          <Button variant={expanded ? 'light' : 'filled'} leftSection={<TicketIcon path={mdiCheck} />} disabled={locked}
            onClick={() => openAction({ type: 'complete' })}>{t('serviceTickets.complete')}</Button>}
        {!active && <Button leftSection={<TicketIcon path={mdiRefresh} />} disabled={locked}
          onClick={() => openAction({ type: 'reopen' })}>{t('serviceTickets.reopen')}</Button>}
      </>} />
      <TicketSummary ticket={data.ticket} levels={levels} />
      <div className={styles.columns}>
        <Stack component="section" aria-labelledby="ticket-follow-up-heading" gap="sm">
          {navigation.locateError === 'missing' && <Alert color="yellow">{t('serviceTickets.error_follow_up_not_found')}</Alert>}
          {navigation.locateError === 'failed' && <TicketLoadError retry={navigation.retry} />}
          {dates.error && <TicketLoadError retry={() => void dates.mutate().catch(() => {})}>{t('serviceTickets.dates_error')}</TicketLoadError>}
          <FollowUpTimeline count={data.followUpCount} dates={waitingOnDates ? undefined : dates.data} goToFollowUp={goToFollowUp}
            data={followUps.data} error={followUps.error} refresh={() => void followUps.mutate().catch(() => {})}
            setPage={navigation.changePage} active={active} locked={locked || followUps.data?.ticketVersion !== data.ticket.version} focused={navigation.focused}
            onEdit={(item) => openAction({ type: 'edit_follow_up', item })} onDelete={(item) => openAction({ type: 'remove_follow_up', item })} />
        </Stack>
        <div className={styles.sidebar}>
          {!active && <TicketCompletion ticket={data.ticket} completedByName={data.completedByName} />}
          {(active || hasDraft) && <TicketPanel icon={todayRecorded && !expanded ? mdiCheckCircleOutline : mdiPencilOutline}
            title={t(composerTitle)} headingId="ticket-composer-heading"
            aside={hasDraft && <Text size="xs" c="dimmed">{t('serviceTickets.unsaved')}</Text>}>
            {(todayRecorded || collapsed) && <Group gap="xs">
              {todayRecorded && <Button variant="default" onClick={() => goToFollowUp(data.todayFollowUpId!)}>{t('serviceTickets.view_today')}</Button>}
              {!expanded && <Button variant="light" leftSection={<TicketIcon path={mdiPlus} />} disabled={locked} onClick={goToComposer}>
                {t(composerAction)}
              </Button>}
            </Group>}
            {showComposer && <TicketFollowUpForm key={formEpoch} owner={owner} register={register} url={followUrl} detail={data}
              initialDate={mode === 'backfill' || data.todayFollowUpId ? null : data.businessToday} occupiedDates={occupiedDates}
              mutation={mutation} reload={() => followUpReload()} disabled={waitingOnDates || Boolean(action)} showOccupied={goToFollowUp}
              onInvalid={() => { continueAfterSave.current = null }} showFeedback={composerFeedback}
              collapsed={collapsed} onCollapse={() => { setMode('closed'); focusComposer() }} />}
          </TicketPanel>}
          <TicketLifecycleHistory {...history} ticket={data.ticket} />
        </div>
      </div>
      {action?.type === 'edit' && <TicketEditorModal owner={owner} detail={data} today={data.businessToday} mutation={mutation} register={register}
        unavailable={!active} reload={reloadDetail} onClose={close} />}
      {action?.type === 'edit_follow_up' && <TicketFollowUpForm owner={owner} register={register} url={followUrl} detail={data}
        occupiedDates={occupiedDates} item={action.item} mutation={mutation} disabled={waitingOnDates} onClose={close}
        reload={() => followUpReload(action.item)} showOccupied={goToFollowUp} />}
      {action && action.type !== 'edit' && action.type !== 'edit_follow_up' && <TicketCompletionModal owner={owner} register={register}
        action={action} detail={data} url={url} mutation={mutation} reload={reloadDetail} onClose={close} />}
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
