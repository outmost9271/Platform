import { expect, test } from '@playwright/test'
import { loginAdmin } from './helpers'

test('supplier-directory', { tag: '@供应商按供货范围搜索，维护联系人，编辑移出筛选后确认删除' }, async ({ page }) => {
  await loginAdmin(page)
  await page.getByRole('link', { name: '往来单位', exact: true }).click()
  await page.getByRole('tab', { name: '供应商', exact: true }).click()
  const name = `测试供应商${Date.now()}`
  const scope = `机房设备${Date.now()}`
  const dialog = (title: string) => page.getByRole('dialog', { name: title, exact: true })
  await page.getByRole('button', { name: '新增供应商' }).click()
  const add = dialog('新增供应商')
  await add.getByRole('button', { name: '保存' }).click()
  await expect(add.getByText('请输入供应商全称。')).toBeVisible()
  await add.getByLabel('供应商全称').fill(name)
  await add.getByLabel('供货范围').fill(scope)
  await add.getByLabel('备注').fill('按需配送')
  await add.getByRole('button', { name: '保存' }).click()
  const row = page.getByRole('button', { name, exact: true })
  await expect(row).toContainText(scope)
  await page.reload()
  const search = page.getByRole('textbox', { name: /搜索供应商/ })
  await search.fill(scope)
  await search.press('Enter')
  await row.click()
  await expect(dialog(name)).toContainText('按需配送')
  await dialog(name).getByRole('button', { name: '联系人' }).click()
  const contacts = dialog('供应商联系人')
  await contacts.getByRole('button', { name: '新增联系人' }).click()
  await dialog('新增联系人').getByLabel('联系人姓名').fill('陈晓')
  await dialog('新增联系人').getByLabel('电话 1', { exact: true }).fill('13800138000')
  await dialog('新增联系人').getByRole('button', { name: '保存' }).click()
  await expect(contacts.getByRole('button', { name: '陈晓' })).toContainText('13800138000')
  await contacts.getByRole('button', { name: '关闭窗口' }).click()
  await dialog(name).getByRole('button', { name: '编辑供应商' }).click()
  await dialog('编辑供应商').getByLabel('供货范围').clear()
  await dialog('编辑供应商').getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('未找到符合条件的供应商')).toBeVisible()
  await search.fill(name)
  await search.press('Enter')
  await row.click()
  await dialog(name).getByRole('button', { name: '删除供应商' }).click()
  await expect(dialog('删除供应商')).toContainText('全部联系人')
  await dialog('删除供应商').getByRole('button', { name: '确认' }).click()
  await expect(page.getByText('已删除供应商')).toBeVisible()
  await expect(row).toHaveCount(0)
})

test('supplier-permission', { tag: '@渠道与供应商单独授权，未获供应商权限直接访问也不读取数据' }, async ({ page }) => {
  let reads = 0
  let permissions = ['channels.access']
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: { userId: 'operator', role: 'User', permissions } }))
  await page.route('**/api/suppliers**', (route) => {
    reads++
    return route.fulfill({ json: { items: [], total: 0, requestToken: 'csrf' } })
  })
  await page.goto('/suppliers')
  await expect(page.getByText('当前账号没有供应商管理权限，请联系管理员。')).toBeVisible()
  const tabs = page.getByRole('tablist', { name: '往来单位' }).getByRole('tab')
  await expect(tabs).toHaveText(['客户', '渠道'])
  expect(reads).toBe(0)
  permissions = ['suppliers.access']
  await page.reload()
  await expect(tabs).toHaveText(['客户', '供应商'])
  await expect(page.getByRole('button', { name: '新增供应商' })).toBeEnabled()
})
