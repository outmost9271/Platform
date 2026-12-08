import { expect, test } from '@playwright/test'
import type { ProductLine } from '../../src/components/productLines/productLinesApi'

test('产品线目录独立维护名称和描述', async ({ page }) => {
  let items: ProductLine[] = []
  await page.route('**/api/product-lines**', (route) => {
    const request = route.request()
    if (request.method() === 'GET')
      return route.fulfill({ json: { items, total: items.length, page: 1, requestToken: 'csrf' } })
    expect(request.headers()['x-csrf-token']).toBe('csrf')
    if (request.method() === 'DELETE') {
      items = []
      return route.fulfill({ status: 204 })
    }
    items = [{ id: 'product', ...request.postDataJSON() }]
    return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: items[0] })
  })
  await page.goto('/product-lines')
  await page.getByRole('button', { name: '新增产品线', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await expect(dialog.getByLabel('描述', { exact: true })).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)')
  await dialog.getByLabel('名称', { exact: true }).fill('终端安全')
  await dialog.getByLabel('描述', { exact: true }).fill('终端安全产品系列')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  const row = page.getByRole('listitem')
  await expect(row).toContainText('终端安全产品系列')
  await row.getByRole('button', { name: '编辑产品线', exact: true }).click()
  await dialog.getByLabel('描述', { exact: true }).fill('更新后的产品描述')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(row).toContainText('更新后的产品描述')
  await row.getByRole('button', { name: '删除产品线', exact: true }).click()
  await expect(dialog.locator('[data-form-actions]')).toHaveCount(0)
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByText('共 0 条产品线')).toBeVisible()
  await expect(page.getByRole('link', { name: '返回工单列表' })).toHaveAttribute('href', '/reports?section=service-tickets')
})
