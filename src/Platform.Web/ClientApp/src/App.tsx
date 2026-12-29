// Load library defaults before the shell and page CSS modules.
import '@mantine/core/styles.css'
import '@mantine/dates/styles.css'
import '@mantine/dropzone/styles.css'
import '@mantine/notifications/styles.css'
import { Center, Loader, MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { emotionTransform, MantineEmotionProvider } from '@mantine/emotion'
import { ModalsProvider } from '@mantine/modals'
import { Notifications } from '@mantine/notifications'
import { FC, lazy, Suspense } from 'react'
import { ErrorBoundary } from 'react-error-boundary'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useMatch, useRoutes } from 'react-router'
import routes from '~react-pages'
import { useModalDrag } from '@Shared/ui/DraggableModal'
import { ErrorFallback } from '@App/layout/ErrorFallback'
import { PageShell } from '@App/layout/PageShell'
import { defaultDestination } from '@App/navigation/publicNavigation'
import { aTrustView } from '@App/session/atrust'
import { useDelayedFlag } from '@Shared/ui/PendingRegion'
import { useLanguage } from '@Shared/i18n/I18n'
import { useCustomTheme } from '@App/theme/ThemeOverride'
import { useBanner } from '@Hooks/useConfig'
import { appCssVariables } from '@Shared/theme/ThemeDefinition'
import './shared/styles/App.css'

const ATrustLogin = lazy(() => import('@Features/account/public/ATrustLogin'))
const TicketReports = lazy(() => import('./pages/Reports'))
const appRoutes = [
  { path: '/', element: <Navigate to={defaultDestination.link} replace /> },
  { path: '/reports/service-tickets/:ticketId', element: <TicketReports /> },
  ...routes,
]

const standaloneAccountRoute = /^\/account\/(login|register|confirm|pending|recovery|reset|verify)\/?$/i

function RoutePending({ standalone }: { standalone: boolean }) {
  const visible = useDelayedFlag(true)
  return (
    <Center mih="100dvh" aria-busy="true" bg={standalone ? undefined : 'var(--app-page-surface)'}>
      {visible && <Loader />}
    </Center>
  )
}

const AppRoutes: FC = () => {
  const { pathname, search } = useLocation()
  const route = useRoutes(appRoutes)
  // Match decoded paths just like the file router, including direct links and SPA history entries.
  const account = useMatch('/account/:page')
  const standalone = aTrustView
    ? aTrustView === 'anonymous' || (!!account && account.params.page?.toLowerCase() !== 'profile')
    : standaloneAccountRoute.test(pathname)
  const page = aTrustView && standalone ? <ATrustLogin key={pathname} /> : route
  const { t } = useTranslation()
  const modalProps = useModalDrag()
  // Keep provider-created confirmations inside the same activity as the page and its portals.
  const content = (
    <ModalsProvider
      modalProps={modalProps}
      labels={{ confirm: t('common.modal.confirm'), cancel: t('common.modal.cancel') }}
    >
      <ErrorBoundary FallbackComponent={ErrorFallback} resetKeys={[pathname, search]}>
        <Suspense fallback={<RoutePending standalone={standalone} />}>
          {page}
        </Suspense>
      </ErrorBoundary>
    </ModalsProvider>
  )

  return standalone ? content : <PageShell>{content}</PageShell>
}

export const App: FC = () => {
  useBanner()

  const { locale } = useLanguage()
  const { theme } = useCustomTheme()

  return (
    <MantineProvider
      theme={theme}
      cssVariablesResolver={appCssVariables}
      defaultColorScheme="light"
      deduplicateInlineStyles
      stylesTransform={emotionTransform}
    >
      <MantineEmotionProvider>
        <ErrorBoundary FallbackComponent={ErrorFallback}>
          <Notifications
            zIndex={5000}
            position="bottom-left"
            containerWidth={352}
            transitionDuration={160}
            styles={{
              root: {
                pointerEvents: 'none',
                '&[data-position="bottom-left"]': { marginInlineStart: 'var(--app-shell-navbar-offset, 0px)' },
              },
              notification: {
                pointerEvents: 'auto',
                backgroundColor: 'var(--app-dialog-surface)',
                boxShadow: 'var(--mantine-shadow-sm)',
                overflowWrap: 'anywhere',
                '& .mantine-Notification-title, & .mantine-Notification-description': {
                  color: 'var(--mantine-color-text)',
                },
                '& .mantine-Notification-description[data-with-title]': { color: 'var(--mantine-color-dimmed)' },
                '@media (prefers-reduced-motion: reduce)': { transition: 'none !important' },
              },
            }}
          />
          <DatesProvider settings={{ locale }}>
            <AppRoutes />
          </DatesProvider>
        </ErrorBoundary>
      </MantineEmotionProvider>
    </MantineProvider>
  )
}
