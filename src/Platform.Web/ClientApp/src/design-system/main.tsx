import 'dayjs/locale/zh'
import i18next from 'i18next'
import { createRoot } from 'react-dom/client'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { SWRConfig } from 'swr'
import { fetcher } from '@Api'
import { WithWiderScreen } from '@App/layout/WithWiderScreen'
import '@mantine/core/styles.css'
import '@mantine/dates/styles.css'
import common from '../locales/zh-CN/common.json'
import customers from '../locales/zh-CN/customers.json'
import reports from '../locales/zh-CN/reports.json'
import serviceTickets from '../locales/zh-CN/serviceTickets.json'
import '../shared/styles/App.css'
import { LiveShowcase } from './LiveShowcase'
import { Showcase } from './Showcase'
import './showcase.css'

const i18n = i18next.createInstance()
await i18n.use(initReactI18next).init({
  lng: 'zh-CN',
  fallbackLng: 'zh-CN',
  resources: { 'zh-CN': { translation: { common, customers, reports, serviceTickets } } },
  interpolation: { escapeValue: false },
})

createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}>
    <WithWiderScreen>
      {new URLSearchParams(window.location.search).get('view') === 'fixture' ? (
        <Showcase />
      ) : (
        <SWRConfig value={{ fetcher }}>
          <LiveShowcase />
        </SWRConfig>
      )}
    </WithWiderScreen>
  </I18nextProvider>
)
