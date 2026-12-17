import { MantineProvider } from '@mantine/core'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'
import selectionClasses from '@Shared/styles/SelectionControls.module.css'
import { AppSelect } from './AppSelect'
import { CalendarDay } from './CalendarDay'
import { FormActions } from './FormActions'
import common from '../../locales/zh-CN/common.json'
import { ListFooter, PageNumbers } from './ListFooter'
import { PendingRegion } from './PendingRegion'
import { RecordList, RecordListItem } from './RecordList'
import { RowAction } from './RowAction'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: { common } } } })
const render = (children: React.ReactNode) => renderToStaticMarkup(
  <I18nextProvider i18n={i18n}><MantineProvider>{children}</MantineProvider></I18nextProvider>
)

describe('共享UI呈现契约', () => {
  it('日期角标由调用方决定，不自行推算日报或工单状态', () => {
    const plain = renderToStaticMarkup(<CalendarDay day="2026-12-07" />)
    expect(plain).toContain('>7</span>')
    expect(plain).not.toContain('data-status')
    expect(renderToStaticMarkup(<CalendarDay day="2026-12-07" status="submitted" />)).toContain(
      'data-status="submitted"'
    )
    expect(renderToStaticMarkup(<CalendarDay day="2026-12-07" status="missing" />)).toContain('data-status="missing"')
  })

  it('列表保留原生列表语义、可访问名称和调用方属性', () => {
    const html = renderToStaticMarkup(
      <RecordList aria-label="产品线" className="custom-list">
        <RecordListItem aria-busy="true" className="custom-row">
          产品说明
        </RecordListItem>
      </RecordList>
    )
    expect(html).toContain('<ul aria-label="产品线"')
    expect(html).toContain('<li aria-busy="true"')
    expect(html).toContain('custom-list')
    expect(html).toContain('custom-row')
  })

  it('长记录的操作与名称同属一条记录，保留原生按钮和正文', () => {
    const html = render(<RecordListItem actions={<button>编辑</button>}><div>联系人<br />电话</div></RecordListItem>)
    expect(html).toContain('<div>联系人<br/>电话</div><button>编辑</button></li>')
  })

  it('总数未确认时保留状态栏，但不播报假零或上一范围的页码', () => {
    const pending = render(
      <ListFooter total={31} page={1} pending onPageChange={() => {}}>共0项</ListFooter>
    )
    expect(pending).toContain('aria-busy="true"')
    expect(pending).not.toContain('共0项')
    expect(pending).not.toContain('mantine-Pagination-root')
    expect(render(<ListFooter total={0} page={1} onPageChange={() => {}}>共0项</ListFooter>)).toContain('共0项')
  })

  it('首帧就预留区域并告知正在读取，不提前绘制短暂骨架', () => {
    const html = renderToStaticMarkup(<PendingRegion minHeight={120}>读取提示</PendingRegion>)
    expect(html).toContain('min-height:120px')
    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('读取提示')
  })

  it('单页不生成分页，多页按显式页大小计算，不改变统计文案', () => {
    const single = render(
      <ListFooter total={30} page={1} onPageChange={() => {}}>
        共30项
      </ListFooter>
    )
    expect(single).toContain('共30项')
    expect(single).not.toContain('mantine-Pagination-root')
    const multiple = render(
      <ListFooter total={31} page={1} onPageChange={() => {}}>
        共31项
      </ListFooter>
    )
    expect(multiple).toContain('mantine-Pagination-root')
    const custom = render(
      <ListFooter total={10} page={1} pageSize={10} onPageChange={() => {}}>
        联系人
      </ListFooter>
    )
    expect(custom).not.toContain('mantine-Pagination-root')
  })

  it('分页图标、清除按钮有名称，页码仍以数字和当前页状态呈现', () => {
    const pages = render(<PageNumbers withEdges total={3} value={2} />)
    for (const name of ['首页', '上一页', '下一页', '末页']) expect(pages).toContain(`aria-label="${name}"`)
    expect(pages).toContain('aria-current="page"')
    const select = render(<AppSelect clearable data={['选项']} value="选项" />)
    expect(select).toContain('aria-label="清除选择"')
  })

  it('表单按钮区只提供布局，取消不提交，提交保留业务文案与禁用状态', () => {
    const html = render(
      <FormActions onCancel={() => {}} cancelLabel="返回修改" submitLabel="保存并开始跟进" submitDisabled />
    )
    expect(html).toContain('type="button"')
    expect(html).toContain('type="submit"')
    expect(html).toContain('返回修改')
    expect(html).toContain('保存并开始跟进')
    expect(html).toContain('disabled')
  })

  it('非表单操作仍用普通按钮，不悄悄转成表单提交', () => {
    const html = render(<FormActions onCancel={() => {}} cancelLabel="取消" submitLabel="更新" onSubmitClick={() => {}} />)
    expect(html).not.toContain('type="submit"')
    expect(html.match(/type="button"/g)).toHaveLength(2)
  })

  it('行操作有可访问名称、保留禁用且不会提交外层表单', () => {
    const html = render(<RowAction action="delete" label="删除示例" disabled onClick={() => {}} />)
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-label="删除示例"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('disabled')
  })

  it('下拉合并调用方类名，工具栏与表单保持独立外观', () => {
    const common = { data: ['选项'], value: '选项', label: '选择', classNames: { input: 'custom-input' } }
    const form = render(<AppSelect {...common} />)
    const toolbar = render(<AppSelect {...common} appearance="toolbar" />)
    expect(form).toContain('custom-input')
    expect(toolbar).toContain('custom-input')
    expect(form).not.toContain(selectionClasses.input)
    expect(toolbar).toContain(selectionClasses.input)
    const functional = render(<AppSelect {...common} classNames={() => ({ input: 'function-input' })} />)
    expect(functional).toContain('function-input')
  })
})
