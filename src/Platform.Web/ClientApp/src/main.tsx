import { App } from '@App'
import { WithWiderScreen } from '@App/layout/WithWiderScreen'
import { discardCachedPage, localCacheProvider } from '@App/session/Cache'
import { aTrustView, installATrust } from '@App/session/atrust'
import api, { fetcher } from '@Api'
import { SWRConfig } from 'swr'
import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import resourcesToBackend from 'i18next-resources-to-backend'
import { Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { initReactI18next } from 'react-i18next'
import { createBrowserRouter, RouterProvider } from 'react-router'
import manifest from 'virtual:i18n-manifest'
import { convertLanguage, LanguageProvider } from '@Shared/i18n/I18n'

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .use(
    // implement by custom vite plugin, see plugins/vite-i18n-virtual-manifest.ts
    resourcesToBackend(async (lang: string) => {
      const file = manifest[lang.toLowerCase()]
      if (!file) return {}
      const response = await fetch(`/static/${file}`)
      return response.json()
    })
  )
  .init({
    fallbackLng: (language) => [...new Set([convertLanguage(language ?? 'en-US'), 'en-US'])],
    interpolation: {
      escapeValue: false,
    },
    detection: {
      convertDetectedLanguage: convertLanguage,
    },
  })

const app = ReactDOM.createRoot(document.getElementById('root')!)
if (aTrustView) installATrust(api.instance, () => app.unmount())
else discardCachedPage(() => app.unmount())
const refresh = aTrustView
  ? { refreshInterval: 0, revalidateOnFocus: false, revalidateOnReconnect: false, errorRetryCount: 2 }
  : { refreshInterval: 10000 }

const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <LanguageProvider>
        {/* Keep the SWR cache registered while Activity suspends the desktop's effects. */}
        <SWRConfig value={{ ...refresh, keepPreviousData: true, provider: localCacheProvider, fetcher }}>
          <WithWiderScreen>
            <App />
          </WithWiderScreen>
        </SWRConfig>
      </LanguageProvider>
    ),
  },
])
// i18n may suspend before the first route exists. Keep the document's startup surface until it is ready.
app.render(<Suspense fallback={null}><RouterProvider router={router} /></Suspense>)
