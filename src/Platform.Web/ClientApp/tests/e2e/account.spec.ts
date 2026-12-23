import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'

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

test('login-navigation', { tag: '@登录页不提供注册入口，找回密码和返回登录保留链接语义' }, async ({ page }) => {
  await page.goto('/account/login')
  const recovery = page.getByRole('link', { name: '忘记密码？' })
  await expect(recovery).toHaveAttribute('href', '/account/recovery')
  await expect(page.locator('a[href*="/account/register"]')).toHaveCount(0)
  await expect(page.getByText('注册')).toHaveCount(0)
  await recovery.click()
  await expect(page.getByRole('link', { name: '返回登录' })).toHaveAttribute('href', '/account/login')
})

test('login-recheck', { tag: '@已有旧资料也须等登录后复核，失败只重试读取，不重发登录' }, async ({ page }) => {
  const check = Promise.withResolvers<void>()
  let logins = 0
  let checks = 0
  await page.route('**/api/account/login', (route) => {
    logins++
    return route.fulfill({ status: 200 })
  })
  await page.route('**/api/account/profile', async (route) => {
    if (!logins) return route.fulfill({ json: { ...user, userId: 'previous' } })
    if (++checks === 1) {
      await check.promise
      return route.fulfill({ status: 503, json: {} })
    }
    return route.fulfill({ json: user })
  })
  const previous = page.waitForResponse('**/api/account/profile')
  await page.goto('/account/login?from=/account/profile')
  await previous
  await page.getByLabel(/^用户名或邮箱/).fill(user.userName)
  await page.locator('#your-password').fill('Example123!')
  const login = page.getByRole('button', { name: '登录', exact: true })
  await login.click()
  try {
    await expect.poll(() => checks).toBe(1)
    await expect(login).toBeDisabled()
    await expect(page.getByText('登录成功')).toHaveCount(0)
  } finally {
    check.resolve()
  }
  await expect(page.getByText(/无法确认登录状态/)).toBeVisible()
  await expect(page).toHaveURL(/\/account\/login\?/)
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page).toHaveURL('/account/profile')
  await expect(page.getByLabel('用户名', { exact: true })).toHaveValue(user.userName)
  expect(logins).toBe(1)
})

test('change-password', { tag: '@改密各关闭入口均清空，在途防重，失败可重试，成功等待退出再去登录' }, async ({ page }) => {
  const change = Promise.withResolvers<void>()
  const logout = Promise.withResolvers<void>()
  let changes = 0
  let logouts = 0
  await page.route('**/api/account/changepassword', async (route) => {
    if (++changes === 1) {
      await change.promise
      return route.fulfill({ status: 400, json: { title: '模拟改密失败' } })
    }
    return route.fulfill({ status: 200 })
  })
  await page.route('**/api/account/logout', async (route) => {
    logouts++
    await logout.promise
    return route.fulfill({ status: 200 })
  })
  await page.goto('/account/profile')
  const open = page.getByRole('button', { name: '更改密码' })
  const dialog = page.getByRole('dialog', { name: '更改密码' })
  const fields = [/^原密码/, /^密码/, /^确认密码/].map((label) => dialog.getByLabel(label))
  for (const close of ['取消', '关闭窗口', 'Escape', '提交']) {
    await open.click()
    for (const field of fields) {
      await expect(field).toHaveValue('')
      await field.fill('Example123!')
    }
    if (close === '提交') break
    if (close === 'Escape') await page.keyboard.press('Escape')
    else await dialog.getByRole('button', { name: close }).click()
    await expect(dialog).toBeHidden()
  }
  const submit = dialog.getByRole('button', { name: '确认修改', includeHidden: true })
  await submit.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  try {
    await expect.poll(() => changes).toBe(1)
    await expect(submit).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  } finally {
    change.resolve()
  }
  await expect(page.getByText('模拟改密失败')).toBeVisible()
  for (const field of fields) await expect(field).not.toHaveValue('')
  await submit.click()
  try {
    await expect.poll(() => logouts).toBe(1)
    await expect(page).toHaveURL('/account/profile')
    expect(changes).toBe(2)
  } finally {
    logout.resolve()
  }
  await expect(page).toHaveURL('/account/login')
})

