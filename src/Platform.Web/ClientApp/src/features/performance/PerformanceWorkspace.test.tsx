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

const render = (view: string) => renderToStaticMarkup(
  <I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><MemoryRouter initialEntries={[`/performance?view=${view}`]}>
    <PerformanceWorkspace title="绩效管理" />
  </MemoryRouter></MantineProvider></LanguageProvider></I18nextProvider>
)

it.each([
  ['team', '绩效考核', '绩效查阅'],
  ['review', '绩效查阅', '绩效考核'],
])('只有 %s 权限和一个绩效组时保留选中标签和可用的组下拉框', (view, visible, hidden) => {
  const groups = [{ id: 'g', name: '交付组' }]
  read.mockReturnValue({ data: {
    teamGroups: view === 'team' ? groups : [], reviewGroups: view === 'review' ? groups : [], groupId: 'g', cycle: null,
  } })
  const html = render(view)
  const header = html.match(/<header\b.*?<\/header>/s)?.[0] ?? ''
  expect(header.match(/role="tab"/g)).toHaveLength(1)
  expect(header).toContain('aria-selected="true"')
  expect(header).toContain(visible)
  expect(header).not.toContain(hidden)
  const group = html.match(/<input\b[^>]*aria-label="选择绩效组"[^>]*>/)?.[0] ?? ''
  expect(group).toContain('role="combobox"')
  expect(group).toContain('value="交付组"')
  expect(group).not.toMatch(/\sdisabled|aria-disabled="true"/)
})

it('组长查看计划草稿时默认选中自己的姓名，不提供调整参与人入口', () => {
  read.mockReturnValue({ data: {
    selfId: 'a', teamGroups: [{ id: 'g', name: '交付组' }], reviewGroups: [], groupId: 'g', isLeader: true, canEdit: true,
    cycle: {
      planSubmitted: false, resultSubmitted: false, leaderId: 'a', members: [
        { id: 'b', name: '李明', position: '工程师', published: null, rows: [] },
        { id: 'a', name: '陈林', position: '技术主管', published: null, rows: [] },
      ],
    },
  } })
  const html = render('team')
  const member = html.match(/<input\b[^>]*aria-label="选择考核成员"[^>]*>/)?.[0] ?? ''
  expect(member).toContain('value="陈林"')
  expect(html).not.toContain('（本人）')
  expect(html).not.toContain('调整参与人')
  expect(html).toContain('提交全组计划')
})

it('查阅已提交计划时保留三列只读结果，未提交不显示为零分', () => {
  read.mockReturnValue({ data: {
    selfId: 'reviewer', teamGroups: [], reviewGroups: [{ id: 'g', name: '交付组' }], groupId: 'g',
    cycle: {
      planSubmitted: true, resultSubmitted: false, planChanged: false, leaderId: 'a',
      members: [{ id: 'a', name: '组长甲', position: '', published: null, rows: [{
        id: 'r', title: '项目交付', weight: 100, requirement: '按期交付', standard: '按验收比例计分', source: '验收单',
        completion: '', selfScore: null, leaderScore: null,
      }] }],
    },
  } })
  const table = render('review').match(/<table\b.*?<\/table>/s)?.[0] ?? ''
  expect(table).toMatch(/完成情况.*自评得分.*上级得分/s)
  expect(table).not.toMatch(/<(input|textarea)\b/)
  const cells = Array.from(table.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs), ([, cell]) => cell.replace(/<[^>]+>/g, ''))
  expect(cells.slice(-4)).toEqual(['验收单', '—', '—', '—'])
})
