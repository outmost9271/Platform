import { MantineProvider, Table } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { describe, expect, expectTypeOf, it } from 'vitest'
import selectionClasses from '@Shared/styles/SelectionControls.module.css'
import tableStyles from '@Shared/styles/Table.module.css'
import { AppMultiSelect, AppSelect } from './AppSelect'
import { CalendarDay } from './CalendarDay'
import { MonthField, QuarterField, YearField } from './DateField'
import { DetailBackLink } from './DetailBackLink'
import { FormActions } from './FormActions'
import common from '../../locales/zh-CN/common.json'
import { ListFooter, PageNumbers } from './ListFooter'
import { DistributionRing, MetricLabel } from './MetricDisplay'
import { PendingRegion } from './PendingRegion'
import { RecordButton, RecordList, RecordListItem } from './RecordList'
import { BusinessTable, RecordDialog, TableTrigger, TreeTableNode } from './BusinessTable'
import { RowAction } from './RowAction'

const i18n = createInstance()
await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': { translation: { common } } } })
const render = (children: React.ReactNode) => renderToStaticMarkup(
  <I18nextProvider i18n={i18n}><MantineProvider>{children}</MantineProvider></I18nextProvider>
)

describe('共享UI呈现契约', () => {
  it('日期角标由调用方决定，不自行推算提交状态', () => {
    const plain = renderToStaticMarkup(<CalendarDay day="2026-12-07" />)
    expect(plain).toContain('>7</span>')
    expect(plain).not.toContain('data-status')
    for (const status of ['submitted', 'draft'] as const) {
      expect(renderToStaticMarkup(<CalendarDay day="2026-12-07" status={status} />)).toContain(`data-status="${status}"`)
    }
  })

  it('年、季、月使用日历触发框，按语言显示周期而不渲染下拉选择', () => {
    for (const locale of ['zh', 'en']) {
      const html = render(<DatesProvider settings={{ locale }}>
        <YearField defaultValue="2027-01-01" />
        <QuarterField defaultValue="2027-04-01" />
        <MonthField defaultValue="2027-04-01" />
      </DatesProvider>)
      expect(html.match(/<button /g)).toHaveLength(3)
      expect(html).not.toMatch(/<select|role="combobox"/)
      for (const label of locale === 'zh' ? ['2027 年', '2027 Q2', '2027 年 4 月'] : ['2027', '2027 Q2', 'April 2027']) {
        expect(html).toContain(`>${label}<`)
      }
    }
  })

  it('详情返回使用带去向名称的图标链接，保留调用方指定的来源与页码', () => {
    const html = render(<MemoryRouter>
      <DetailBackLink label="返回报价审批" to="/projects/approvals?handled=true&page=3" />
    </MemoryRouter>)
    expect(html).toContain('href="/projects/approvals?handled=true&amp;page=3"')
    expect(html).toContain('aria-label="返回报价审批"')
    expect(html).toContain(selectionClasses.toolbarIcon)
    expect(html).toContain('<svg')
    expect(html).not.toContain('>返回报价审批<')
  })

  it('指标标题不创建额外操作，零项分布保留文案且不绘制虚假区段', () => {
    const title = render(<button type="button"><MetricLabel icon="M2 2" interactive>查看项目</MetricLabel></button>)
    expect(title.match(/<button /g)).toHaveLength(1)
    expect(title).toContain('查看项目')
    const empty = render(<DistributionRing label="项目总数" value="0" sections={[{ color: 'var(--app-measure)', value: 0 }]} />)
    expect(empty).toContain('项目总数')
    expect(empty).toContain('>0<')
    expect(empty).not.toContain('var(--app-measure)')
    const ring = render(<DistributionRing label="完结率" value="75%" sections={[
      { color: 'var(--app-measure)', value: 75 }, { color: 'var(--app-measure-secondary)', value: 25 },
    ]} />)
    expect(ring).toContain('var(--app-measure)')
    expect(ring).toContain('var(--app-measure-secondary)')
    expect(ring).toContain('75%')
  })

  it('列表保留原生列表语义、可访问名称和调用方属性', () => {
    expectTypeOf<React.ComponentProps<typeof RecordList>['variant']>().toEqualTypeOf<'plain' | 'clickable' | undefined>()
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

  it('业务列表整行仅有一个原生弹窗入口，不提交外层表单', () => {
    const html = renderToStaticMarkup(<RecordList variant="clickable"><li>
      <RecordButton aria-label="联系人"><span data-record-title>联系人</span><span>电话</span></RecordButton>
    </li></RecordList>)
    expect(html).toContain('data-business-table="clickable"')
    expect(html.match(/<button /g)).toHaveLength(1)
    expect(html).toContain('type="button" aria-haspopup="dialog" aria-label="联系人"')
    expect(html).toContain('<span>电话</span></button>')
    expect(html).not.toContain('aria-expanded')
  })

  it('记录被同层表单替换时不渲染原窗口，返回入口可明确指定焦点', () => {
    const hidden = renderToStaticMarkup(<RecordDialog title="联系人" replaced onClose={() => {}}>
      联系资料
    </RecordDialog>)
    expect(hidden).toBe('')
    const action = render(<RowAction action="edit" label="编辑联系人" returnTarget onClick={() => {}} />)
    expect(action).toContain('data-autofocus="true"')
  })

  it('普通表、可点击表和指标表保留原生行列，只有可钻取记录提供入口', () => {
    for (const variant of ['plain', 'clickable', 'metrics'] as const) {
      const html = render(<BusinessTable variant={variant} aria-label="项目">
        <Table.Thead><Table.Tr><Table.Th scope="col">名称</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody><Table.Tr><Table.Td>{variant === 'plain' ? '项目' : <TableTrigger>项目</TableTrigger>}</Table.Td></Table.Tr></Table.Tbody>
      </BusinessTable>)
      expect(html).toContain(`data-business-table="${variant}"`)
      expect(html).toContain('scope="col"')
      expect(html).toContain('<td ')
      expect(html.includes('aria-haspopup="dialog"')).toBe(variant !== 'plain')
      if (variant !== 'plain') expect(html).toContain('>项目</button>')
    }
  })

  it('树形表的折叠、新增下级和原生详情链接互不嵌套，开合状态由调用方提供', () => {
    for (const expanded of [false, true]) {
      const label = expanded ? '收起分类' : '展开分类'
      const html = render(<BusinessTable variant="tree"><Table.Tbody>
        <Table.Tr id="category"><Table.Td>
          <TreeTableNode depth={0} expanded={expanded} toggleLabel={label} onToggle={() => {}}
            action={<button type="button">新增下级</button>}>
            <a className={tableStyles.trigger} href="#category">分类</a>
          </TreeTableNode>
        </Table.Td><Table.Td>说明</Table.Td></Table.Tr>
      </Table.Tbody></BusinessTable>)
      expect(html).toContain('data-business-table="tree"')
      expect(html).toMatch(/<tr [^>]*id="category"/)
      expect(html.match(/<button /g)).toHaveLength(2)
      expect(html.match(/type="button"/g)).toHaveLength(2)
      expect(html).toContain(`aria-expanded="${expanded}"`)
      expect(html).toContain(`aria-label="${label}"`)
      expect(html).toMatch(/<\/button>.*<a [^>]*href="#category">分类<\/a>.*<button [^>]*>新增下级<\/button>/)
      expect(html).not.toContain('aria-haspopup')
    }
  })

  it('树形表叶子按层级缩进，保留空位但不产生折叠按钮或虚假详情入口', () => {
    const html = renderToStaticMarkup(<TreeTableNode depth={2} toggleLabel="展开分类" onToggle={() => {}}>
      只读分类
    </TreeTableNode>)
    expect(html).toContain('padding-inline-start:36px')
    expect(html).toContain(tableStyles.treeToggle)
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('只读分类')
    expect(html).not.toMatch(/<button|<a |aria-expanded|展开分类/)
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

  it('多选下拉按名称回显，逐项移除与全部清空有各自的名称，空值不展示清除按钮', () => {
    const data = [{ value: 'one', label: '第一项' }, { value: 'two', label: '第二项' }]
    const selected = render(<AppMultiSelect searchable clearable data={data} value={['two', 'one']} />)
    expect(selected).toContain('aria-label="移除「第一项」"')
    expect(selected).toContain('aria-label="移除「第二项」"')
    expect(selected).toContain('aria-label="清除选择"')
    const empty = render(<AppMultiSelect searchable clearable data={data} value={[]} />)
    expect(empty).not.toContain('清除选择')
    expect(empty).not.toContain('移除「')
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

  it('额外操作放在取消与提交之间，连续保存不会把按钮变成第二个默认提交', () => {
    const html = render(<FormActions onCancel={() => {}} cancelLabel="取消" submitLabel="保存"
      secondaryAction={<button type="button">保存并继续</button>} />)
    expect(html).toMatch(/取消.*type="button">保存并继续.*type="submit".*保存/)
    expect(html.match(/type="submit"/g)).toHaveLength(1)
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
    expect(toolbar).not.toContain(selectionClasses.filtered)
    expect(render(<AppSelect {...common} filterActive />)).not.toContain(selectionClasses.filtered)
    const filtered = render(<AppSelect {...common} appearance="toolbar" filterActive />)
    expect(filtered).toContain(selectionClasses.filtered)
    expect(filtered).toContain('custom-input')
    const functional = render(<AppSelect {...common} classNames={() => ({ input: 'function-input' })} />)
    expect(functional).toContain('function-input')
  })
})