test('login-config', { tag: '@登录配置未确认时不能提交；读取失败可重试且保留输入' }, async ({ page }) => {
  const first = Promise.withResolvers<void>()
  let reads = 0
  let writes = 0
  await page.route('**/api/config', async (route) => {
    if (++reads === 1) {
      await first.promise
      return route.fulfill({ status: 503, json: {} })
    }
    return route.fulfill({ json: { title: 'YIIXCRM', apiPublicKey: null } })
  })
  await page.route('**/api/account/login', (route) => {
    writes++
    return route.fulfill({ status: 400, json: {} })
  })
  await page.goto('/account/login')
  const login = page.getByRole('button', { name: '登录', exact: true })
  const username = page.getByLabel(/^用户名或邮箱/)
  try {
    await username.fill(user.userName)
    await page.locator('#your-password').fill('Example123!')
    await expect(login).toBeDisabled()
    await page.locator('form').dispatchEvent('submit')
  } finally {
    first.resolve()
  }
  await expect(page.getByText('无法加载账号配置。')).toBeVisible()
  await expect(login).toBeDisabled()
  await page.getByRole('button', { name: '重试' }).click()
  await expect(login).toBeEnabled()
  await expect(username).toHaveValue(user.userName)
  expect(writes).toBe(0)
})

test('captcha-retry', { tag: '@验证码配置未知、错误或挑战未就绪均不可提交，重试成功后消费一次即更新' }, async ({ page }) => {
  const config = Promise.withResolvers<void>()
  const challenge = Promise.withResolvers<void>()
  let configs = 0
  let challenges = 0
  let sends = 0
  await page.route('**/api/captcha', async (route) => {
    if (++configs === 1) {
      await config.promise
      return route.fulfill({ status: 503, json: {} })
    }
    return route.fulfill({ json: { type: 'HashPow' } })
  })
  await page.route('**/api/captcha/powchallenge', async (route) => {
    const id = String(++challenges)
    if (challenges === 1) {
      await challenge.promise
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: { id, challenge: '0123456789abcdef', difficulty: 1 } })
  })
  await page.route('**/api/account/recovery', (route) => {
    sends++
    return route.fulfill({ status: 200 })
  })
  await page.goto('/account/recovery')
  const submit = page.getByRole('button', { name: '发送重置邮件' })
  const retry = page.getByRole('button', { name: '重试' })
  try {
    await page.getByLabel(/^邮箱/).fill(user.email)
    await expect(submit).toBeDisabled()
  } finally {
    config.resolve()
  }
  try {
    await retry.click()
    await expect(page.getByText(/计算中/)).toBeVisible()
    await expect(submit).toBeDisabled()
    await expect.poll(() => challenges).toBe(1)
    expect(sends).toBe(0)
  } finally {
    challenge.resolve()
  }
  await retry.click()
  await expect(submit).toBeEnabled()
  await submit.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  await expect.poll(() => challenges).toBe(3)
  await expect(submit).toBeEnabled()
  expect(sends).toBe(1)
})

test('avatar-upload', { tag: '@头像上传期间不能换图或退出，失败保留同一预览，成功退场释放地址' }, async ({ page }) => {
  const first = Promise.withResolvers<void>()
  let uploads = 0
  await page.route('**/api/account/avatar', async (route) => {
    if (++uploads === 1) {
      await first.promise
      return route.fulfill({ status: 400, json: { title: '模拟头像上传失败' } })
    }
    return route.fulfill({ json: '/avatar.png' })
  })
  await page.goto('/account/profile')
  const open = page.getByRole('main').getByRole('button', { name: '保存头像' })
  await open.click()
  const dialog = page.getByRole('dialog', { name: '保存头像' })
  const input = dialog.locator('input[type="file"]')
  await input.setInputFiles({
    name: 'test.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/6X/e1sAAAAASUVORK5CYII=', 'base64'),
  })
  const image = dialog.getByAltText('avatar')
  await expect(image).toHaveAttribute('src', /^blob:/)
  const preview = (await image.getAttribute('src'))!
  const save = dialog.getByRole('button', { name: '保存头像' })
  await save.click()
  try {
    await expect(dialog).toHaveAttribute('aria-busy', 'true')
    await page.keyboard.press('Escape')
    await expect(image).toHaveAttribute('src', preview)
    await expect(dialog.locator('[inert] input[type="file"]')).toHaveCount(1)
  } finally {
    first.resolve()
  }
  await expect(page.getByText('模拟头像上传失败')).toBeVisible()
  await expect(image).toHaveAttribute('src', preview)
  await save.click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => page.evaluate((url) => fetch(url).then(() => true, () => false), preview)).toBe(false)
  await open.click()
  await expect(dialog).toBeVisible()
  await expect(image).toHaveCount(0)
  expect(uploads).toBe(2)
})

