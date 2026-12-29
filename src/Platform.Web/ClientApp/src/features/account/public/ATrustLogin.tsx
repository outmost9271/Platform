import { Button, Loader, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { defaultDestination } from '@App/navigation/publicNavigation'
import { usePageTitle } from '@App/navigation/usePageTitle'
import { confirmATrustLogout } from '@App/session/atrust'
import { PendingRegion } from '@Shared/ui/PendingRegion'
import { AccountView } from '../components/AccountView'

type Selection = { status: 'choose'; nonce: string; choices: { id: string; title: string }[] }
const statuses = ['signedOut', 'expired', 'denied', 'unavailable', 'authenticated', 'anonymous'] as const
type Session = Selection | { status: typeof statuses[number] }

// Only carry the intent across the native POST/303. Never persist choices or their nonce.
const logoutIntent = 'platform.atrust.choiceLogout'

async function readSession(signal: AbortSignal): Promise<Session> {
  const response = await fetch('/sso/atrust/session', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    cache: 'no-store', mode: 'same-origin', redirect: 'error',
  })
  if (!response.ok) return { status: 'unavailable' }
  const session: Session = await response.json()
  if (session?.status !== 'choose') return statuses.includes(session?.status) ? session : { status: 'unavailable' }
  const { nonce, choices } = session
  if (typeof nonce !== 'string' || !nonce || !Array.isArray(choices) || !choices.length ||
    !choices.every((item) => typeof item?.id === 'string' && item.id && typeof item.title === 'string' && item.title)) {
    return { status: 'unavailable' }
  }
  return session
}

function Choices({ session }: { session: Selection }) {
  const { t } = useTranslation()
  const [submitting, setSubmitting] = useState<string>()

  // Keep values in hidden inputs: a loading button is disabled and would otherwise drop its value.
  function action(label: string, id = '') {
    return (
      <form key={id} method="post" action={id ? '/sso/atrust/choose' : '/sso/atrust/logout'} onSubmit={(event) => {
        if (submitting !== undefined) return event.preventDefault()
        setSubmitting(id)
        if (!id) {
          try { sessionStorage.setItem(logoutIntent, '1') } catch { /* Storage is optional. */ }
        }
      }}>
        <input type="hidden" name="nonce" value={session.nonce} />
        {id && <input type="hidden" name="choice" value={id} />}
        <Button fullWidth type="submit" variant={id ? 'light' : 'default'} loading={submitting === id} disabled={submitting !== undefined}>
          {label}
        </Button>
      </form>
    )
  }

  return <>{session.choices.map(({ id, title }) => action(title, id))}{action(t('account.atrust.logout'))}</>
}

export default function ATrustLogin() {
  const { t } = useTranslation(undefined, { keyPrefix: 'account.atrust' })
  const [session, setSession] = useState<Session>()
  const title = t(session?.status === 'choose' ? 'choose' : 'title')
  usePageTitle(title)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void readSession(signal).then((current) => {
      if (signal.aborted) return
      try {
        const submitted = sessionStorage.getItem(logoutIntent)
        sessionStorage.removeItem(logoutIntent)
        if (submitted && current.status === 'signedOut') confirmATrustLogout('selection')
      } catch { /* The server still handles logout if storage is blocked. */ }
      setSession(current)
    }).catch(() => {
      if (!signal.aborted) setSession({ status: 'unavailable' })
    })
    return () => controller.abort()
  }, [])

  return (
    <AccountView title={title} withBrandLink={false}>
      {!session ? <PendingRegion minHeight={88}><Loader mx="auto" /></PendingRegion> : session.status === 'choose' ? (
        <Choices session={session} />
      ) : (
        <>
          <Text size="sm" ta="center" role="status">{t(session.status)}</Text>
          {session.status === 'authenticated' ? (
            <Button component="a" fullWidth href={defaultDestination.link}>{t('reports')}</Button>
          ) : (
            <Button component="a" fullWidth href="/sso/atrust/start">{t('start')}</Button>
          )}
        </>
      )}
    </AccountView>
  )
}
