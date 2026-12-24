import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { journeyLayout } from '../model/journeyLayout'
import { HorizontalStages } from './HorizontalStages'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const stages = ['需求识别', '价值认可', '推动立项', '引导采购', '制定投标策略', '项目完结'].map((name, index) => ({
  name, number: index + 1, fields: [], tasks: [1, 2, 3].map(i => `${name}事项${i}`),
}))
const saved = Object.fromEntries(stages.map(stage => [stage.number, { fields: {}, completedTasks: stage.tasks }]))
function render({ path = stages, position = 2, view = path[position].number, closed = false, result = '' }: {
  path?: typeof stages; position?: number; view?: number; closed?: boolean; result?: string
} = {}) {
  const draft = { fields: { 项目结果: result }, completedTasks: path[position].tasks.slice(0, 1) }
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider>
    <HorizontalStages stages={path} position={position} view={view} closed={closed} saved={saved} draft={draft}
      editing={!closed && view === path[position].number} busy={false} onView={() => {}} onCheck={() => {}} />
  </MantineProvider></LanguageProvider></I18nextProvider>)
}
const boxes = (html: string) => html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? []

describe('横向项目进展', () => {
  it('按阶段排列确认事项，仅当前列可操作，回退后的未来列不回显保留的勾选', () => {
    const html = render()
    const inputs = boxes(html)
    expect(inputs).toHaveLength(18)
    expect(inputs.flatMap((tag, i) => tag.includes('disabled') ? [] : [i])).toEqual([6, 7, 8])
    expect(inputs.filter(tag => tag.includes(' checked'))).toHaveLength(7)
    expect(html.indexOf('价值认可事项3')).toBeLessThan(html.indexOf('推动立项事项1'))
    const history = boxes(render({ view: 1 }))
    expect(history.every(tag => tag.includes('disabled'))).toBe(true)
    expect(history[6]).toContain(' checked')
  })
  it('简化路径只展示三列，未选赢单时不能勾选交付，输单或失效时不显示交付清单', () => {
    const path = [stages[0], stages[3], stages[5]]
    const html = render({ path })
    expect(html).not.toContain('价值认可')
    expect(boxes(html)).toHaveLength(9)
    expect(boxes(html).every(tag => tag.includes('disabled'))).toBe(true)
    expect(boxes(render({ path, result: 'won' })).filter(tag => !tag.includes('disabled'))).toHaveLength(3)
    for (const result of ['lost', 'invalid']) expect(boxes(render({ path, result }))).toHaveLength(6)
    expect(boxes(render({ path, result: 'won', closed: true })).every(tag => tag.includes('disabled'))).toBe(true)
  })
  it('仅显式横版入口带入布局，不传递无关参数，不改普通链接', () => {
    for (const query of ['', 'layout=other']) {
      const normal = journeyLayout(new URLSearchParams(query))
      expect(normal.projectPath('p')).toBe('/projects/p')
      expect(normal.viewParams('stage').toString()).toBe('')
    }
    const alternate = journeyLayout(new URLSearchParams('layout=horizontal&view=quote&quoteId=old'))
    expect(alternate.projectPath()).toBe('/projects?layout=horizontal')
    expect(alternate.projectPath('p')).toBe('/projects/p?layout=horizontal')
    expect(alternate.viewParams('cost').toString()).toBe('view=cost&layout=horizontal')
    expect(alternate.viewParams('stage').toString()).toBe('layout=horizontal')
  })
})
