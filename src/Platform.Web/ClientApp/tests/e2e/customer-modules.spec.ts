import { expect, test, type Page } from '@playwright/test'
import type { Contact } from '../../src/components/customers/customerModulesApi'

async function mockModules(page: Page, id = 'abcdef12-3456-4789-abcd-1234567890ab') {
  const customer = {
    id,
    fullName: '模块演示客户有限公司',
    shortName: '演示客户' as string | null,
    registrationStatus: 'normal',
  }
  const mock = { id, detailFailure: 0, listFailure: false, contactWrites: 0 }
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
      mock.contactWrites++
      const input = request.postDataJSON()
      const contact = { id: request.method() === 'POST' ? String(++sequence) : contactId, customerId: id, ...input }
      contacts = contacts.filter((c) => c.id !== contact.id)
      contacts.push(contact)
      return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: contact })
    }
    if (path === '/api/customers') {
      if (mock.listFailure) return route.fulfill({ status: 503, json: {} })
      return route.fulfill({ json: { items: [customer], total: 1, page: 1, requestToken: 'csrf' } })
    }
    if (mock.detailFailure) return route.fulfill({ status: mock.detailFailure, json: {} })
    return route.fulfill({ json: { customer, requestToken: 'csrf' } })
  })
  return mock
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
    await expect(page.getByRole('link', { name: '返回客户列表' })).toHaveAttribute('href', '/customers')
    await expect(page.getByRole('tab', { name: '客户', exact: true })).toHaveCount(0)
    await expect(contacts.locator('[data-empty-appearance="compact"]')).toContainText('暂无联系人')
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

test('详情已保存的简称不随其他编辑放弃而撤销，返回列表刷新失败仍回填新值', async ({ page }) => {
  const mock = await mockModules(page)
  await page.goto('/customers')
  await page.getByRole('link', { name: '演示客户', exact: true }).click()
  const alias = page.getByRole('button', { name: '设置简称', exact: true })
  const editor = page.getByRole('dialog')
  await alias.click()
  await editor.getByLabel('客户简称').fill('已保存简称')
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await alias.click()
  await expect(editor.getByLabel('客户简称')).toHaveValue('已保存简称')
  await editor.getByLabel('客户简称').clear()
  await page.keyboard.press('Escape')
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(editor.getByLabel('客户简称')).toHaveValue('')
  await editor.getByLabel('客户简称').fill('已保存简称')
  await editor.getByRole('button', { name: '取消' }).click()
  await expect(editor).toHaveCount(0)
  await page.getByRole('button', { name: '编辑基础信息' }).click()
  await editor.getByLabel('客户全称').fill('未保存全称')
  await editor.getByRole('button', { name: '取消' }).click()
  await expect(confirm).toContainText('不影响其他模块已保存的内容')
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '已保存简称' })).toBeVisible()
  mock.listFailure = true
  await page.getByRole('link', { name: '返回客户列表' }).click()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  await page.getByRole('button', { name: '编辑客户' }).click()
  await expect(editor.getByLabel('客户简称')).toHaveValue('已保存简称')
  await expect(editor.getByLabel('客户全称')).toHaveValue('模块演示客户有限公司')
})

test('大写 GUID 进入详情，简称保存后即使刷新失败也使用同一缓存', async ({ page }) => {
  const mock = await mockModules(page)
  await page.goto(`/customers?customer=${mock.id.toUpperCase()}`)
  await page.getByRole('button', { name: '设置简称' }).click()
  const editor = page.getByRole('dialog')
  await editor.getByLabel('客户简称').fill('大写路由新简称')
  mock.detailFailure = 503
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('刷新失败，仍显示上次加载的数据。')).toBeVisible()
  await expect(page.getByRole('heading', { name: '大写路由新简称' })).toBeVisible()
})

