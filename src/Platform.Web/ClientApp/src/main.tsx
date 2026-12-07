import { App } from '@App'
import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import resourcesToBackend from 'i18next-resources-to-backend'
import ReactDOM from 'react-dom/client'
import { initReactI18next } from 'react-i18next'
import { createBrowserRouter, RouterProvider } from 'react-router'
import manifest from 'virtual:i18n-manifest'
import { convertLanguage, LanguageProvider } from '@Utils/I18n'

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

const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <LanguageProvider>
        <App />
      </LanguageProvider>
    ),
  },
])
app.render(<RouterProvider router={router} />)
