import { expect, test } from '@playwright/test'
import type { Customer } from '../../src/features/customers/public/contracts'
import { customerOverview, mockMember } from './helpers'

test.beforeEach(mockMember)

for (const scheme of ['light', 'dark'] as const) {
  test(`basic-fields-${scheme}`, { tag: `@客户只提交基础信息，选填档案、默认状态与异常提示：${scheme}` }, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    const empty = { creditCode: null, industry: null, address: null, notes: null }
    const items: Customer[] = [
      { id: 'normal', fullName: '正常客户有限公司', shortName: null, registrationStatus: 'normal', ...empty },
    ]
    let submissions = 0
    await page.route('**/api/customers**', async (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { items, total: items.length, page: 1, requestToken: 'test-csrf' } })
      }
      submissions++
      expect(route.request().headers()['x-csrf-token']).toBe('test-csrf')
      const input = route.request().postDataJSON()
      expect(Object.keys(input).sort()).toEqual(['address', 'creditCode', 'fullName', 'industry', 'notes', 'registrationStatus'])
      expect(input).toMatchObject(submissions === 1
        ? { creditCode: '001A', industry: '制造业', address: '东区', notes: '第一行\n第二行' }
        : empty)
      if (items.some((item) => item.fullName === input.fullName))
        return route.fulfill({ status: 409, json: { message: 'duplicate' } })
      items.unshift({ id: 'new', shortName: null, ...input })
      return route.fulfill({ status: 201, json: items[0] })
    })
    await page.goto('/customers')
    const list = page.getByRole('list', { name: '客户', exact: true })
    await expect(list.getByText('正常客户有限公司')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('往来单位')
    await expect(page.getByRole('heading', { name: '客户', exact: true })).toHaveCount(0)
    const normal = list.locator('.mantine-Badge-root')
    await expect(normal).toHaveText('正常')
    await expect(normal).toHaveAttribute('data-variant', 'light')
    await expect(normal).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await page.getByRole('button', { name: '新增客户' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('客户简称')).toHaveCount(0)
    await expect(dialog.getByLabel('状态')).toHaveValue('正常')
    await dialog.getByLabel('客户名称').fill('   ')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByText('请输入不超过 200 个字符的客户名称。')).toBeVisible()
    expect(submissions).toBe(0)
    await dialog.getByLabel('客户名称').fill('  异常客户有限公司  ')
    await dialog.getByLabel('统一社会信用代码').fill(' 001A ')
    await dialog.getByLabel('所属行业').fill('制造业')
    await dialog.getByLabel('地址').fill('东区')
    await dialog.getByLabel('备注').fill(' 第一行\n第二行 ')
    await dialog.getByLabel('状态').click()
    await expect(page.getByRole('option').locator('.mantine-Badge-root')).toHaveCount(7)
    await expect(page.getByRole('option', { name: '未核实', exact: true })).toBeVisible()
    await page.getByRole('option', { name: '吊销', exact: true }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const row = list.getByRole('listitem').filter({ hasText: '异常客户有限公司' })
    await expect(row.getByRole('link', { name: '异常客户有限公司' })).toHaveAttribute('href', '/customers?customer=new')
    await expect(row.getByRole('button')).toHaveCount(0)
    await expect(row.getByText('异常客户有限公司', { exact: true })).toBeVisible()
    await expect(row).not.toContainText('001A')
    await expect(row.locator('.mantine-Badge-root')).toHaveText('吊销')
    expect(items[0].fullName).toBe('异常客户有限公司')
    expect(items[0].shortName).toBeNull()
    await page.reload()
    await expect(page.getByText('异常客户有限公司', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '新增客户' }).click()
    await dialog.getByLabel('客户名称').fill('异常客户有限公司')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('该客户名称已存在')
    await expect(dialog.getByLabel('客户名称')).toHaveValue('异常客户有限公司')
    await expect(dialog.getByLabel('状态')).toHaveValue('正常')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('dialog', { name: '放弃未保存的修改？' }).getByRole('button', { name: '放弃修改' }).click()
    await expect(dialog).toHaveCount(0)
    expect(submissions).toBe(2)
  })
}

test('discard-draft', { tag: '@新增客户只拦截实际修改，Escape 和取消都可以继续编辑或放弃' }, async ({ page }) => {
  let writes = 0
  await page.route('**/api/customers**', (route) => {
    if (route.request().method() !== 'GET') writes++
    return route.fulfill({ json: { items: [], total: 0, page: 1, requestToken: 'csrf' } })
  })
  await page.goto('/customers')
  const add = page.getByRole('button', { name: '新增客户', exact: true })
  const editor = page.getByRole('dialog', { name: '新增客户', exact: true })
  const name = editor.getByLabel('客户名称')
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await add.click()
  await expect(name).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await add.click()
  await name.fill('保留的全称')
  await page.keyboard.press('Escape')
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(name).toHaveValue('保留的全称')
  await expect(name).toBeFocused()
  await editor.getByRole('button', { name: '取消' }).click()
  await expect(confirm).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(confirm).toHaveCount(0)
  await expect(name).toHaveValue('保留的全称')
  await name.clear()
  await editor.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await add.click()
  await name.fill('确认放弃的全称')
  await page.keyboard.press('Escape')
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await add.click()
  await expect(name).toHaveValue('')
  expect(writes).toBe(0)
})