for (const [id, action] of [['rename', '重命名'], ['remove', '移除']]) {
  test(`passkey-${id}`, { tag: `@通行密钥${action}成功后复核失败不复活旧项，重试只读列表` }, async ({ page }) => {
    let reads = 0
    let writes = 0
    const key = { credentialId: 'device', name: '旧设备', createdAt: 1700000000000 }
    await page.route('**/api/passkey/token', (route) => route.fulfill({ json: { token: 'test' } }))
    await page.route('**/api/passkey/device', (route) => {
      writes++
      return route.fulfill({ status: 200 })
    })
    await page.route('**/api/passkey', (route) => {
      if (++reads === 1) return route.fulfill({ json: [key] })
      if (reads === 2) return route.fulfill({ status: 503, json: {} })
      return route.fulfill({ json: action === '移除' ? [] : [{ ...key, name: '新设备' }] })
    })
    await page.goto('/account/profile')
    await page.getByRole('button', { name: '通行密钥', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: /旧设备/ }).click()
    await page.getByRole('dialog', { name: '旧设备' }).getByRole('button', { name: action, exact: true }).click()
    if (action === '重命名') await dialog.getByLabel(/^通行密钥名称/).fill('新设备')
    await dialog.getByRole('button', { name: action === '移除' ? action : '确认', exact: true }).click()
    await expect(dialog.getByText(/无法加载通行密钥/)).toBeVisible()
    await expect(dialog.getByText('旧设备')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '添加通行密钥' })).toBeDisabled()
    await dialog.getByRole('button', { name: '重试' }).click()
    await expect.poll(() => reads).toBe(3)
    await expect(dialog.getByText(/无法加载通行密钥/)).toHaveCount(0)
    if (action === '重命名') await expect(dialog.getByText('新设备')).toBeVisible()
    await expect(dialog.getByText('旧设备')).toHaveCount(0)
    expect(writes).toBe(1)
  })
}

test('profile-workspace', { tag: '@个人资料读取前后共用一个工作区标题，表单限宽并与标题左对齐' }, async ({ page }) => {
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/account/profile', async (route) => {
    await gate.promise
    await route.fulfill({ json: user })
  })
  await page.goto('/account/profile')
  const main = page.getByRole('main')
  const title = main.getByRole('heading', { level: 1 })
  const form = main.locator('form')
  try {
    await expect(title).toHaveText('个人资料')
    await expect(main.locator('[aria-busy="true"]')).toBeVisible()
    await expect(form).toHaveCount(0)
  } finally {
    gate.resolve()
  }
  await expect(form).toBeVisible()
  await expect(title).toHaveText('个人资料')
  await expect(main.getByRole('tablist')).toHaveCount(0)
  const security = main.getByRole('heading', { name: '账号安全', level: 2 })
  await expect(security).toBeVisible()
  const bounds = (await form.boundingBox())!
  expect((await security.boundingBox())!.x).toBeGreaterThan(bounds.x + bounds.width)
  expect(bounds.x).toBeCloseTo((await title.boundingBox())!.x, 0)
  expect(bounds.width).toBeLessThanOrEqual(600)
})

test('profile-save', { tag: '@资料连续保存、失败重试和缓存回显，邮箱验证不提交或覆盖草稿' }, async ({ page }) => {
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

test('profile-alignment', { tag: '@头像与用户名框居中，通行密钥长名称折行且操作只在详情弹窗内' }, async ({ page }) => {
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

  await page.setViewportSize({ width: desktopMinWidth, height: 740 })
  await main.getByRole('button', { name: '通行密钥', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '通行密钥', exact: true })
  await expect(dialog.getByText(names[0], { exact: true })).toBeVisible()
  await page.setViewportSize({ width: desktopMinWidth - 1, height: 740 })
  await expect(page.getByRole('heading', { name: '页面宽度不足' })).toBeVisible()
  await expect(dialog).toBeHidden()
  await page.setViewportSize({ width: desktopMinWidth, height: 740 })
  for (const [index, name] of names.entries()) {
    const label = dialog.getByText(name, { exact: true })
    await expect(label).toBeVisible()
    const lineHeight = await label.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight))
    if (index === 1) expect((await label.boundingBox())!.height).toBeGreaterThan(lineHeight)
    await expect(dialog.getByRole('button', { name: /重命名|移除/ })).toHaveCount(0)
    await label.click()
    const record = page.getByRole('dialog', { name, exact: true })
    for (const action of ['重命名', '移除']) {
      await expect(record.getByRole('button', { name: action, exact: true })).toBeVisible()
    }
    await page.keyboard.press('Escape')
    await expect(record).toBeHidden()
  }
})

