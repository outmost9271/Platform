import { expect, test, type Page } from '@playwright/test'
import type { Contact } from '../../src/components/customers/customerModulesApi'

async function mockModules(page: Page) {
  const id = '11111111-1111-1111-1111-111111111111'
  const customer = {
    id,
    fullName: '模块演示客户有限公司',
    shortName: '演示客户' as string | null,
    registrationStatus: 'normal',
  }
  let contacts: Contact[] = []
  let sequence = 0
  await page.route('**/api/customers**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (request.method() !== 'GET') expect(request.headers()['x-csrf-token']).toBe('csrf')
    if (path.endsWith('/base')) {
      Object.assign(customer, request.postDataJSON())
      return route.fulfill({ json: customer })
    }
    if (path.endsWith('/alias')) {
      customer.shortName = request.postDataJSON().name
      return route.fulfill({ status: 204 })
    }
    if (path.includes('/contacts')) {
      if (request.method() === 'GET')
        return route.fulfill({ json: { items: contacts, total: contacts.length, page: 1 } })
      const contactId = path.split('/').pop()!
      if (request.method() === 'DELETE') {
        contacts = contacts.filter((c) => c.id !== contactId)
        return route.fulfill({ status: 204 })
      }
      const input = request.postDataJSON()
      const contact = { id: request.method() === 'POST' ? String(++sequence) : contactId, customerId: id, ...input }
      contacts = contacts.filter((c) => c.id !== contact.id)
      contacts.push(contact)
      return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: contact })
    }
    if (path === '/api/customers')
      return route.fulfill({ json: { items: [customer], total: 1, page: 1, requestToken: 'csrf' } })
    return route.fulfill({ json: { customer, requestToken: 'csrf' } })
  })
  return { id }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`客户基础、简称和联系人模块独立维护：${scheme}`, async ({ page }) => {
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    await mockModules(page)
    await page.goto('/customers')
    await page.getByRole('link', { name: '演示客户', exact: true }).click()
    await expect(page).toHaveURL(/customer=/)
    const basic = page.getByRole('region', { name: '基础信息', exact: true })
    const alias = page.getByRole('region', { name: '简称模块', exact: true })
    const contacts = page.getByRole('region', { name: '联系人', exact: true })
    await expect(basic).toContainText('模块演示客户有限公司')
    await expect(basic).not.toContainText('演示客户简称')
    await alias.getByRole('button', { name: '设置简称' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('客户简称').fill('客户新简称')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(alias).toContainText('客户新简称')
    await expect(dialog).not.toBeVisible()
    await basic.getByRole('button', { name: '编辑基础信息' }).click()
    await expect(dialog.getByLabel('客户简称')).toHaveCount(0)
    await dialog.getByLabel('客户全称').fill('模块演示客户更新有限公司')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(basic).toContainText('模块演示客户更新有限公司')
    await expect(alias).toContainText('客户新简称')
    await expect(dialog).not.toBeVisible()
    await contacts.getByRole('button', { name: '新增联系人' }).click()
    await dialog.getByLabel('联系人姓名').fill('张三')
    await expect(dialog.getByLabel('电话 1', { exact: true })).toHaveAttribute('required', '')
    await expect(dialog.getByRole('button', { name: '移除电话', exact: true })).toBeDisabled()
    await expect(dialog.getByRole('checkbox')).toHaveCount(0)
    await expect(dialog.getByLabel('邮箱', { exact: true })).toHaveCount(0)
    await dialog.getByLabel('职务', { exact: true }).fill('采购经理')
    await dialog.getByLabel('电话 1', { exact: true }).fill('invalid')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByText('请填写至少一个有效电话，每个电话最多 40 个字符，最多添加 10 个电话。')).toBeVisible()
    await dialog.getByLabel('电话 1', { exact: true }).fill('+86 13800138000')
    await dialog.getByRole('button', { name: '添加电话', exact: true }).click()
    await dialog.getByLabel('电话 2', { exact: true }).fill('+86 13800138000')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog.getByText('请勿重复填写相同电话。')).toBeVisible()
    await dialog.getByLabel('电话 2', { exact: true }).fill('020-88888888')
    await expect(dialog.getByLabel('称呼', { exact: true })).toHaveAttribute(
      'placeholder',
      '一哥、黎工、黎工、小黎、一一'
    )
    await dialog.getByLabel('称呼', { exact: true }).fill('黎工')
    await dialog.getByLabel('备注', { exact: true }).fill('负责采购对接')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const first = contacts.getByRole('listitem').filter({ hasText: '张三' })
    await expect(first).not.toContainText('主要联系人')
    await expect(first).toContainText('采购经理')
    await expect(first).toContainText('黎工')
    await expect(first).toContainText('+86 13800138000')
    await expect(first).toContainText('020-88888888')
    await contacts.getByRole('button', { name: '新增联系人' }).click()
    await dialog.getByLabel('联系人姓名').fill('李四')
    await dialog.getByLabel('电话 1', { exact: true }).fill('13900139000')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const second = contacts.getByRole('listitem').filter({ hasText: '李四' })
    await expect(second).toContainText('13900139000')
    await expect(first).not.toContainText('主要联系人')
    await first.getByRole('button', { name: '编辑联系人', exact: true }).click()
    await expect(dialog.getByLabel('联系人姓名')).toHaveValue('张三')
    await expect(dialog.getByLabel('电话 2', { exact: true })).toHaveValue('020-88888888')
    await dialog.getByRole('button', { name: '移除电话', exact: true }).first().click()
    await expect(dialog.getByLabel('电话 1', { exact: true })).toHaveValue('020-88888888')
    await dialog.getByLabel('称呼', { exact: true }).fill('')
    await dialog.getByLabel('联系人姓名').fill('张三更新')
    await dialog.getByRole('button', { name: '保存', exact: true }).click()
    await expect(first).toContainText('张三更新')
    await expect(dialog).not.toBeVisible()
    await first.getByRole('button', { name: '删除联系人', exact: true }).click()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await expect(first).toBeVisible()
    await first.getByRole('button', { name: '删除联系人', exact: true }).click()
    await dialog.getByRole('button', { name: '确认', exact: true }).click()
    await expect(first).toHaveCount(0)
    await expect(contacts.getByText('共 1 位联系人')).toBeVisible()
    await page.reload()
    await expect(second).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  })
}

