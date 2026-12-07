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
