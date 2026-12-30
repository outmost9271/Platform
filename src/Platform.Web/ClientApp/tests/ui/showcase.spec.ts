import { expect, test, type Page, type TestInfo } from '@playwright/test'

let runtimeErrors: string[]
let unexpectedRequests: string[]

test.beforeEach(async ({ page }) => {
  runtimeErrors = []
  unexpectedRequests = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.protocol.startsWith('http') &&
      (url.origin !== 'http://127.0.0.1:63010' || url.pathname.startsWith('/api/'))
    ) {
      unexpectedRequests.push(url.origin + url.pathname)
    }
  })
})

test.afterEach(() => {
  expect(runtimeErrors, '展示页脚本错误').toEqual([])
  expect(unexpectedRequests, '展示页应完全使用本地资源和虚拟数据').toEqual([])
})

async function open(page: Page, info: TestInfo, sample: string, state = 'normal', color = '') {
  const { scheme, brand } = info.project.metadata
  await page.goto(
    `/ui-showcase.html?view=fixture&case=${sample}&theme=${scheme}&brand=${brand}&state=${state}&color=${encodeURIComponent(color || '#6655CC')}`
  )
  await expect(page.getByTestId('showcase-ready')).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.load('400 16px Lexend')
    await document.fonts.ready
  })
  await page.addStyleTag({
    content: '*, *::before, *::after { animation: none !important; transition: none !important; }',
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('read-phases', { tag: '@首载不显示假零，复核空结果不移除已确认区域' }, async ({ page }, info) => {
  await open(page, info, 'feedback', 'read')
  const total = page.getByText('共 0 项', { exact: true })
  await expect(total).toHaveCount(0)
  await expect(page.getByTestId('specimen').locator('.mantine-Loader-root')).toBeVisible()
  await page.getByRole('button', { name: '确认零条' }).click()
  const empty = page.getByText('暂无示例记录', { exact: true })
  await expect(empty).toBeVisible()
  const original = (await empty.elementHandle())!
  await page.getByRole('button', { name: '复核空结果' }).click()
  await expect(total).toBeVisible()
  expect(await original.evaluate((el) => el.isConnected)).toBe(true)
  await expect(page.getByTestId('specimen').locator('.mantine-Loader-root')).toHaveCount(0)
})

function foregroundContrast(node: Element, inset = false) {
  const luminance = (value: string) => {
    const rgb = value.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((c) => {
      const n = c / 255
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
    })
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
  }
  const style = getComputedStyle(node)
  const surface = inset ? getComputedStyle(node.closest('button')!, '::before') : style
  const a = luminance(style.color)
  const b = luminance(surface.backgroundColor)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

test('button-contrast', { tag: '@主按钮普通、悬停、焦点和按下的文字对比度' }, async ({ page }, info) => {
  const colors =
    info.project.metadata.brand === 'custom' ? ['#6655CC', '#FFFFFF', '#000000', '#FFEE00', '#888888'] : ['']
  for (const color of colors) {
    await open(page, info, 'forms', 'normal', color)
    const button = page.getByRole('button', { name: '保存示例', exact: true })
    const contrast = async () => {
      const ratio = await button.evaluate(foregroundContrast, false)
      expect(ratio, `${info.project.name}:${color}`).toBeGreaterThanOrEqual(4.5)
    }
    await contrast()
    await button.hover()
    await contrast()
    await page.mouse.down()
    await contrast()
    await page.mouse.up()
    await page.mouse.move(0, 0)
    await button.focus()
    await expect(button).toBeFocused()
    await contrast()
  }
})

function controlSurface(dark: boolean) {
  return dark
    ? { background: 'rgb(59, 64, 69)', border: 'rgba(0, 0, 0, 0)' }
    : { background: 'rgb(255, 255, 255)', border: 'rgb(218, 221, 225)' }
}

test('action-surfaces', { tag: '@分类导航保留浅底，日间中性按钮与表单共用白底细边' }, async ({ page }, info) => {
  await open(page, info, 'controls')
  const reset = page.getByRole('button', { name: '重置', exact: true })
  const section = page.getByRole('link', { name: '表单与弹窗' })
  await page.getByRole('button', { name: '确认安排' }).click()
  const dialog = page.getByRole('dialog', { name: '确认安排' })
  const { background, border } = controlSurface(info.project.metadata.scheme === 'dark')
  await expect(section).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(section).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)')
  for (const control of [reset, dialog.getByRole('button', { name: '取消' })]) {
    await expect(control).toHaveCSS('background-color', background)
    await expect(control).toHaveCSS('border-top-color', border)
  }
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('已在示例中确认')
})

test('field-focus', { tag: '@页面和弹窗字段使用共享底色与焦点' }, async ({ page }, info) => {
  await open(page, info, 'forms')
  const dark = info.project.metadata.scheme === 'dark'
  const defaultFocus = dark ? 'rgb(65, 195, 174)' : 'rgb(0, 127, 110)'
  const normalFocus = await page.evaluate((shade) => {
    const comparison = document.createElement('span')
    comparison.style.color = `var(--mantine-primary-color-${shade})`
    document.body.append(comparison)
    const color = getComputedStyle(comparison).color
    comparison.remove()
    return color
  }, dark ? 6 : 8)
  if (info.project.metadata.brand === 'custom') expect(normalFocus).not.toBe(defaultFocus)
  else expect(normalFocus).toBe(defaultFocus)
  const luminance = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).reduce((sum, channel, index) => {
    const n = Number(channel) / 255
    return sum + [0.2126, 0.7152, 0.0722][index] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  }, 0)
  const verifyEdge = async (input: typeof pageField, background: string) => {
    const shadow = await input.evaluate((el) => getComputedStyle(el).boxShadow)
    expect(shadow).toMatch(/^rgb\(.*\) 0px 0px 0px 1px$/)
    const a = luminance(shadow)
    const b = luminance(background)
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(3)
  }
  const pageField = page.getByRole('form', { name: '示例表单' }).getByLabel('示例名称')
  const { background: field, border } = controlSurface(dark)
  const surface = dark ? 'rgb(43, 46, 50)' : 'rgb(255, 255, 255)'
  await expect(page.getByTestId('specimen')).toHaveCSS('background-color', surface)
  await expect(pageField).toHaveCSS('background-color', field)
  await expect(pageField).toHaveCSS('border-top-color', border)
  await pageField.click()
  await expect(pageField).toHaveCSS('outline', `${normalFocus} solid 2px`)
  await expect(pageField).toHaveCSS('outline-offset', '-1px')
  await verifyEdge(pageField, surface)

  await page.getByRole('button', { name: '打开表单弹窗' }).click()
  const dialog = page.getByRole('dialog', { name: '示例表单弹窗', exact: true })
  const input = dialog.getByLabel('示例名称')
  await expect(dialog).toHaveCSS('background-color', surface)
  await expect(dialog.locator('[data-form-actions]')).toHaveCSS('background-color', surface)
  await dialog.getByLabel('说明').focus()
  await expect(input).toHaveCSS('background-color', field)
  await expect(input).toHaveCSS('border-top-color', border)
  await input.focus()
  await expect(input).toHaveCSS('outline', `${normalFocus} solid 2px`)
  await verifyEdge(input, surface)
})

test('field-geometry', { tag: '@同组字段尺寸对齐，日期只调整触发框' }, async ({ page }, info) => {
  await open(page, info, 'selects', 'field-geometry')
  const date = page.getByRole('button', { name: '工具栏日期' })
  const toolbar = [page.getByLabel('工具栏文本'), page.getByLabel('工具栏搜索'), page.getByRole('combobox', { name: '工具栏选项' }), date]
  const form = [page.getByLabel('表单文本'), page.getByLabel('表单搜索')]
  for (const [fields, height] of [[toolbar, '40px'], [form, '36px']] as const) {
    for (const field of fields) {
      await expect(field).toHaveCSS('height', height)
      await expect(field).toHaveCSS('border-radius', '8px')
    }
    const first = (await fields[0].boundingBox())!
    const second = (await fields[1].boundingBox())!
    expect(Math.abs(second.y - first.y)).toBeLessThan(1)
  }
  await expect(page.getByText('请输入示例名称')).toBeVisible()
  await date.focus()
  await expect(date).toHaveCSS('outline-width', '2px')
  await page.keyboard.press('Enter')
  const dropdown = page.locator('[data-dates-dropdown]')
  await expect(dropdown).toBeVisible()
  await expect(dropdown).toHaveCSS('border-radius', '0px')
  await expect(dropdown).toHaveCSS('border-top-width', '0px')
  await page.keyboard.press('Escape')
  await expect(dropdown).toBeHidden()
})

test('toolbar-tree', { tag: '@共享工具栏尺寸及通用树选择的暂选、确认和焦点' }, async ({ page }, info) => {
  await open(page, info, 'selects', 'tree')
  const refresh = page.getByRole('button', { name: '刷新示例' })
  for (const control of [page.getByLabel('搜索示例'), page.getByRole('combobox', { name: '筛选示例' }), refresh]) {
    await expect(control).toHaveCSS('height', '40px')
    await expect(control).toHaveCSS('border-radius', '8px')
  }
  await expect(refresh).toHaveCSS('width', '40px')
  await refresh.click()
  await expect(page.getByRole('status')).toHaveText('刷新完成')
  await page.getByRole('button', { name: '打开分类设置' }).click()
  const dialog = page.getByRole('dialog', { name: '分类设置' })
  const picker = dialog.getByRole('button', { name: '分类', exact: true })
  await expect(picker).toHaveText('传感器')
  await picker.click()
  const search = page.getByRole('textbox', { name: '搜索分类' })
  await expect(search).toHaveCSS('height', '30px')
  await search.fill('门户')
  await page.getByRole('treeitem', { name: '门户' }).click()
  await expect(picker).toHaveText('传感器')
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  await expect(picker).toBeFocused()
  await picker.click()
  await search.fill('门户')
  await page.getByRole('treeitem', { name: '门户' }).click()
  await page.getByRole('button', { name: '确认', exact: true }).click()
  await expect(picker).toHaveText('门户')
})

test('business-tables', { tag: '@普通展示、整行点击弹窗与指标表共用三种记录契约' }, async ({ page }, info) => {
  await open(page, info, 'lists')
  await expect(page.getByRole('table', { name: '示例联系人' }).getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('table', { name: '示例完成率' }).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
  const row = page.getByRole('list', { name: '虚拟业务列表' }).getByRole('listitem').first()
  const trigger = row.getByRole('button')
  await expect(trigger).toHaveCount(1)
  if (info.project.metadata.scheme === 'dark') {
    await expect(trigger).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(row).toHaveCSS('box-shadow', 'none')
  } else {
    await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(row).toHaveCSS('box-shadow', /inset/)
  }
  await trigger.press('Space')
  const record = page.getByRole('dialog', { name: '示例客户 Alpha' })
  await expect(record.getByText('正常', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('row-actions', { tag: '@行操作尺寸、确认取消及表单原生提交' }, async ({ page }, info) => {
  await open(page, info, 'lists', 'actions')
  const edit = page.getByRole('button', { name: '编辑示例' })
  const remove = page.getByRole('button', { name: '删除示例' })
  const reset = page.getByRole('button', { name: '重置示例' })
  for (const button of [edit, remove]) await expect(button).toHaveCSS('width', '28px')
  await expect(reset).toHaveCSS('width', '22px')
  await expect(reset).toBeDisabled()
  await remove.click()
  const confirmation = page.getByRole('dialog', { name: '删除示例' })
  await confirmation.getByRole('button', { name: '取消' }).click()
  await expect(confirmation).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('尚未执行（确认删除 0 次）')
  await remove.click()
  await confirmation.getByRole('button', { name: '确认' }).click()
  await expect(confirmation).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('已确认删除（确认删除 1 次）')

  await edit.click()
  const form = page.getByRole('dialog', { name: '编辑示例' })
  const addAlias = form.getByRole('button', { name: '添加别名' })
  const removeAlias = form.getByRole('button', { name: '移除别名' })
  await expect(removeAlias).toBeDisabled()
  await addAlias.click()
  await expect(form.getByLabel('别名 2')).toBeFocused()
  await form.getByLabel('别名 2').fill('保留项')
  await addAlias.click()
  await expect(addAlias).toBeDisabled()
  await removeAlias.first().click()
  await expect(form.getByLabel('别名 1')).toHaveValue('保留项')
  await form.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('status')).toHaveText('已确认删除（确认删除 1 次）')
  await edit.click()
  await form.getByRole('textbox', { name: '名称' }).press('Enter')
  await expect(form).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('已保存（确认删除 1 次）')
})

test('workspace', { tag: '@共享侧栏立即导航，行操作不选中节点；反馈保留记录，分页独立' }, async ({ page }, info) => {
  await open(page, info, 'lists', 'workspace')
  const sidebar = page.getByRole('complementary', { name: '目录侧栏' })
  await sidebar.getByText('硬件', { exact: true }).click()
  await expect(page.getByText('当前范围：hardware')).toBeVisible()
  await sidebar.getByText('硬件', { exact: true }).click()
  await expect(sidebar.getByText('传感器', { exact: true })).toBeVisible()
  await sidebar.getByText('软件', { exact: true }).hover()
  await sidebar.getByRole('button', { name: '编辑 software' }).focus()
  await sidebar.getByRole('button', { name: '编辑 software' }).press('Enter')
  await expect(page.getByText('已编辑 software')).toBeVisible()
  await expect(page.getByText('当前范围：hardware')).toBeVisible()
  await sidebar.getByRole('textbox', { name: '搜索目录' }).fill('门户')
  await expect(sidebar.getByText('软件', { exact: true })).toBeVisible()
  await expect(sidebar.getByText('硬件', { exact: true })).toBeHidden()
  await sidebar.locator('[role=treeitem][data-value="portal"]').press('Enter')
  await expect(page.getByText('当前范围：portal')).toBeVisible()

  const toolbar = page.locator('[data-workspace-toolbar]')
  const action = toolbar.getByRole('button', { name: '模拟刷新失败' })
  const bounds = (await toolbar.boundingBox())!
  const button = (await action.boundingBox())!
  expect(button.height).toBe(40)
  expect(button.x + button.width).toBeCloseTo(bounds.x + bounds.width, 0)
  expect((await toolbar.getByText('当前范围：portal').boundingBox())!.x).toBeCloseTo(bounds.x, 0)
  await action.click()
  await expect(page.getByRole('alert')).toContainText('刷新失败')
  await expect(page.getByText('第 1 页的记录')).toBeVisible()
  await page.getByRole('button', { name: '重试示例' }).click()
  await expect(page.getByText('已重试')).toBeVisible()
  await expect(page.getByRole('alert')).toBeHidden()
  await page.locator('.mantine-Pagination-control').filter({ hasText: /^2$/ }).click()
  await expect(page.getByText('第 2 页的记录')).toBeVisible()
  await expect(page.getByText('暂无补充说明')).toBeVisible()
})

for (const sample of ['selects', 'calendars', 'lists', 'forms', 'feedback']) {
  test(`${sample}-base`, { tag: `@${sample}基础呈现` }, async ({ page }, info) => {
    await open(page, info, sample)
    await expect(page.getByTestId('specimen')).toHaveScreenshot(`${sample}.png`)
  })
}

test('ticket-title', { tag: '@工单标题的编号、状态同规格，图标与标签中心重合' }, async ({ page }, info) => {
  await open(page, info, 'tickets', 'detail')
  const copy = page.getByRole('button', { name: /^复制工单编号/ })
  const status = page.locator('.mantine-Badge-root').filter({ hasText: '已完结' })
  const geometry = (element: Element) => {
    const style = getComputedStyle(element)
    const { top, height } = element.getBoundingClientRect()
    const icon = element.querySelector('svg')!.getBoundingClientRect()
    return {
      size: [height, style.borderRadius, style.fontSize, style.padding],
      center: top + height / 2,
      iconCenter: icon.top + icon.height / 2,
    }
  }
  const number = await copy.evaluate(geometry)
  const state = await status.evaluate(geometry)
  expect(number.size).toEqual(state.size)
  expect(Math.abs(number.center - state.center)).toBeLessThan(0.5)
  for (const item of [number, state]) expect(Math.abs(item.center - item.iconCenter)).toBeLessThan(0.5)
  const title = (await page.getByRole('heading', { name: '示例客户', exact: true }).boundingBox())!
  expect(Math.abs(title.y + title.height / 2 - state.center)).toBeLessThan(0.5)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await copy.press('Enter')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await copy.textContent())
})

for (const state of ['list', 'detail', 'recovery']) {
  test(`tickets-${state}`, { tag: `@工单重设计 ${state}` }, async ({ page }, info) => {
    test.skip(!['light-desktop', 'dark-desktop', 'custom-light'].includes(info.project.name), '工单场景覆盖桌面日间、夜间和自定义品牌')
    await open(page, info, 'tickets', state)
    if (state === 'list') {
      const row = page.getByRole('listitem').filter({ hasText: 'ST-000042' })
      const center = async (name: string | RegExp) => {
        const box = (await row.getByText(name, { exact: true }).boundingBox())!
        return box.y + box.height / 2
      }
      expect(Math.abs(await center('P1') - await center(/数据丢失或损坏/))).toBeLessThan(0.5)
      expect(Math.abs(await center('处理中') - await center('2026-12-01'))).toBeLessThan(0.5)
      const link = row.getByRole('link')
      await expect(link).toHaveCount(1)
      await expect(link.locator(':scope > svg')).toHaveCount(0)
      const bounds = (await link.boundingBox())!
      expect(Math.abs(bounds.y + bounds.height / 2 - await center('处理中'))).toBeLessThan(0.5)
    }
    if (state === 'detail') {
      const summary = page.locator('dl[aria-label="工单基础信息"]')
      const label = summary.getByText('问题等级', { exact: true })
      const value = summary.getByText(/产品功能效果不达预期/)
      await expect(label).toHaveCSS('font-size', '16px')
      await expect(label).toHaveCSS('font-weight', '600')
      await expect(value).toHaveCSS('font-size', '16px')
      await expect(value).toHaveCSS('font-weight', '400')
    }
    if (state === 'recovery') {
      await page.getByLabel('跟进日期', { exact: true }).click()
      await expect(page.getByRole('button', { name: '2026-12-08', exact: true })).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('alert', { name: '记录已被更新，本次修改未保存' })).toBeVisible()
    }
    await expect(page.getByTestId('specimen')).toHaveScreenshot(`tickets-${state}.png`)
  })
}

for (const state of ['error', 'saving']) {
  test(`form-${state}`, { tag: `@表单${state}状态` }, async ({ page }, info) => {
    await open(page, info, 'forms', state)
    const form = page.getByRole('form', { name: '示例表单' })
    if (state === 'error') await expect(form.getByRole('alert')).toContainText('保留已填写内容')
    else {
      await expect(form).toHaveAttribute('aria-busy', 'true')
      await expect(form.locator('[inert]')).toHaveCount(1)
    }
    await expect(page.getByTestId('specimen')).toHaveScreenshot(`form-${state}.png`)
  })
}

test('long-options', { tag: '@长选项与键盘选择' }, async ({ page }, info) => {
  await open(page, info, 'selects')
  await page.getByRole('combobox', { name: '长选项', exact: true }).click()
  const long = page.getByRole('option', { name: /名称较长的示例产品线/ })
  await expect(long).toBeVisible()
  const widths = await long.evaluate((node) => [...node.children].map((child) => child.getBoundingClientRect().width))
  expect(widths[0]).toBeGreaterThan(80)
  expect(widths[1]).toBeCloseTo(16)
  const selectedColor = await long.evaluate((el) => getComputedStyle(el).backgroundColor)
  const defaultColor = info.project.metadata.scheme === 'dark' ? 'rgb(47, 76, 75)' : 'rgb(217, 243, 237)'
  if (info.project.metadata.brand === 'custom') expect(selectedColor).not.toBe(defaultColor)
  else expect(selectedColor).toBe(defaultColor)
  await expect(page).toHaveScreenshot('select-open.png')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('combobox', { name: '长选项', exact: true })).toHaveValue('示例产品线 Beta')
})

test('date-field', { tag: '@共享日期字段可独立选择，并按调用方指定位置挂载浮层' }, async ({ page }, info) => {
  await open(page, info, 'calendars', 'field')
  await page.getByLabel('示例日期', { exact: true }).click()
  const selectable = page.getByRole('button', { name: '2026-12-07', exact: true })
  await expect(selectable.locator('[data-status="submitted"]')).toBeVisible()
  await expect(page.getByRole('button', { name: '2026-12-12', exact: true })).toBeDisabled()
  await selectable.click()
  await expect(page.getByRole('status')).toHaveText('2026-12-07')

  await page.getByRole('button', { name: '打开日期弹窗' }).click()
  const modal = page.getByRole('dialog', { name: '日期演示', exact: true })
  const field = modal.getByLabel('弹窗日期', { exact: true })
  await field.click()
  const inModalDay = modal.getByRole('button', { name: '2026-12-09', exact: true })
  await expect(inModalDay).toBeVisible()
  await inModalDay.click()
  await expect(field).toContainText('9')
  await expect(modal).toBeVisible()
})

test('month-calendar', { tag: '@共享月份日历一次显示全年，跨年选择、键盘操作与上下界' }, async ({ page }, info) => {
  await open(page, info, 'calendars', 'field')
  const field = page.getByLabel('示例月份', { exact: true })
  const popup = page.locator('[data-dates-dropdown]')
  const month = (number: number) => popup.getByRole('button', { name: `${number} 月`, exact: true })
  await expect(field).toHaveText('2026 年 12 月')
  await field.click()
  await expect(popup.locator('[data-picker-control]')).toHaveCount(12)
  await expect(month(1)).toBeDisabled()
  await expect(month(12)).toHaveAttribute('data-selected', 'true')
  expect(await month(12).evaluate(foregroundContrast, false)).toBeGreaterThanOrEqual(4.5)
  await popup.getByRole('button', { name: '下一年' }).click()
  await expect(month(12)).toBeDisabled()
  await expect(field).toHaveText('2026 年 12 月')
  await month(2).press('ArrowRight')
  await expect(month(3)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(popup).toBeHidden()
  await expect(field).toHaveText('2027 年 3 月')
  await expect(field).toBeFocused()
})

test('ticket-date-popover', { tag: '@工单开始日期和跟进日期的浮层及禁用语义' }, async ({ page }, info) => {
  await open(page, info, 'calendars')
  const today = page.getByRole('button', { name: '日期示例 2026-12-10' }).locator('[data-calendar-number]')
  expect(await today.evaluate(foregroundContrast, false)).toBeGreaterThanOrEqual(4.5)
  await page.getByLabel('开始日期', { exact: true }).click()
  await expect(page.getByRole('button', { name: '2026-12-11', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: '2026-12-12', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: '开始日期', exact: true })).toBeHidden()
  await page.getByLabel('跟进日期', { exact: true }).click()
  await expect(page.getByRole('button', { name: '2026-12-12', exact: true })).toBeDisabled()
  const occupied = page.getByRole('button', { name: '2026-12-08', exact: true })
  await expect(occupied).toBeDisabled()
  await expect(occupied.locator('[data-status="submitted"]')).toBeVisible()
  await expect(page.getByRole('button', { name: '2026-12-07', exact: true })).toBeEnabled()
  const selected = page.getByRole('button', { name: '2026-12-09', exact: true })
  const adjacent = page.getByRole('button', { name: '2026-12-10', exact: true })
  await selected.click()
  await page.getByLabel('跟进日期', { exact: true }).click()
  await adjacent.hover()
  await expect(selected).toHaveAttribute('data-selected', 'true')
  expect(await selected.locator('[data-calendar-number]').evaluate(foregroundContrast, true)).toBeGreaterThanOrEqual(4.5)
  for (const day of [selected, adjacent]) {
    await expect(day).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const { inset, background } = await day.evaluate((node) => {
      const style = getComputedStyle(node, '::before')
      return { inset: parseFloat(style.insetInlineStart), background: style.backgroundColor }
    })
    expect(inset).toBeGreaterThanOrEqual(4.5)
    expect(background).not.toBe('rgba(0, 0, 0, 0)')
  }
  await expect(page).toHaveScreenshot('calendar-open.png')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dates-dropdown]')).toBeHidden()
})

test('dialog-calendar', { tag: '@弹窗与日期叠层' }, async ({ page }, info) => {
  await open(page, info, 'forms')
  const before = await page.getByTestId('specimen').boundingBox()
  await page.getByRole('button', { name: '打开表单弹窗' }).click()
  const dialog = page.getByRole('dialog', { name: '示例表单弹窗', exact: true })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('弹窗表单日期').click()
  await expect(page.getByRole('button', { name: '2026-12-08', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(page).toHaveScreenshot('form-dialog.png')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).toBeHidden()
  const after = await page.getByTestId('specimen').boundingBox()
  expect(after?.x).toBeCloseTo(before!.x)
  expect(after?.width).toBeCloseTo(before!.width)
})
