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
import { useLocation, useRoutes } from 'react-router'
import { SWRConfig } from 'swr'
import routes from '~react-pages'
import { useModalDrag } from '@Components/DraggableModal'
import { ErrorFallback } from '@Components/ErrorFallback'
import { PageShell } from '@Components/PageShell'
import { localCacheProvider } from '@Utils/Cache'
import { useLanguage } from '@Utils/I18n'
import { useCustomTheme } from '@Utils/ThemeOverride'
import { useBanner } from '@Hooks/useConfig'
import { fetcher } from '@Api'
import { appCssVariables } from '@Utils/ThemeDefinition'
import './styles/App.css'

const TicketReports = lazy(() => import('./pages/Reports'))
const appRoutes = [{ path: '/reports/service-tickets/:ticketId', element: <TicketReports /> }, ...routes]

const standaloneAccountRoute = /^\/account\/(login|register|confirm|pending|recovery|reset|verify)\/?$/i

const AppRoutes: FC = () => {
  const { pathname } = useLocation()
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
      <Suspense
        fallback={
          <Center h="100dvh">
            <Loader />
          </Center>
        }
      >
        {page}
      </Suspense>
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
            <SWRConfig
              value={{
                refreshInterval: 10000,
                keepPreviousData: true,
                provider: localCacheProvider,
                fetcher,
              }}
            >
              <AppRoutes />
            </SWRConfig>
          </DatesProvider>
        </ErrorBoundary>
      </MantineEmotionProvider>
    </MantineProvider>
  )
}