test('联系人有修改时后退可继续编辑，确认放弃才返回列表', async ({ page }) => {
  const mock = await mockModules(page, 'Customer-A')
  await page.goto('/customers')
  const detail = page.waitForRequest(`**/api/customers/${mock.id}`)
  await page.getByRole('link', { name: '演示客户', exact: true }).click()
  await detail
  await page.getByRole('button', { name: '新增联系人' }).click()
  const name = page.getByLabel('联系人姓名')
  await name.fill('保留联系人')
  expect(await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false)
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await page.evaluate(() => window.history.back())
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(page).toHaveURL(`/customers?customer=${mock.id}`)
  await expect(name).toHaveValue('保留联系人')
  await page.evaluate(() => window.history.back())
  await confirm.getByRole('button', { name: '放弃修改' }).click()
  await expect(page).toHaveURL('/customers')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(mock.contactWrites).toBe(0)
})

test('详情轮询暂时失败不卸载联系人表单，保留多条电话和备注，恢复后可重试', async ({ page }) => {
  await page.clock.install()
  const mock = await mockModules(page)
  await page.goto(`/customers?customer=${mock.id}`)
  await page.getByRole('button', { name: '新增联系人' }).click()
  const editor = page.getByRole('dialog', { name: '新增联系人' })
  await editor.getByLabel('联系人姓名').fill('未提交联系人')
  await editor.getByLabel('电话 1', { exact: true }).fill('13900139000')
  await editor.getByRole('button', { name: '添加电话' }).click()
  await editor.getByLabel('电话 2', { exact: true }).fill('020-88888888')
  await editor.getByLabel('备注').fill('这是多行\n备注')
  mock.detailFailure = 503
  await page.clock.fastForward(10_100)
  const failure = page.getByText('刷新失败，仍显示上次加载的数据。')
  await expect(failure).toBeVisible()
  await expect(editor.getByLabel('联系人姓名')).toHaveValue('未提交联系人')
  await expect(editor.getByLabel('电话 1', { exact: true })).toHaveValue('13900139000')
  await expect(editor.getByLabel('电话 2', { exact: true })).toHaveValue('020-88888888')
  await expect(editor.getByLabel('备注')).toHaveValue('这是多行\n备注')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '继续编辑', exact: true }).click()
  await expect(editor.getByLabel('备注')).toHaveValue('这是多行\n备注')
  await editor.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editor).toHaveCount(0)
  const row = page.getByRole('listitem').filter({ hasText: '未提交联系人' })
  await expect(row).toContainText('020-88888888')
  mock.detailFailure = 0
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(failure).toHaveCount(0)
  await row.getByRole('button', { name: '编辑联系人' }).click()
  const edit = page.getByRole('dialog', { name: '编辑联系人' })
  await edit.getByRole('button', { name: '移除电话' }).first().click()
  await edit.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await row.getByRole('button', { name: '编辑联系人' }).click()
  await expect(edit.getByLabel('电话 1', { exact: true })).toHaveValue('13900139000')
  await expect(edit.getByLabel('电话 2', { exact: true })).toHaveValue('020-88888888')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(mock.contactWrites).toBe(1)
})

for (const status of [401, 403, 404]) {
  test(`详情轮询返回 ${status} 时停止展示失效资料和编辑入口`, async ({ page }) => {
    await page.clock.install()
    const mock = await mockModules(page)
    await page.goto(`/customers?customer=${mock.id}`)
    await expect(page.getByRole('button', { name: '新增联系人' })).toBeVisible()
    mock.detailFailure = status
    await page.clock.fastForward(10_100)
    if (status === 401) await expect(page.getByRole('link', { name: '登录', exact: true })).toBeVisible()
    else await expect(page.getByText(status === 403 ? '你没有权限查看这些信息。' : '客户或联系人已被删除，请返回客户列表。')).toBeVisible()
    await expect(page.getByRole('heading', { name: '演示客户' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新增联系人' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '编辑基础信息' })).toHaveCount(0)

    mock.detailFailure = 503
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('客户信息加载失败，请重试。')).toBeVisible()
    await expect(page.getByRole('heading', { name: '演示客户' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新增联系人' })).toHaveCount(0)
    mock.detailFailure = 0
    await page.getByRole('button', { name: '重试', exact: true }).click()
    await expect(page.getByRole('heading', { name: '演示客户' })).toBeVisible()
    await expect(page.getByRole('button', { name: '新增联系人' })).toBeVisible()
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
  const confirm = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await confirm.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
