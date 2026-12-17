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
import { Navigate, useLocation, useRoutes } from 'react-router'
import routes from '~react-pages'
import { useModalDrag } from '@Components/DraggableModal'
import { ErrorFallback } from '@Components/ErrorFallback'
import { PageShell } from '@Components/PageShell'
import { defaultDestination } from '@App/navigation/publicNavigation'
import { useDelayedFlag } from '@Components/ui/PendingRegion'
import { useLanguage } from '@Utils/I18n'
import { useCustomTheme } from '@Utils/ThemeOverride'
import { useBanner } from '@Hooks/useConfig'
import { appCssVariables } from '@Utils/ThemeDefinition'
import './styles/App.css'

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
  const page = useRoutes(appRoutes)
  const standalone = standaloneAccountRoute.test(pathname)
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
          <Notifications zIndex={5000} />
          <DatesProvider settings={{ locale }}>
            <AppRoutes />
          </DatesProvider>
        </ErrorBoundary>
      </MantineEmotionProvider>
    </MantineProvider>
  )
}