test('empty-retry', { tag: '@客户加载失败可以重试，不误显示空数据；确认零条后复核不撤下空态' }, async ({ page }) => {
  await page.clock.install()
  let failed = true
  await page.route('**/api/customers**', (route) =>
    failed
      ? route.fulfill({ status: 500, json: {} })
      : route.fulfill({ json: { items: [], total: 0, page: 1, requestToken: 'token' } })
  )
  await page.goto('/customers')
  await expect(page.getByText('客户信息加载失败，请重试。')).toBeVisible()
  await expect(page.getByText('暂无客户', { exact: true })).not.toBeVisible()
  failed = false
  await page.getByRole('button', { name: '重试', exact: true }).click()
  const empty = page.locator('[data-empty-appearance="panel"]').getByText('暂无客户', { exact: true })
  await expect(empty).toBeVisible()
  await expect(page.getByText('共 0 位客户')).toHaveCount(0)
  const held = Promise.withResolvers<void>()
  await page.route('**/api/customers**', async (route) => {
    await held.promise
    return route.fulfill({ status: 503, json: {} })
  })
  const poll = page.waitForRequest('**/api/customers**')
  await page.clock.fastForward(10_100)
  await poll
  await expect(empty).toBeVisible()
  await expect(page.getByText('正在加载客户信息…')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '新增客户' })).toBeEnabled()
  held.resolve()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  await expect(empty).toBeVisible()
  await expect(page.getByText('共 0 位客户')).toHaveCount(0)
})

test('combined-search', { tag: '@客户按名称或简称和状态组合检索，防抖期间撤下旧行，返回恢复条件' }, async ({ page }) => {
  const customer = { id: 'east', fullName: '远山科技有限公司', shortName: '远山', registrationStatus: 'normal', contactCount: 2 }
  const urls: URL[] = []
  await page.route('**/api/customers**', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/overview')) return route.fulfill({ json: customerOverview(customer.contactCount) })
    if (url.pathname.endsWith('/contacts')) return route.fulfill({ json: { items: [], total: 0, page: 1 } })
    if (url.pathname.endsWith('/east')) return route.fulfill({ json: { customer, requestToken: 'csrf' } })
    urls.push(url)
    const p = Number(url.searchParams.get('page'))
    const empty = url.searchParams.get('status') === 'revoked'
    const items = empty ? [] : [{ ...customer, fullName: p === 1 ? customer.fullName : '旧页客户' }]
    const total = empty ? 0 : url.searchParams.has('search') ? 1 : 31
    return route.fulfill({ json: { items, total, page: p, requestToken: 'csrf' } })
  })
  await page.goto('/customers')
  await page.getByRole('button', { name: '2', exact: true }).click()
  await expect(page.getByRole('link', { name: '旧页客户' })).toBeVisible()
  const filters = page.getByRole('search', { name: '客户', exact: true })
  const search = filters.getByRole('textbox', { name: '搜索客户名称或简称' })
  await search.fill('  远山  ')
  await expect(page.getByRole('link', { name: '旧页客户' })).toHaveCount(0)
  await expect(page.getByText('共 1 位客户')).toBeVisible()
  expect(urls.at(-1)?.searchParams.get('page')).toBe('1')
  expect(urls.at(-1)?.searchParams.get('search')).toBe('远山')
  const status = filters.getByRole('combobox', { name: '状态' })
  await status.click()
  await page.getByRole('option', { name: '吊销', exact: true }).click()
  await expect(page.getByText('未找到符合条件的客户')).toBeVisible()
  await expect(page.getByText('暂无客户', { exact: true })).toHaveCount(0)
  expect(urls.at(-1)?.searchParams.get('status')).toBe('revoked')
  await status.click()
  await page.getByRole('option', { name: '正常', exact: true }).click()
  const row = page.getByRole('link', { name: customer.fullName, exact: true })
  await expect(row).toHaveAttribute('href', `/customers?customer=${customer.id}`)
  await row.getByText('2 位', { exact: true }).click()
  await expect(page).toHaveURL(`/customers?customer=${customer.id}`)
  await expect(page.getByRole('heading', { name: customer.fullName })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: '返回客户列表' }).click()
  await expect(search).toHaveValue('远山')
  await expect(status).toHaveValue('正常')
  await filters.getByRole('button', { name: '清空筛选' }).click()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(status).toHaveValue('全部状态')
  await expect(page.getByText('共 31 位客户')).toBeVisible()
})
