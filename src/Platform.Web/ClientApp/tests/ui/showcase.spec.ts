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

async function open(page: Page, info: TestInfo, sample: string, state = 'normal') {
  const { scheme, brand } = info.project.metadata
  await page.goto(`/ui-showcase.html?case=${sample}&theme=${scheme}&brand=${brand}&state=${state}`)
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

for (const sample of ['selects', 'calendars', 'lists', 'forms', 'feedback']) {
  test(`${sample}基础呈现`, async ({ page }, info) => {
    await open(page, info, sample)
    await expect(page.getByTestId('specimen')).toHaveScreenshot(`${sample}.png`)
  })
}

for (const state of ['error', 'saving']) {
  test(`表单${state}状态`, async ({ page }, info) => {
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

test('长选项与键盘选择', async ({ page }, info) => {
  await open(page, info, 'selects')
  await page.getByRole('combobox', { name: '长选项', exact: true }).click()
  const long = page.getByRole('option', { name: /名称较长的示例产品线/ })
  await expect(long).toBeVisible()
  const widths = await long.evaluate((node) => [...node.children].map((child) => child.getBoundingClientRect().width))
  expect(widths[0]).toBeGreaterThan(80)
  expect(widths[1]).toBeCloseTo(16)
  await expect(page).toHaveScreenshot('select-open.png')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('combobox', { name: '长选项', exact: true })).toHaveValue('示例产品线 Beta')
})

test('跟进日期浮层及禁用语义', async ({ page }, info) => {
  await open(page, info, 'calendars')
  await page.getByLabel('跟进日期', { exact: true }).click()
  await expect(page.getByRole('button', { name: '2026-12-08', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '2026-12-07', exact: true })).toBeEnabled()
  await expect(page).toHaveScreenshot('calendar-open.png')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-dates-dropdown]')).toBeHidden()
})

test('弹窗与日期叠层', async ({ page }, info) => {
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
