import { expect, test, type Page } from '@playwright/test'
import type { Customer } from '../../src/features/customers/public/contracts'
import { customerOverview, mockMember } from './helpers'

test.beforeEach(mockMember)

const emptyCompany = { creditCode: null, industry: null, address: null, notes: null }

async function requestDeletion(page: Page) {
  await page.getByRole('button', { name: '更多客户操作' }).click()
  await page.getByRole('menuitem', { name: '删除客户' }).click()
}

function readCustomer(url: string, items: Customer[], requestToken = 'csrf') {
  const path = new URL(url).pathname
  if (path.endsWith('/overview')) return customerOverview()
  if (path.endsWith('/contacts')) return { items: [], page: 1, total: 0 }
  if (path === '/api/customers') return { items, total: items.length, page: 1, requestToken }
  const customer = items.find(({ id }) => id === decodeURIComponent(path.split('/').pop()!))
  expect(customer).toBeDefined()
  return { customer, requestToken }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`edit-delete-${scheme}`, { tag: `@编辑基础资料不覆盖简称，删除前确认：${scheme}` }, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    let items: Customer[] = [
      { id: 'one', fullName: '客户全称有限公司', shortName: '客户简称', registrationStatus: 'revoked',
        creditCode: '001A', industry: '制造业', address: '东区', notes: '保留备注' },
    ]
    let deleted = 0
    let rejectEdit = true
    let rejectDelete = true
    const pendingDelete = Promise.withResolvers<void>()
    await page.route('**/api/customers**', async (route) => {
      const request = route.request()
      if (request.method() === 'GET')
        return route.fulfill({ json: readCustomer(request.url(), items) })
      expect(request.headers()['x-csrf-token']).toBe('csrf')
      if (request.method() === 'PUT') {
        expect(new URL(request.url()).pathname).toBe('/api/customers/one/base')
        expect(request.postDataJSON()).toEqual({ fullName: '更新后的客户有限公司', registrationStatus: 'normal',
          creditCode: '001A', industry: '制造业', address: null, notes: '保留备注' })
        if (rejectEdit) return route.fulfill({ status: 409, json: {} })
        items = [{ ...items[0], ...request.postDataJSON() }]
        return route.fulfill({ json: items[0] })
      }
      if (request.method() === 'DELETE') {
        deleted++
        if (rejectDelete) {
          await pendingDelete.promise
          return route.fulfill({ status: 500, json: {} })
        }
        items = []
        return route.fulfill({ status: 204 })
      }
      return route.abort()
    })
    await page.goto('/customers')
    const row = page.getByRole('listitem').filter({ hasText: '客户全称有限公司' })
    await expect(row.getByRole('button')).toHaveCount(0)
    await expect(row.getByRole('link')).toHaveCount(1)
    await row.getByRole('link', { name: items[0].fullName }).press('Enter')
    await expect(page).toHaveURL('/customers?customer=one')
    const record = page.getByRole('region', { name: '基础信息' })
    await expect(record.getByText('吊销', { exact: true })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const edit = record.getByRole('button', { name: '编辑基础信息' })
    await edit.click()
    const dialog = page.getByRole('dialog', { name: '编辑基础信息' })
    await expect(dialog.getByLabel('客户名称')).toHaveValue('客户全称有限公司')
    await expect(dialog.getByLabel('客户简称')).toHaveCount(0)
    await expect(dialog.getByLabel('状态')).toHaveValue('吊销')
    await expect(dialog.getByLabel('统一社会信用代码')).toHaveValue('001A')
    await expect(dialog.getByLabel('所属行业')).toHaveValue('制造业')
    await expect(dialog.getByLabel('地址')).toHaveValue('东区')
    await expect(dialog.getByLabel('备注')).toHaveValue('保留备注')
    await dialog.getByLabel('地址').clear()
    await dialog.getByLabel('客户名称').fill('更新后的客户有限公司')
    await dialog.getByLabel('状态').click()
    await page.getByRole('option', { name: '正常', exact: true }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('该客户名称已存在')
    await expect(dialog.getByLabel('客户名称')).toHaveValue('更新后的客户有限公司')
    rejectEdit = false
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const updated = record.getByRole('heading', { name: '更新后的客户有限公司' })
    await expect(updated).toBeVisible()
    await expect(edit).toBeFocused()
    await expect(record.locator('.mantine-Badge-root')).toHaveText('正常')
    await expect(record).toContainText('001A')
    await expect(record).toContainText('保留备注')
    await expect(record).not.toContainText('东区')
    expect(items[0].shortName).toBe('客户简称')
    await page.getByRole('link', { name: '返回客户列表' }).click()
    const saved = page.getByRole('link', { name: items[0].fullName, exact: true })
    await expect(saved.getByText('客户简称', { exact: true })).toBeVisible()
    await expect(saved.locator('.mantine-Badge-root')).toHaveText('正常')
    await saved.click()
    const confirm = page.getByRole('dialog', { name: '删除客户', exact: true })
    await requestDeletion(page)
    await expect(confirm).toContainText('客户跟进记录')
    await expect(confirm).toContainText('更新后的客户有限公司')
    await confirm.getByRole('button', { name: '取消', exact: true }).click()
    await expect(confirm).toBeHidden()
    await expect(record).toBeVisible()
    expect(deleted).toBe(0)
    await requestDeletion(page)
    await confirm.getByRole('button', { name: '确认', exact: true }).click()
    await expect(confirm).toBeHidden()
    await expect.poll(() => deleted).toBe(1)
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL('/customers?customer=one')
    await expect(page.locator('button[aria-label="更多客户操作"]')).toBeDisabled()
    pendingDelete.resolve()
    await expect(page.getByText('删除失败，请稍后重试。客户信息已保留。')).toBeVisible()
    await expect(updated).toBeVisible()
    rejectDelete = false
    await requestDeletion(page)
    await confirm.getByRole('button', { name: '确认', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL('/customers')
    await expect(page.getByText('暂无客户', { exact: true })).toBeVisible()
    await expect(page.getByText('共 0 位客户')).toHaveCount(0)
    expect(deleted).toBe(2)
  })
}

test('record-access', { tag: '@客户记录无写令牌时仅可查看，轮询失权后撤下记录与编辑器' }, async ({ page }) => {
  await page.clock.install()
  const customer: Customer = { id: 'one', fullName: '授权复核客户', shortName: null, registrationStatus: 'normal', ...emptyCompany }
  let requestToken = ''
  let denied = false
  await page.route('**/api/customers**', (route) => {
    expect(route.request().method()).toBe('GET')
    return denied
      ? route.fulfill({ status: 403, json: {} })
      : route.fulfill({ json: readCustomer(route.request().url(), [customer], requestToken) })
  })
  await page.goto('/customers')
  const link = page.getByRole('link', { name: customer.fullName })
  await expect(link).toHaveAttribute('href', '/customers?customer=one')
  await link.click()
  const record = page.getByRole('region', { name: '基础信息' })
  const edit = record.getByRole('button', { name: '编辑基础信息' })
  await expect(edit).toBeDisabled()
  await expect(record.getByRole('button', { name: '更多客户操作' })).toBeDisabled()
  requestToken = 'csrf'
  await page.clock.fastForward(10_100)
  await edit.click()
  await page.getByRole('dialog', { name: '编辑基础信息' }).getByLabel('客户名称').fill('未提交的草稿')
  denied = true
  await page.clock.fastForward(10_100)
  await expect(page.getByText('你没有权限查看这些信息。')).toBeVisible()
  await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  await expect(page.getByText(customer.fullName, { exact: true })).toHaveCount(0)
})

test('save-order', { tag: '@连续编辑以保存响应为准，刷新失败和迟到的旧详情都不回滚新值' }, async ({ page }) => {
  const original = { id: 'one', fullName: '连续编辑有限公司', shortName: '旧简称', registrationStatus: 'normal', ...emptyCompany } satisfies Customer
  const confirmed = { ...original, fullName: '服务端确认名称', industry: '服务端确认行业' }
  const other = { ...original, id: 'two', fullName: '另一个客户', shortName: '独立简称' }
  const writes: Omit<Customer, 'id' | 'shortName'>[] = []
  const held = Promise.withResolvers<void>()
  let delayed = false
  await page.route('**/api/customers**', async (route) => {
    const request = route.request()
    if (request.method() === 'PUT') {
      writes.push(request.postDataJSON())
      return route.fulfill({ json: writes.length === 1 ? confirmed : { ...original, ...writes[1] } })
    }
    const path = new URL(request.url()).pathname
    if (!writes.length || path.endsWith('/contacts') || path.endsWith('/overview'))
      return route.fulfill({ json: readCustomer(request.url(), [original, other]) })
    if (writes.length === 1) {
      delayed = true
      await held.promise
      return route.fulfill({ json: readCustomer(request.url(), [confirmed, other]), headers: { 'x-delayed': 'yes' } })
    }
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/customers')
  const row = page.getByRole('listitem').filter({ hasText: original.shortName })
  await row.getByRole('link', { name: original.fullName }).click()
  const edit = page.getByRole('button', { name: '编辑基础信息', exact: true })
  const dialog = page.getByRole('dialog', { name: '编辑基础信息' })
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  await edit.click()
  await dialog.getByLabel('客户名称').fill('输入名称')
  await save.click()
  await expect.poll(() => delayed).toBe(true)
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: confirmed.fullName })).toBeVisible()
  await edit.click()
  await expect(dialog.getByLabel('客户名称')).toHaveValue(confirmed.fullName)
  await expect(dialog.getByLabel('所属行业')).toHaveValue(confirmed.industry)
  await dialog.getByLabel('状态').click()
  await page.getByRole('option', { name: '吊销', exact: true }).click()
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual({ fullName: confirmed.fullName, registrationStatus: 'revoked', ...emptyCompany, industry: confirmed.industry })
  const late = page.waitForResponse((response) => response.headers()['x-delayed'] === 'yes')
  held.resolve()
  await (await late).finished()
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.getByRole('region', { name: '基础信息' })).toContainText('吊销')
  await edit.click()
  await expect(dialog.getByLabel('状态')).toHaveValue('吊销')
  await expect(dialog.getByLabel('客户名称')).toHaveValue(confirmed.fullName)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(edit).toBeFocused()
  await page.getByRole('link', { name: '返回客户列表' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(row.getByRole('link')).toHaveAccessibleName(confirmed.fullName)
  await expect(row).toContainText('吊销')
  const otherRow = page.getByRole('listitem').filter({ hasText: other.shortName })
  await expect(otherRow.getByRole('link')).toHaveAccessibleName(other.fullName)
})

test('poll-conflict', { tag: '@编辑时轮询发现同一客户变化，保留输入并阻止旧表单整行覆盖' }, async ({ page }) => {
  await page.clock.install()
  const customer: Customer = { id: 'one', fullName: '编辑中有限公司', shortName: '旧简称', registrationStatus: 'normal', ...emptyCompany }
  let writes = 0
  await page.route('**/api/customers**', (route) => {
    if (route.request().method() !== 'GET') writes++
    return route.fulfill({ json: readCustomer(route.request().url(), [customer]) })
  })
  await page.goto('/customers')
  await page.getByRole('link', { name: customer.fullName }).click()
  await page.getByRole('button', { name: '编辑基础信息' }).click()
  const editor = page.getByRole('dialog', { name: '编辑基础信息' })
  await editor.getByLabel('客户名称').fill('本地全称')
  customer.fullName = '其他人保存的名称'
  await page.clock.fastForward(10_100)
  await expect(page.getByRole('heading', { name: customer.fullName, exact: true })).toBeVisible()
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('这条记录已发生变化')
  await expect(editor.getByLabel('客户名称')).toHaveValue('本地全称')
  await editor.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(editor).toBeHidden()
  await expect(page.getByRole('heading', { name: customer.fullName })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toBe(0)
})

test('delete-last-page', { tag: '@冷翻页保留工具行和列表高度，不沿用旧行或总数；删除末页最后一位客户后回到上一页' }, async ({ page }) => {
  const held = Promise.withResolvers<void>()
  let items: Customer[] = Array.from({ length: 31 }, (_, i) => ({
    ...emptyCompany,
    id: String(i),
    fullName: `客户${i}`,
    shortName: null,
    registrationStatus: 'normal',
  }))
  await page.route('**/api/customers**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'DELETE') {
      items = items.filter((item) => item.id !== url.pathname.split('/').pop())
      return route.fulfill({ status: 204 })
    }
    if (url.pathname !== '/api/customers') return route.fulfill({ json: readCustomer(request.url(), items) })
    const current = Number(url.searchParams.get('page') || 1)
    if (current === 2) await held.promise
    return route.fulfill({
      json: {
        items: items.slice((current - 1) * 30, current * 30),
        total: items.length,
        page: current,
        requestToken: 'csrf',
      },
    })
  })
  await page.goto('/customers')
  const list = page.getByRole('list', { name: '客户', exact: true })
  const add = page.getByRole('button', { name: '新增客户' })
  const second = page.getByRole('button', { name: '2', exact: true })
  await second.scrollIntoViewIfNeeded()
  const height = await list.evaluate((node) => node.parentElement!.getBoundingClientRect().height)
  const top = await add.evaluate((node) => node.getBoundingClientRect().top + scrollY)
  await second.click()
  const loading = page.getByText('正在加载客户信息…')
  await expect(loading).toBeVisible()
  await expect(add).toBeDisabled()
  expect(await add.evaluate((node) => node.getBoundingClientRect().top + scrollY)).toBeCloseTo(top, 0)
  expect(await loading.locator('..').evaluate((node) => node.getBoundingClientRect().height)).toBeCloseTo(height, 0)
  await expect(list).toHaveCount(0)
  await expect(page.getByText(/共 .* 位客户/)).toHaveCount(0)
  await expect(page.getByText('暂无客户', { exact: true })).toHaveCount(0)
  held.resolve()
  await expect(add).toBeEnabled()
  await list.getByRole('link', { name: '客户30', exact: true }).click()
  await requestDeletion(page)
  await page.getByRole('dialog', { name: '删除客户' }).getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('共 30 位客户')).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(30)
  await expect(page.getByText('客户0', { exact: true })).toBeVisible()
})

