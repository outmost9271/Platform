import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '@Shared/i18n/I18n'
import { projectSteps } from '../model/workflow'
import { HorizontalStages } from './HorizontalStages'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: {} } } })
const stages = ['需求识别', '价值认可', '推动立项', '引导采购', '制定投标策略', '项目完结'].map((name, index) => ({
  name, number: index + 1, fields: [], tasks: [1, 2, 3].map(i => `${name}事项${i}`),
}))
const saved = Object.fromEntries(stages.map(stage => [stage.number, { fields: {}, completedTasks: stage.tasks }]))
function render({ path = stages, position = 2, view = path[position].number, closed = false, result = '', earlyClosingFrom }: {
  path?: typeof stages; position?: number; view?: number; closed?: boolean; result?: '' | 'won' | 'lost' | 'invalid'; earlyClosingFrom?: number
} = {}) {
  const draft = { fields: { 项目结果: result }, completedTasks: path[position].tasks.slice(0, 1) }
  const steps = projectSteps({ stage: closed ? 7 : path[position].number, stagePath: path.map(stage => stage.number),
    result: closed && result ? result : 'open', content: { earlyClosingFrom } }, { stages })
  return renderToStaticMarkup(<I18nextProvider i18n={i18n}><LanguageProvider><MantineProvider>
    <HorizontalStages steps={steps} earlyClosing={earlyClosingFrom != null} view={view} closed={closed} saved={saved} draft={draft}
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
  it('提前完结保留原序号，不展示跳过阶段的旧勾选，也不在选择结果前展示交付事项', () => {
    const html = render({ position: 5, earlyClosingFrom: 2 })
    expect(html).toContain('6 项目完结')
    expect(html).not.toMatch(/推动立项|引导采购|制定投标策略|项目完结确认事项/)
    expect(boxes(html)).toHaveLength(6)
    expect(boxes(html).every(tag => tag.includes('disabled'))).toBe(true)
    expect(html.match(/已完成/g)).toHaveLength(1)
    const path = [stages[0], stages[3], stages[5]]
    const closed = render({ path, earlyClosingFrom: 1, closed: true, result: 'lost' })
    expect(closed).toContain('3 项目完结')
    expect(closed).not.toContain('引导采购')
    expect(closed.match(/已完成/g)).toHaveLength(1)
  })
  it('简化路径只展示三列，未选赢单时不能勾选交付，输单或无效时不显示交付清单', () => {
    const path = [stages[0], stages[3], stages[5]]
    const html = render({ path })
    expect(html).not.toContain('价值认可')
    expect(boxes(html)).toHaveLength(9)
    expect(boxes(html).every(tag => tag.includes('disabled'))).toBe(true)
    expect(boxes(render({ path, result: 'won' })).filter(tag => !tag.includes('disabled'))).toHaveLength(3)
    for (const result of ['lost', 'invalid'] as const) expect(boxes(render({ path, result }))).toHaveLength(6)
    expect(boxes(render({ path, result: 'won', closed: true })).every(tag => tag.includes('disabled'))).toBe(true)
  })
})
