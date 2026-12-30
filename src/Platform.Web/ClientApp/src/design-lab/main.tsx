import { MantineProvider, SegmentedControl } from '@mantine/core'
import { mdiFormatFont } from '@mdi/js'
import { Icon } from '@mdi/react'
import i18next from 'i18next'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { WithWiderScreen } from '@App/layout/WithWiderScreen'
import { appCssVariables, createAppTheme } from '@Shared/theme/ThemeDefinition'
import { AppSelect } from '@Shared/ui/AppSelect'
import { DraggableModal } from '@Shared/ui/DraggableModal'
import common from '../locales/zh-CN/common.json'
import { contacts, history as initialEntries, titles, type Panel } from './brief'
import { Composer, Details, emptyDraft } from './Interactions'
import Timeline from './Timeline'
import Profile from './Profile'
import Opportunities from './Opportunities'
import Notebook from './Notebook'
import '@mantine/core/styles.css'
import '../shared/styles/App.css'
import './lab.css'

const designs = [
  { value: 'a', label: 'A　来往脉络', Sketch: Timeline },
  { value: 'b', label: 'B　客户关系册', Sketch: Profile },
  { value: 'c', label: 'C　项目推进', Sketch: Opportunities },
  { value: 'd', label: 'D　沟通手记', Sketch: Notebook },
]
const fonts = [
  { value: 'auto', label: '方案原配' },
  { value: 'sans', label: '现代黑体' },
  { value: 'serif', label: '宋体标题' },
  { value: 'current', label: '现站字体' },
]
const url = new URL(window.location.href)
const theme = { ...createAppTheme('#09776E'), fontFamily: 'var(--lab-font, var(--lab-sans))' }

function Lab() {
  const [design, setDesign] = useState(() => designs.find(d => d.value === url.searchParams.get('view')) ?? designs[0])
  const [font, setFont] = useState(() => fonts.find(f => f.value === url.searchParams.get('font'))?.value ?? 'auto')
  const [entries, setEntries] = useState(initialEntries)
  const [draft, setDraft] = useState(emptyDraft)
  const [panel, setPanel] = useState<{ name: Panel; index?: number } | null>(null)
  const [notice, setNotice] = useState(false)
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(false), 4500)
    return () => window.clearTimeout(timer)
  }, [notice, entries])
  const { Sketch } = design
  const open = (name: Panel, index?: number) => {
    if (name === 'compose' && index !== undefined && !draft.content && !draft.next && !draft.type) {
      setDraft({ ...emptyDraft, contact: contacts[index].name })
    }
    setNotice(false)
    setPanel({ name, index })
  }
  const composer = <Composer draft={draft} change={setDraft} save={entry => {
    setEntries([{ ...entry, id: entries[0].id + 1 }, ...entries])
    setDraft(emptyDraft)
    setPanel(null)
    setNotice(true)
  }} />

  function changeView(view: string, face: string) {
    const next = designs.find(d => d.value === view) ?? designs[0]
    if (next !== design) window.scrollTo({ top: 0, behavior: 'instant' })
    setDesign(next)
    setFont(face)
    setNotice(false)
    url.searchParams.set('view', next.value)
    url.searchParams.set('font', face)
    window.history.replaceState(null, '', url)
  }

  return <MantineProvider theme={theme} cssVariablesResolver={appCssVariables} forceColorScheme="light">
    <div className="lab" data-font={font}>
      <header className="lab-bar">
        <div className="lab-brand">
          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26">
            <path fill="#087565" d="M2 13C2 6.9 6.9 2 13 2h11v1c0 6.1-4.9 11-11 11H2Z"/>
            <path fill="#52ceb4" d="M2 23c0-4 3-7 7-7h15c0 4-3 7-7 7Z"/>
          </svg>
          客户详情 <span>模拟数据 · 刷新重置</span>
        </div>
        <SegmentedControl aria-label="设计方案" size="sm" value={design.value} onChange={view => changeView(view, font)}
          data={designs.map(({ value, label }) => ({ value, label }))} />
        <div className="lab-tools">
          <AppSelect aria-label="字体对比" size="xs" w={136} allowDeselect={false} data={fonts}
            value={font} leftSection={<Icon path={mdiFormatFont} size={0.75} />} onChange={value => changeView(design.value, value ?? 'auto')} />
        </div>
      </header>
      <div className="lab-canvas">
        <Sketch entries={entries} open={open} composer={composer} />
      </div>
      {notice && <div className="lab-notice" role="status">
        已记入本次预览
        <button type="button" onClick={() => open('history', 0)}>查看记录</button>
        <button type="button" onClick={() => setNotice(false)} aria-label="关闭提示">×</button>
      </div>}
      <DraggableModal opened={!!panel} onClose={() => setPanel(null)} title={panel && titles[panel.name]} size={548}>
        {panel?.name === 'compose' ? composer : panel && <Details name={panel.name} index={panel.index} entries={entries} />}
      </DraggableModal>
    </div>
  </MantineProvider>
}

const i18n = i18next.createInstance()
await i18n.use(initReactI18next).init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: { common } } } })
createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}><WithWiderScreen><Lab /></WithWiderScreen></I18nextProvider>
)