test('delete-cache', { tag: '@删除按编号立即回写，复核失败保留其他客户，迟到的轮询不能恢复已删除行' }, async ({ page }) => {
  await page.clock.install()
  const old = Promise.withResolvers<void>()
  const refresh = Promise.withResolvers<void>()
  const items = ['待删除', '保留'].map<Customer>((fullName) => ({ id: fullName, fullName, shortName: null, registrationStatus: 'normal', ...emptyCompany }))
  let deleted = false
  let reads = 0
  let fail = true
  await page.route('**/api/customers**', async (route) => {
    if (route.request().method() === 'DELETE') {
      expect(route.request().headers()['x-csrf-token']).toBe('csrf')
      deleted = true
      return route.fulfill({ status: 204 })
    }
    if (new URL(route.request().url()).pathname !== '/api/customers')
      return route.fulfill({ json: readCustomer(route.request().url(), items) })
    const rows = deleted ? items.slice(1) : items
    const json = { items: rows, page: 1, total: rows.length, requestToken: 'csrf' }
    if (++reads === 2) {
      await old.promise
      return route.fulfill({ json, headers: { 'x-old-list': 'yes' } })
    }
    if (deleted && fail) {
      await refresh.promise
      return route.fulfill({ status: 503, json: {} })
    }
    return route.fulfill({ json })
  })
  await page.goto('/customers')
  const removed = page.getByRole('listitem').filter({ hasText: '待删除' })
  await expect(removed).toBeVisible()
  await page.clock.fastForward(10_100)
  await expect.poll(() => reads).toBe(2)
  await removed.getByRole('link', { name: '待删除' }).click()
  await requestDeletion(page)
  await page.getByRole('dialog', { name: '删除客户' }).getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByText('共 1 位客户')).toBeVisible()
  await expect(removed).toHaveCount(0)
  refresh.resolve()
  const warning = page.getByText('刷新失败，仍显示上次加载的数据。')
  await expect(warning).toBeVisible()
  await expect(page.getByRole('button', { name: '新增客户' })).toBeVisible()
  const late = page.waitForResponse((response) => response.headers()['x-old-list'] === 'yes')
  old.resolve()
  await (await late).finished()
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(removed).toHaveCount(0)
  await expect(page.getByRole('link', { name: '保留', exact: true })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(warning).toHaveCount(0)
})