test('窄屏长联系人弹窗的表单和按钮均可达', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 })
  await mockModules(page)
  await page.goto('/customers')
  await page.getByRole('link', { name: '演示客户', exact: true }).click()
  await page.getByRole('button', { name: '新增联系人' }).click()
  const dialog = page.getByRole('dialog')
  const addPhone = dialog.getByRole('button', { name: '添加电话', exact: true })
  for (let i = 0; i < 7; i++) await addPhone.click()
  const lastPhone = dialog.getByLabel('电话 8', { exact: true })
  await lastPhone.fill('13900139000')
  await expect(lastPhone).toHaveValue('13900139000')
  await expect(lastPhone).toHaveCSS('height', '36px')
  await expect(lastPhone).toHaveCSS('border-radius', '8px')
  const remarks = dialog.getByRole('textbox', { name: '备注' })
  expect((await remarks.boundingBox())!.height).toBeGreaterThan(36)
  await expect(remarks).toHaveCSS('border-radius', '8px')
  await dialog.getByRole('textbox', { name: /联系人姓名/ }).fill('窄屏联系人')
  for (let number = 1; number < 8; number++) {
    await dialog.getByLabel(`电话 ${number}`, { exact: true }).fill(`1390013900${number}`)
  }
  await lastPhone.fill('abc')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog.getByText(/请填写至少一个有效电话/)).toBeVisible()
  await lastPhone.focus()
  await page.keyboard.press('Tab')
  const remove = dialog.getByRole('button', { name: '移除电话' }).last()
  await expect(remove).toBeFocused()
  const inputRect = (await lastPhone.boundingBox())!
  const removeRect = (await remove.boundingBox())!
  expect(Math.abs(inputRect.y + inputRect.height / 2 - removeRect.y - removeRect.height / 2)).toBeLessThan(1)
  await page.keyboard.press('Enter')
  await expect(lastPhone).toHaveCount(0)
  expect(await dialog.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)
  await expect(dialog.locator('[data-form-actions]')).toHaveCSS('position', 'sticky')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
