import { expect, test } from '@playwright/test'

const user = {
  userId: 'profile-test', role: 'User', userName: 'example', realName: '示例用户',
  phone: '13800000000', email: 'profile@example.invalid', bio: null,
}
const token = 'c2FtcGxl'
const email = btoa(user.email)
const query = new URLSearchParams({ token, email }).toString()

test.beforeEach(async ({ page }) => {
  await page.route('**/api/config', (route) => route.fulfill({ json: { title: 'YIIXCRM' } }))
  await page.route('**/api/captcha', (route) => route.fulfill({ json: { type: 'None' } }))
  // Only explicitly mocked account requests may succeed; never write to a real account.
  await page.route('**/api/account/**', (route) => route.fulfill({ status: 400, json: {} }))
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: user }))
})

test('资料连续保存、失败重试和缓存回显，邮箱验证不提交或覆盖草稿', async ({ page }) => {
  const first = Promise.withResolvers<void>()
  const updates: unknown[] = []
  const saved = { ...user }
  await page.route('**/api/account/profile', (route) => route.fulfill({ json: saved }))
  await page.route('**/api/account/update', async (route) => {
    const update = route.request().postDataJSON()
    updates.push(update)
    if (updates.length === 1) await first.promise
    if (updates.length === 3) return route.fulfill({ status: 400, json: { title: '资料保存失败' } })
    Object.assign(saved, update)
    await route.fulfill({ status: 200 })
  })
  await page.route('**/api/account/changeemail', (route) => route.fulfill({ json: { data: true } }))
  await page.goto('/account/profile')
  const main = page.getByRole('main')
  const save = main.getByRole('button', { name: '保存个人信息' })
  const name = main.getByLabel('用户名', { exact: true })
  const phone = main.getByLabel('手机号')
  const bio = main.getByLabel('描述')
  await expect(bio).toHaveValue('')
  await expect(main.getByRole('button', { name: '保存头像' })).toBeEnabled()
  await name.fill('renamed')
  await main.getByLabel('姓名', { exact: true }).fill('新姓名')
  await phone.fill('13900000000')
  await bio.fill('第一版')
  await main.getByRole('button', { name: '更改邮箱' }).click()
  const dialog = page.getByRole('dialog', { name: '更改邮箱' })
  await dialog.getByLabel(/^新邮箱/).fill('new@example.invalid')
  await dialog.getByRole('button', { name: '确认', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByText(user.email)).toBeVisible()
  await expect(bio).toHaveValue('第一版')
  expect(updates).toHaveLength(0)

  await save.click()
  try {
    await expect(save).toBeDisabled()
    await expect(save).toHaveAttribute('data-loading', 'true')
    await expect(main.locator('form')).toHaveAttribute('aria-busy', 'true')
    await expect(main.getByRole('button', { name: '更改密码' })).toBeEnabled()
  } finally {
    first.resolve()
  }
  await expect(save).toBeEnabled()
  const initial = { userName: 'renamed', realName: '新姓名', phone: '13900000000', bio: '第一版' }
  expect(updates).toEqual([initial])
  await expect(name).toHaveValue(initial.userName)
  await expect(phone).toHaveValue(initial.phone)
  await expect(main.getByLabel('姓名', { exact: true })).toHaveValue(initial.realName)
  await page.getByRole('button', { name: '账号菜单' }).click()
  await expect(page.getByRole('menu').getByText(initial.userName)).toBeVisible()
  await page.keyboard.press('Escape')

  await bio.fill('')
  await save.click()
  await expect.poll(() => updates.length).toBe(2)
  await expect(save).toBeEnabled()
  await expect(bio).toHaveValue('')
  await bio.fill('保留草稿')
  await save.click()
  await expect(page.getByText('资料保存失败')).toBeVisible()
  await expect(bio).toHaveValue('保留草稿')
  await expect(phone).toBeEditable()
  await expect(save).toBeEnabled()
  await save.click()
  await expect.poll(() => updates.length).toBe(4)
  await expect(save).toBeEnabled()
  const retry = { ...initial, bio: '保留草稿' }
  expect(updates).toEqual([initial, { ...initial, bio: '' }, retry, retry])
  await page.reload()
  await expect(bio).toHaveValue(retry.bio)
  await expect(name).toHaveValue(retry.userName)
})

test('头像与用户名框居中，通行密钥操作与名称首行对齐而不随日期或折行下沉', async ({ page }) => {
  const names = ['工作设备', 'LongDeviceName'.repeat(6)]
  const keys = names.map((name, index) => ({ credentialId: `device${index}`, name, createdAt: 1700000000000 }))
  await page.route('**/api/passkey', (route) => route.fulfill({ json: keys }))
  await page.goto('/account/profile')
  const main = page.getByRole('main')
  const username = main.getByLabel('用户名', { exact: true })
  const avatar = main.getByRole('button', { name: '保存头像' })
  await expect(avatar).toBeVisible()
  const field = (await username.boundingBox())!
  const button = (await avatar.boundingBox())!
  expect(Math.abs(field.y + field.height / 2 - (button.y + button.height / 2))).toBeLessThan(1)

  await page.setViewportSize({ width: 1080, height: 740 })
  await main.getByRole('button', { name: '通行密钥', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '通行密钥', exact: true })
  await expect(dialog.getByText(names[0], { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 1079, height: 740 })
  await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  await expect(dialog).toBeHidden()
  await page.setViewportSize({ width: 1080, height: 740 })
  for (const [index, name] of names.entries()) {
    const label = dialog.getByText(name, { exact: true })
    await expect(label).toBeVisible()
    const lineHeight = await label.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
    if (index === 1) expect((await label.boundingBox())!.height).toBeGreaterThan(lineHeight)
    for (const action of ['重命名', '移除']) {
      const control = dialog.getByRole('button', { name: action, exact: true }).nth(index)
      await expect.poll(async () => {
        const text = (await label.boundingBox())!
        const rect = (await control.boundingBox())!
        return Math.abs(text.y + lineHeight / 2 - (rect.y + rect.height / 2))
      }).toBeLessThan(1)
    }
  }
})

test('内置账号保存后只解除临时锁，身份和头像仍受保护', async ({ page }) => {
  const updates: unknown[] = []
  await page.route('**/api/account/profile', (route) =>
    route.fulfill({ json: { ...user, role: 'Admin', isBuiltInAdministrator: true } })
  )
  await page.route('**/api/account/update', (route) => {
    updates.push(route.request().postDataJSON())
    return route.fulfill({ status: 200 })
  })
  await page.goto('/account/profile')
  const main = page.getByRole('main')
  const protectedFields = [main.getByLabel('用户名'), main.getByLabel('姓名'), main.getByRole('button', { name: '保存头像' })]
  for (const field of protectedFields) await expect(field).toBeDisabled()
  await main.getByLabel('手机号').fill('13900000000')
  await main.getByLabel('描述').fill('可编辑')
  await main.getByRole('button', { name: '保存个人信息' }).click()
  await expect(page.getByText('个人信息已更新')).toBeVisible()
  expect(updates).toEqual([{ phone: '13900000000', bio: '可编辑' }])
  for (const field of protectedFields) await expect(field).toBeDisabled()
  await expect(main.getByLabel('手机号')).toBeEditable()
  await expect(main.getByLabel('描述')).toHaveValue('可编辑')
  await expect(main.getByRole('button', { name: '更改密码' })).toBeEnabled()
})

test.describe('英文资料页', () => {
  test.use({ locale: 'en-US' })
  test('桌面资料页长邮箱完整换行，账号操作与保存分区且文字不截断', async ({ page }) => {
    const address = `${'a'.repeat(60)}@mail.example.invalid`
    await page.route('**/api/account/profile', (route) => route.fulfill({ json: { ...user, email: address } }))
    await page.setViewportSize({ width: 1080, height: 640 })
    await page.goto('/account/profile')
    const main = page.getByRole('main')
    const value = main.getByText(address, { exact: true })
    await expect(value).toBeVisible()
    await expect(main.locator('form').getByRole('button', { name: 'Save Profile' })).toBeVisible()
    for (const width of [1080, 1440]) {
      await page.setViewportSize({ width, height: 640 })
      expect(await value.evaluate((el) => el.clientHeight > parseFloat(getComputedStyle(el).lineHeight)
        && el.scrollWidth <= el.clientWidth)).toBe(true)
      for (const name of ['Change Email', 'Change Password', 'Passkeys']) {
        const button = main.getByRole('button', { name, exact: true })
        await expect(button).toBeVisible()
        expect(await button.evaluate((el) => el.closest('form') === null)).toBe(true)
        expect(await button.getByText(name, { exact: true }).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })
})

test('矮窗口注册开启验证码并放大文字后，标志、首字段和提交均能滚动触达', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 390 })
  await page.route('**/api/captcha', (route) => route.fulfill({ json: { type: 'HashPow' } }))
  await page.route('**/api/captcha/powchallenge', (route) => route.fulfill({ status: 204 }))
  await page.goto('/account/register')
  await expect(page.getByText(/^验证码/)).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%' })
  const logo = page.getByRole('link', { name: /YIIXCRM.*主页/ })
  await expect(logo).toBeInViewport({ ratio: 1 })
  for (const field of [page.getByRole('button', { name: '注册' }), page.getByLabel(/^邮箱/), logo]) {
    await field.scrollIntoViewIfNeeded()
    await expect(field).toBeInViewport({ ratio: 1 })
  }
})

for (const [path, action, target] of [
  ['reset', '重新申请重置密码', '/account/recovery'],
  ['verify', '返回登录', '/account/login'],
  ['confirm', '返回登录', '/account/login'],
]) {
  test(`${path} 缺少任一参数时只显示原因和恢复入口`, async ({ page }) => {
    for (const partial of [`token=${token}`, `email=${email}`, `email=${email}&token=%20`, `email=invalid!&token=${token}`, `email=${email}&token=invalid!`]) {
      await page.goto(`/account/${path}?${partial}`)
      await expect(page.getByText('链接不完整或无效')).toBeVisible()
      await expect(page.locator('form')).toHaveCount(0)
      await expect(page.getByRole('link', { name: action })).toHaveAttribute('href', target)
    }
    await page.getByRole('link', { name: action }).click()
    await expect(page).toHaveURL(target)
  })
}

test('邮件确认地址中的原始加号保留为编码字符', async ({ page }) => {
  const address = 'aa~@example.com'
  const encoded = btoa(address)
  expect(encoded).toContain('+')
  await page.goto(`/account/verify?token=${token}&email=${encoded}`)
  await expect(page.getByText(address, { exact: false })).toBeVisible()
})

for (const [path, endpoint, button, target] of [
  ['verify', 'verify', '验证账户', '/account/login'],
  ['confirm', 'mailchangeconfirm', '确认邮箱', '/'],
]) {
  test(`${path} 损坏的邮箱编码不崩溃，正常链接保留原始参数、失败恢复和成功跳转`, async ({ page }) => {
    const requests: unknown[] = []
    await page.route(`**/api/account/${endpoint}`, (route) => {
      requests.push(route.request().postDataJSON())
      return route.fulfill({ status: requests.length === 1 ? 400 : 200, json: {} })
    })
    await page.goto(`/account/${path}?token=${token}&email=not%21base64`)
    await expect(page.getByText('链接不完整或无效')).toBeVisible()
    await page.goto(`/account/${path}?${query}`)
    await expect(page.getByText(user.email, { exact: false })).toBeVisible()
    const submit = page.getByRole('button', { name: button })
    await submit.click()
    await expect(page.getByRole('link', { name: '返回登录' })).toHaveAttribute('href', '/account/login')
    await submit.click()
    await expect(page).toHaveURL(target)
    expect(requests).toEqual([{ token, email }, { token, email }])
  })
}

for (const path of ['register', 'reset']) {
  test(`${path} 确认密码失焦或提交才报错，纠正即时解除，且只提交一致的密码`, async ({ page }) => {
    const requests: unknown[] = []
    const reset = path === 'reset'
    await page.route(`**/api/account/${reset ? 'passwordreset' : 'register'}`, (route) => {
      requests.push(route.request().postDataJSON())
      return route.fulfill({ status: 400, json: { title: '模拟提交失败' } })
    })
    await page.goto(`/account/${path}${reset ? `?${query}` : ''}`)
    if (!reset) {
      await page.getByLabel(/^邮箱/).fill(user.email)
      await page.getByLabel(/^用户名/).fill(user.userName)
    }
    const password = page.getByLabel(/^密码/)
    const confirmation = page.getByLabel(/^确认密码/)
    const message = '两次输入的密码不一致'
    await password.fill('Example123!')
    await expect(confirmation).not.toHaveAttribute('data-invalid', 'true')
    await confirmation.fill('Example123')
    await expect(page.getByText(message)).toHaveCount(0)
    if (reset) await confirmation.press('Enter')
    else await confirmation.blur()
    await expect(confirmation).toHaveAccessibleDescription(message)
    await expect(confirmation).toHaveAttribute('aria-invalid', 'true')
    await expect(confirmation).toHaveAttribute('data-invalid', 'true')
    await confirmation.fill('Example123!')
    await expect(confirmation).not.toHaveAttribute('data-invalid', 'true')
    await expect(page.getByText(message)).toHaveCount(0)
    expect(requests).toHaveLength(0)
    await page.getByRole('button', { name: reset ? '重置密码' : '注册', exact: true }).click()
    await expect(page.getByText('模拟提交失败')).toBeVisible()
    expect(requests).toEqual([reset
      ? { rToken: token, email, password: 'Example123!' }
      : { email: user.email, userName: user.userName, password: 'Example123!' }])
    if (reset) await expect(page.getByRole('link', { name: '重新申请重置密码' })).toHaveAttribute('href', '/account/recovery')
  })
}
