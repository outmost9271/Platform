import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { PerformanceWorkspace } from './PerformanceWorkspace'

vi.mock('@App/navigation/usePageTitle', () => ({ usePageTitle: vi.fn() }))
const read = vi.hoisted(() => vi.fn())
vi.mock('./usePerformance', () => ({ usePerformance: read }))
const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })

it.each([
  ['team', '绩效考核', '绩效查阅'],
  ['review', '绩效查阅', '绩效考核'],
])('只有 %s 权限时仍在页头显示并选中唯一的标签', (view, visible, hidden) => {
  const groups = [{ id: 'g', name: '交付组' }]
  read.mockReturnValue({ data: {
    teamGroups: view === 'team' ? groups : [], reviewGroups: view === 'review' ? groups : [], groupId: 'g', cycle: null,
  } })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><MemoryRouter initialEntries={[`/performance?view=${view}`]}>
      <PerformanceWorkspace title="绩效管理" />
    </MemoryRouter></MantineProvider></LanguageProvider></I18nextProvider>
  )
  const header = html.match(/<header\b.*?<\/header>/s)?.[0] ?? ''
  expect(header.match(/role="tab"/g)).toHaveLength(1)
  expect(header).toContain('aria-selected="true"')
  expect(header).toContain(visible)
  expect(header).not.toContain(hidden)
})
