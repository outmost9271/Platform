import 'dayjs/locale/zh'
import i18next from 'i18next'
import { useEffect, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { SWRConfig } from 'swr'
import { fetcher } from '@Api'
import { WithWiderScreen } from '@App/layout/WithWiderScreen'
import { loginUrl } from '@App/navigation/loginRedirect'
import { discardCachedPage } from '@App/session/Cache'
import { useUser } from '@App/session/useUser'
import '@mantine/core/styles.css'
import '@mantine/dates/styles.css'
import common from '../locales/zh-CN/common.json'
import customers from '../locales/zh-CN/customers.json'
import serviceTickets from '../locales/zh-CN/serviceTickets.json'
import '../shared/styles/App.css'
import { LiveShowcase } from './LiveShowcase'
import { Showcase } from './Showcase'
import './showcase.css'

const i18n = i18next.createInstance()
await i18n.use(initReactI18next).init({
  lng: 'zh-CN',
  fallbackLng: 'zh-CN',
  resources: { 'zh-CN': { translation: { common, customers, serviceTickets } } },
  interpolation: { escapeValue: false },
})

function SiteShowcase({ children }: PropsWithChildren) {
  const { status, user } = useUser({ watchSession: true })
  useEffect(() => {
    if (status === 'anonymous' || status === 'unavailable') window.location.replace(loginUrl(window.location))
  }, [status])
  return status === 'authenticated' && user?.userId ? children : null
}

const preview = new URLSearchParams(window.location.search).get('view') === 'fixture' ? <Showcase /> : <LiveShowcase />
const app = createRoot(document.getElementById('root')!)
const standalone = import.meta.env.MODE === 'standalone-showcase'
if (!standalone) discardCachedPage(() => app.unmount())
app.render(
  <I18nextProvider i18n={i18n}>
    <WithWiderScreen>
      <SWRConfig value={{ fetcher }}>
        {standalone ? preview : <SiteShowcase>{preview}</SiteShowcase>}
      </SWRConfig>
    </WithWiderScreen>
  </I18nextProvider>
)
