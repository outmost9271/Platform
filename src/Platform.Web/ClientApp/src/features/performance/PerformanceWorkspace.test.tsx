import { MantineProvider } from '@mantine/core'
import { ModalsProvider } from '@mantine/modals'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { PerformanceWorkspace } from './PerformanceWorkspace'
import { PersonalSheet } from './PersonalSheet'
import { permissions, toInput, type Workspace } from './model'

vi.mock('@App/navigation/usePageTitle', () => ({ usePageTitle: vi.fn() }))
const read = vi.hoisted(() => vi.fn())
vi.mock('./usePerformance', () => ({ usePerformance: read }))
const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })

const render = (view: string) => renderToStaticMarkup(
  <I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider><MemoryRouter initialEntries={[`/performance?view=${view}`]}>
    <ModalsProvider><PerformanceWorkspace title="绩效管理" /></ModalsProvider>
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
        { id: 'b', name: '李明', position: '工程师', rows: [] },
        { id: 'a', name: '陈林', position: '技术主管', rows: [] },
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

it.each([
  { plan: false, result: false, leader: true, submit: '提交全组计划' },
  { plan: false, result: false, leader: true, revisingPlan: true, submit: '重新提交全组计划' },
  { plan: true, result: false, leader: false, submit: '' },
  { plan: true, result: false, leader: true, submit: '提交全组结果' },
  { plan: true, result: true, leader: true, submit: '' },
  { plan: true, result: true, leader: true, resultChanged: true, submit: '重新提交全组结果' },
  { plan: true, result: true, leader: false, resultChanged: true, submit: '' },
])('按阶段和身份控制编辑、修订及重新提交：%o', ({ plan, result, leader, revisingPlan = false, resultChanged = false, submit }) => {
  const canRevisePlan = leader && plan && !result
  const row = {
    id: 'r', title: '项目交付', weight: 100, requirement: '按期交付', standard: '按验收比例计分', source: '验收单',
    completion: result ? '已验收' : '', selfScore: result ? 101 : null, leaderScore: result ? 101 : null,
  }
  read.mockReturnValue({ data: {
    selfId: 'a', teamGroups: [{ id: 'g', name: '交付组' }], reviewGroups: [], groupId: 'g', isLeader: leader, canEdit: true,
    cycle: {
      planSubmitted: plan, resultSubmitted: result, canRevisePlan, revisingPlan, resultChanged, leaderId: leader ? 'a' : 'b',
      members: [{ id: 'a', name: '陈林', position: '', rows: [row], lastSubmittedRows: revisingPlan || result
        ? [{ ...row, completion: resultChanged ? '上次提交的说明' : row.completion }] : null }],
    },
  } })
  const html = render('team')
  expect(html).not.toContain('aria-label="绩效内容"')
  const table = html.match(/<table\b.*?<\/table>/s)?.[0] ?? ''
  expect(table).toMatch(/考核项目.*权重.*指标要求.*评分标准.*数据来源.*完成情况.*自评得分.*上级得分/s)
  expect(table.includes('aria-label="考核项目"')).toBe(!plan)
  expect(table.includes('aria-label="完成情况"')).toBe(plan)
  expect(table.includes('aria-label="自评得分"')).toBe(plan)
  expect(table.includes('aria-label="上级得分"')).toBe(plan && leader)
  expect(html.includes('新增项目')).toBe(!plan)
  expect(html.includes('>修订计划<')).toBe(canRevisePlan)
  expect(html.includes('上级仍可见原计划')).toBe(revisingPlan)
  expect(html).not.toContain('撤回')
  expect(html.includes('恢复上次提交')).toBe(revisingPlan || resultChanged)
  if (resultChanged) expect(html).toMatch(/恢复上次提交.*>保存</s)
  if (submit) expect(html).toContain(submit)
  else expect(html).not.toContain('提交全组')
})

it('结果只在本地编辑、尚未保存时也能从保存按钮旁恢复，包括未输入完整的分值', () => {
  const row = { id: 'r', title: '交付', weight: 100, requirement: '按期', standard: '验收', source: '验收单',
    completion: '按期完成', selfScore: 98, leaderScore: 98 }
  const member = { id: 'a', name: '陈林', position: '', rows: [row], lastSubmittedRows: [row] }
  const cycle = { version: 3, planSubmitted: true, resultSubmitted: true, canRevisePlan: false,
    revisingPlan: false, resultChanged: false, leaderId: 'b', members: [member] }
  const data: Workspace = { selfId: 'a', groupId: 'g', canEdit: true, isLeader: false, requestToken: '', teamGroups: [], reviewGroups: [], cycle }
  const html = renderToStaticMarkup(<MantineProvider>
    <PersonalSheet member={member} cycle={cycle} rights={permissions('team', data, member.id)}
      inputs={[{ ...toInput(row), selfScore: '9.' }]} rows={null} dirty saving={false} locked={false}
      update={vi.fn()} discard={vi.fn()} save={vi.fn()} />
  </MantineProvider>)
  const buttons = html.match(/<button\b.*?<\/button>/gs) ?? []
  expect(buttons.at(-2)).toContain('恢复上次提交')
  expect(buttons.at(-2)).not.toContain('disabled')
  expect(buttons.at(-1)).toContain('>保存<')
})

it('查阅已提交计划时保留三列只读结果，未提交不显示为零分', () => {
  read.mockReturnValue({ data: {
    selfId: 'reviewer', teamGroups: [], reviewGroups: [{ id: 'g', name: '交付组' }], groupId: 'g',
    cycle: {
      planSubmitted: true, resultSubmitted: false, canRevisePlan: false, leaderId: 'a',
      members: [{ id: 'a', name: '组长甲', position: '', rows: [{
        id: 'r', title: '项目交付', weight: 100, requirement: '按期交付', standard: '按验收比例计分', source: '验收单',
        completion: '', selfScore: null, leaderScore: null,
      }] }],
    },
  } })
  const html = render('review')
  expect(html).not.toContain('恢复上次提交')
  const table = html.match(/<table\b.*?<\/table>/s)?.[0] ?? ''
  expect(table).toMatch(/完成情况.*自评得分.*上级得分/s)
  expect(table).not.toMatch(/<(input|textarea)\b/)
  const cells = Array.from(table.matchAll(/<td\b[^>]*>(.*?)<\/td>/gs), ([, cell]) => cell.replace(/<[^>]+>/g, ''))
  expect(cells.slice(-4)).toEqual(['验收单', '—', '—', '—'])
})