test('builtin-locks', { tag: '@内置账号保存后只解除临时锁，身份和头像仍受保护' }, async ({ page }) => {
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

test.describe('english-profile', { tag: '@英文资料页' }, () => {
  test.use({ locale: 'en-US' })
  test('long-email', { tag: '@桌面资料页长邮箱完整换行，账号操作与保存分区且文字不截断' }, async ({ page }) => {
    const address = `${'a'.repeat(60)}@mail.example.invalid`
    await page.route('**/api/account/profile', (route) => route.fulfill({ json: { ...user, email: address } }))
    await page.setViewportSize({ width: desktopMinWidth, height: 640 })
    await page.goto('/account/profile')
    const main = page.getByRole('main')
    const value = main.getByText(address, { exact: true })
    await expect(value).toBeVisible()
    await expect(main.locator('form').getByRole('button', { name: 'Save Profile' })).toBeVisible()
    for (const width of [desktopMinWidth, 1440]) {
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

test('registration-scroll', { tag: '@矮窗口注册开启验证码并放大文字后，标志、首字段和提交均能滚动触达' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 390 })
  await page.route('**/api/captcha', (route) => route.fulfill({ json: { type: 'HashPow' } }))
  await page.route('**/api/captcha/powchallenge', (route) => route.fulfill({ status: 204 }))
  await page.goto('/account/register')
  await expect(page.getByText(/^验证码/)).toBeVisible()
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%' })
  const logo = page.getByRole('link', { name: 'YIIXCRM · 汇报', exact: true })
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
  test(`${path}-missing-params`, { tag: `@${path} 缺少任一参数时只显示原因和恢复入口` }, async ({ page }) => {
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

test('mail-confirmation', { tag: '@等待邮件不虚构地址，临时故障不提示链接无效，确认需登录时保留原始参数' }, async ({ page }) => {
  let attempts = 0
  await page.route('**/api/account/mailchangeconfirm', (route) =>
    route.fulfill({ status: ++attempts === 1 ? 503 : 401, json: {} }))
  await page.route('**/api/account/login', (route) => route.fulfill({ status: 200 }))
  await page.goto('/account/pending')
  await expect(page.getByRole('heading', { name: '请验证您的邮箱' })).toBeVisible()
  await expect(page.getByText('user@example.invalid')).toHaveCount(0)
  await page.goto(`/account/confirm?${query}`)
  const confirm = page.getByRole('button', { name: '确认邮箱' })
  await confirm.click()
  await expect(page.getByText('请稍后再试')).toBeVisible()
  await expect(page.getByText(/请从最新收到的邮件/)).toHaveCount(0)
  await confirm.click()
  await expect(page.getByText('请稍后再试')).toHaveCount(0)
  await page.getByRole('link', { name: '返回登录' }).click()
  await page.getByLabel(/^用户名或邮箱/).fill(user.userName)
  await page.locator('#your-password').fill('Example123!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(`/account/confirm?${query}`)
  expect(attempts).toBe(2)
})

test('theme-draft', { tag: '@个人主题跟随外部选择，但不覆盖尚未输入完整的颜色' }, async ({ page }) => {
  await page.goto('/account/profile')
  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '个人主题颜色' }).click()
  const input = page.getByRole('dialog').getByLabel('自定义颜色', { exact: true })
  const external = (value: string) => page.evaluate((newValue) => {
    const key = 'custom-theme'
    localStorage.setItem(key, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage }))
  }, value)
  await external('#6655CC')
  await expect(input).toHaveValue(/^#6655cc$/i)
  await input.fill('#12')
  await external('#778899')
  await expect(input).toHaveValue('#12')
  await input.fill('#123456')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('custom-theme'))).toBe('#123456')
  await external('#778899')
  await expect(input).toHaveValue('#778899')
})

test('mail-plus-sign', { tag: '@邮件确认链接按标准查询参数编码，正确还原含加号的邮箱' }, async ({ page }) => {
  const address = 'aa~+verify@example.com'
  const encoded = btoa(address)
  const params = new URLSearchParams({ token, email: encoded })
  expect(params.toString()).toContain('%2B')
  await page.goto(`/account/verify?${params}`)
  await expect(page.getByText(address, { exact: false })).toBeVisible()
})

for (const [path, endpoint, button, target] of [
  ['verify', 'verify', '验证账户', '/account/login'],
  ['confirm', 'mailchangeconfirm', '确认邮箱', '/reports'],
]) {
  test(`${path}-mail-encoding`, { tag: `@${path} 损坏的邮箱编码不崩溃，正常链接保留原始参数、失败恢复和成功跳转` }, async ({ page }) => {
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
  test(`${path}-confirm-password`, { tag: `@${path} 确认密码失焦或提交才报错，纠正即时解除，且只提交一致的密码` }, async ({ page }) => {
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
