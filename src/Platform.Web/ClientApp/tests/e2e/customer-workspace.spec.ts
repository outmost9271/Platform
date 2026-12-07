import { expect, test } from '@playwright/test'
import type { Customer } from '../../src/components/customers/customersApi'

for (const scheme of ['light', 'dark'] as const) {
  test(`客户新增、简称展示与异常提示：${scheme}`, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    const items: Customer[] = [
      { id: 'normal', fullName: '正常客户有限公司', shortName: null, registrationStatus: 'normal' },
    ]
    let submissions = 0
    await page.route('**/api/customers**', async (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { items, total: items.length, page: 1, requestToken: 'test-csrf' } })
      }
      submissions++
      expect(route.request().headers()['x-csrf-token']).toBe('test-csrf')
      const input = route.request().postDataJSON()
      if (items.some((item) => item.fullName === input.fullName))
        return route.fulfill({ status: 409, json: { message: 'duplicate' } })
      items.unshift({ id: 'new', ...input })
      return route.fulfill({ status: 201, json: items[0] })
    })
    await page.goto('/customers')
    const list = page.getByRole('list', { name: '客户', exact: true })
    await expect(list.getByText('正常客户有限公司')).toBeVisible()
    await expect(list.locator('.mantine-Badge-root')).toHaveCount(0)
    await page.getByRole('button', { name: '新增客户' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('客户全称').fill('   ')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByText('请输入不超过 200 个字符的客户全称。')).toBeVisible()
    expect(submissions).toBe(0)
    await dialog.getByLabel('客户全称').fill('  异常客户有限公司  ')
    await dialog.getByLabel('客户简称').fill('  异常客户  ')
    await dialog.getByLabel('登记状态').click()
    await page.getByRole('option', { name: '吊销', exact: true }).click()
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const row = list.getByRole('listitem').filter({ hasText: '异常客户有限公司' })
    await expect(row.getByText('异常客户', { exact: true })).toBeVisible()
    await expect(row.getByText('异常客户有限公司', { exact: true })).toBeVisible()
    await expect(row.getByText('吊销', { exact: true })).toBeVisible()
    expect(items[0].fullName).toBe('异常客户有限公司')
    expect(items[0].shortName).toBe('异常客户')
    await page.reload()
    await expect(page.getByText('异常客户有限公司', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '新增客户' }).click()
    await dialog.getByLabel('客户全称').fill('异常客户有限公司')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('该客户全称已存在')
    await expect(dialog.getByLabel('客户全称')).toHaveValue('异常客户有限公司')
    await expect(dialog.getByLabel('登记状态')).toHaveValue('正常')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).not.toBeVisible()
  })
}

test('客户加载失败可以重试，不误显示空数据', async ({ page }) => {
  let failed = true
  await page.route('**/api/customers**', (route) =>
    failed
      ? route.fulfill({ status: 500, json: {} })
      : route.fulfill({ json: { items: [], total: 0, page: 1, requestToken: 'token' } })
  )
  await page.goto('/customers')
  await expect(page.getByText('客户信息加载失败，请重试。')).toBeVisible()
  await expect(page.getByText('没有数据', { exact: true })).not.toBeVisible()
  failed = false
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText('没有数据', { exact: true })).toBeVisible()
  await expect(page.getByText('共 0 位客户')).toBeVisible()
})
