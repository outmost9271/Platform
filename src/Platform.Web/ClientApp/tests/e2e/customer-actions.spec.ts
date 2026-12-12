import { expect, test } from '@playwright/test'
import type { Customer } from '../../src/components/customers/customersApi'

for (const scheme of ['light', 'dark'] as const) {
  test(`编辑回填、清空简称和删除确认：${scheme}`, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    let items: Customer[] = [
      { id: 'one', fullName: '客户全称有限公司', shortName: '客户简称', registrationStatus: 'revoked' },
    ]
    let deleted = 0
    let rejectEdit = true
    let rejectDelete = true
    await page.route('**/api/customers**', (route) => {
      const request = route.request()
      if (request.method() === 'GET')
        return route.fulfill({ json: { items, total: items.length, page: 1, requestToken: 'csrf' } })
      expect(request.headers()['x-csrf-token']).toBe('csrf')
      if (request.method() === 'PUT') {
        if (rejectEdit) return route.fulfill({ status: 409, json: {} })
        items = [{ id: 'one', ...request.postDataJSON() }]
        return route.fulfill({ json: items[0] })
      }
      if (request.method() === 'DELETE') {
        deleted++
        if (rejectDelete) return route.fulfill({ status: 500, json: {} })
        items = []
        return route.fulfill({ status: 204 })
      }
      return route.abort()
    })
    await page.goto('/customers')
    const row = page.getByRole('listitem').filter({ hasText: '客户全称有限公司' })
    await row.getByRole('button', { name: '编辑客户', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('客户全称')).toHaveValue('客户全称有限公司')
    await expect(dialog.getByLabel('客户简称')).toHaveValue('客户简称')
    await expect(dialog.getByLabel('登记状态')).toHaveValue('吊销')
    await dialog.getByLabel('客户全称').fill('更新后的客户有限公司')
    await dialog.getByLabel('客户简称').fill('')
    await dialog.getByLabel('登记状态').click()
    await page.getByRole('option', { name: '正常', exact: true }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('该客户全称已存在')
    await expect(dialog.getByLabel('客户全称')).toHaveValue('更新后的客户有限公司')
    rejectEdit = false
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const updated = page.getByRole('listitem').filter({ hasText: '更新后的客户有限公司' })
    await expect(updated).toBeVisible()
    await expect(updated.locator('.mantine-Badge-root')).toHaveCount(0)
    expect(items[0].shortName).toBeNull()
    await updated.getByRole('button', { name: '删除客户', exact: true }).click()
    await expect(dialog).toContainText('更新后的客户有限公司')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    expect(deleted).toBe(0)
    await updated.getByRole('button', { name: '删除客户', exact: true }).click()
    await dialog.getByRole('button', { name: '确认', exact: true }).click()
    await expect(page.getByText('删除失败，请稍后重试。客户信息已保留。')).toBeVisible()
    await expect(updated).toBeVisible()
    rejectDelete = false
    await updated.getByRole('button', { name: '删除客户', exact: true }).click()
    await dialog.getByRole('button', { name: '确认', exact: true }).click()
    await expect(page.getByText('没有数据', { exact: true })).toBeVisible()
    await expect(page.getByText('共 0 位客户')).toBeVisible()
    expect(deleted).toBe(2)
  })
}

test('连续编辑以保存响应为准，刷新失败和迟到的旧列表都不回滚新值', async ({ page }) => {
  const original = { id: 'one', fullName: '连续编辑有限公司', shortName: '旧简称', registrationStatus: 'normal' }
  const confirmed = { ...original, shortName: '服务端确认简称' }
  const other = { ...original, id: 'two', fullName: '另一个客户', shortName: '独立简称' }
  const writes: Omit<Customer, 'id'>[] = []
  const held = Promise.withResolvers<void>()
  let delayed = false
  await page.route('**/api/customers**', async (route) => {
    const request = route.request()
    if (request.method() === 'PUT') {
      writes.push(request.postDataJSON())
      return route.fulfill({ json: writes.length === 1 ? confirmed : { id: original.id, ...writes[1] } })
    }
    const list = { items: [original, other], page: 1, total: 2, requestToken: 'csrf' }
    if (!writes.length) return route.fulfill({ json: list })
    if (writes.length === 1) {
      delayed = true
      await held.promise
      return route.fulfill({ json: { ...list, items: [confirmed, other] }, headers: { 'x-delayed': 'yes' } })
    }
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/customers')
  const row = page.getByRole('listitem').filter({ hasText: original.fullName })
  const edit = row.getByRole('button', { name: '编辑客户', exact: true })
  const dialog = page.getByRole('dialog', { name: '编辑客户' })
  const save = dialog.getByRole('button', { name: '保存', exact: true })
  await edit.click()
  await dialog.getByLabel('客户简称').fill('输入简称')
  await save.click()
  await expect.poll(() => delayed).toBe(true)
  await expect(dialog).toBeHidden()
  await expect(row.getByRole('link')).toHaveText(confirmed.shortName)
  await edit.click()
  await expect(dialog.getByLabel('客户简称')).toHaveValue(confirmed.shortName)
  await dialog.getByLabel('登记状态').click()
  await page.getByRole('option', { name: '吊销', exact: true }).click()
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual({ fullName: original.fullName, shortName: confirmed.shortName, registrationStatus: 'revoked' })
  const late = page.waitForResponse((response) => response.headers()['x-delayed'] === 'yes')
  held.resolve()
  await (await late).finished()
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(row).toContainText('吊销')
  await expect(page.getByRole('listitem').filter({ hasText: other.fullName }).getByRole('link')).toHaveText(other.shortName)
  await edit.click()
  await expect(dialog.getByLabel('登记状态')).toHaveValue('吊销')
  await expect(dialog.getByLabel('客户简称')).toHaveValue(confirmed.shortName)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('编辑时轮询发现同一客户变化，保留输入并阻止旧表单整行覆盖', async ({ page }) => {
  await page.clock.install()
  const customer = { id: 'one', fullName: '编辑中有限公司', shortName: '旧简称', registrationStatus: 'normal' }
  let writes = 0
  await page.route('**/api/customers**', (route) => {
    if (route.request().method() !== 'GET') writes++
    return route.fulfill({ json: { items: [customer], page: 1, total: 1, requestToken: 'csrf' } })
  })
  await page.goto('/customers')
  await page.getByRole('button', { name: '编辑客户' }).click()
  const editor = page.getByRole('dialog', { name: '编辑客户' })
  await editor.getByLabel('客户全称').fill('本地全称')
  customer.shortName = '其他人保存的简称'
  await page.clock.fastForward(10_100)
  await expect(page.getByText(customer.shortName, { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor.getByRole('alert')).toContainText('这条记录已发生变化')
  await expect(editor.getByLabel('客户全称')).toHaveValue('本地全称')
  await editor.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toBe(0)
})

test('删除末页最后一位客户后回到上一页', async ({ page }) => {
  let items: Customer[] = Array.from({ length: 31 }, (_, i) => ({
    id: String(i),
    fullName: `客户${i}`,
    shortName: null,
    registrationStatus: 'normal',
  }))
  await page.route('**/api/customers**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'DELETE') {
      items = items.filter((item) => item.id !== url.pathname.split('/').pop())
      return route.fulfill({ status: 204 })
    }
    const current = Number(url.searchParams.get('page') || 1)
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
  await page.locator('.mantine-Pagination-control').filter({ hasText: /^2$/ }).click()
  const row = page.getByRole('listitem').filter({ hasText: /^客户30$/ })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: '删除客户', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByText('共 30 位客户')).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(30)
  await expect(page.getByText('客户0', { exact: true })).toBeVisible()
})
