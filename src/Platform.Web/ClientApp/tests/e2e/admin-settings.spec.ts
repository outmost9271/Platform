import { expect, test, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/utils/breakpoints'
import { loginAdmin } from './helpers'

const configPath = '**/api/admin/config'
const logoPath = '**/api/admin/config/logo'

async function openSettings(page: Page) {
  await loginAdmin(page)
  let config = { globalConfig: { title: 'YIIXCRM', faviconHash: '' }, accountPolicy: { emailDomainList: '' } }
  const writes: string[] = []
  await page.route('**/api/config', (route) => route.fulfill({ json: { title: config.globalConfig.title } }))
  await page.route(configPath, (route) => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ json: config })
    writes.push(request.method())
    config = request.postDataJSON()
    return route.fulfill({ status: 200 })
  })
  await page.route(logoPath, (route) => {
    const method = route.request().method()
    writes.push(method)
    config.globalConfig.faviconHash = method === 'POST' ? 'uploaded' : ''
    return route.fulfill({ status: 200 })
  })
  await page.goto('/admin/settings')
  const name = page.getByLabel('平台名称', { exact: true })
  const domains = page.getByLabel('邮箱域名白名单', { exact: true })
  const logo = page.getByRole('button', { name: '平台 Logo', exact: true })
  const save = page.getByRole('button', { name: '保存更改', exact: true })
  const saved = page.getByRole('button', { name: '已保存', exact: true })
  await expect(name).toHaveValue('YIIXCRM')
  await name.fill('设置回归')
  await domains.fill('example.test')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'platform.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/6X/e1sAAAAASUVORK5CYII=', 'base64'),
  })
  await expect(logo).toContainText('platform.png')
  return { name, domains, logo, save, saved, writes }
}

test('设置读取前保留分组，不显示猜测的策略或开放保存', async ({ page }) => {
  await loginAdmin(page)
  const gate = Promise.withResolvers<void>()
  await page.route(configPath, async (route) => {
    await gate.promise
    await route.fulfill({ json: { globalConfig: { title: '实际平台' }, accountPolicy: { allowRegister: false } } })
  })
  await page.goto('/admin/settings')
  try {
    for (const name of ['平台设置', '账户策略']) await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(page.locator('main [aria-busy="true"]').first()).toBeVisible()
    await expect(page.getByRole('switch', { name: '允许新用户注册' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '保存更改' })).toHaveCount(0)
  } finally {
    gate.resolve()
  }
  await expect(page.getByLabel('平台名称', { exact: true })).toHaveValue('实际平台')
  await expect(page.getByRole('switch', { name: '允许新用户注册' })).not.toBeChecked()
  await expect(page.getByRole('button', { name: '保存更改' })).toBeEnabled()
})

test('设置说明换行时加密滑轨仍对齐页脚输入框，策略滑轨仍对齐各自标题', async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/admin/settings')
  const footer = page.getByRole('textbox', { name: '页脚附加信息' })
  const encryption = page.getByRole('switch', { name: '启用 API 数据加密' })
  await expect(encryption).toHaveAccessibleDescription(/加密部分敏感数据/)
  const checkAlignment = async () => {
    const track = page.locator('label').filter({ has: encryption }).locator('.mantine-Switch-track')
    const input = (await footer.boundingBox())!
    const slider = (await track.boundingBox())!
    expect(slider.y + slider.height / 2).toBeCloseTo(input.y + input.height / 2, 0)
    const centers: number[] = []
    for (const title of ['允许新用户注册', '需要邮箱验证', '注册后自动激活', '启用验证码']) {
      const text = page.getByText(title, { exact: true })
      const policy = page.locator('label').filter({ has: text })
      const { y, height } = (await policy.locator('.mantine-Switch-track').boundingBox())!
      const line = await text.evaluate((el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).lineHeight) / 2)
      expect(y + height / 2).toBeCloseTo(line, 0)
      centers.push(y + height / 2)
    }
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1)
  }
  await checkAlignment()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  for (const help of [/加密部分敏感数据/, /是否允许用户注册新账户/, /显示在网页底部的附加信息/]) {
    await page.getByText(help).evaluate((el) => { el.textContent = el.textContent!.repeat(4) })
  }
  await checkAlignment()
})

test('保存设置和上传标志期间始终锁定全部字段，全部成功后才显示已保存', async ({ page }) => {
  const { domains, logo, save, saved, writes } = await openSettings(page)
  const configGate = Promise.withResolvers<void>()
  const logoGate = Promise.withResolvers<void>()
  await page.route(configPath, async (route) => {
    if (route.request().method() === 'PUT') await configGate.promise
    await route.fallback()
  })
  await page.route(logoPath, async (route) => {
    await logoGate.promise
    await route.fallback()
  })
  const checkBusy = async () => {
    const saving = page.getByRole('button', { name: '保存中', exact: true })
    await expect(saving).toBeDisabled()
    await expect(saving).toHaveAttribute('aria-busy', 'true')
    await expect(saved).toHaveCount(0)
    const locked = page.locator('[inert][aria-busy="true"]')
    await expect(locked.getByLabel('平台名称', { exact: true })).toHaveValue('设置回归')
    await expect(locked.getByLabel('邮箱域名白名单', { exact: true })).toHaveValue('example.test')
    await expect(locked.locator('button[aria-label="重置"]')).toHaveCount(1)
    await expect(locked.locator('input[type="file"]')).toHaveCount(1)
  }
  try {
    const put = page.waitForRequest((request) => request.method() === 'PUT' && request.url().endsWith('/api/admin/config'))
    await save.click()
    expect((await put).postDataJSON()).toMatchObject({
      globalConfig: { title: '设置回归' },
      accountPolicy: { emailDomainList: 'example.test' },
    })
    await checkBusy()
    const upload = page.waitForRequest(logoPath)
    configGate.resolve()
    await upload
    await checkBusy()
  } finally {
    configGate.resolve()
    logoGate.resolve()
  }
  await expect(saved).toBeVisible()
  await expect(logo).toContainText('自定义 Logo')
  await expect(domains).toBeEditable()
  await domains.fill('changed.test')
  await expect(saved).toHaveCount(0)
  await save.click()
  await expect(saved).toBeVisible()
  expect(writes).toEqual(['PUT', 'POST', 'PUT'])
})

test('配置失败不上传标志，输入和文件可继续修改并重试', async ({ page }) => {
  const { name, domains, logo, save, saved, writes } = await openSettings(page)
  await page.route(configPath, (route) => route.fulfill({ status: 400, json: { title: '模拟配置错误' } }), { times: 1 })
  await save.click()
  await expect(page.getByRole('alert')).toContainText('设置保存失败')
  await expect(page.getByRole('alert')).toContainText('模拟配置错误')
  await expect(saved).toHaveCount(0)
  await expect(name).toHaveValue('设置回归')
  await expect(domains).toHaveValue('example.test')
  await expect(logo).toContainText('platform.png')
  expect(writes).toEqual([])
  await name.fill('修改后重试')
  await save.click()
  await expect(saved).toBeVisible()
  await expect(page).toHaveTitle('系统设置 - 修改后重试')
  expect(writes).toEqual(['PUT', 'POST'])
})

test('配置成功但标志失败时刷新已生效的设置，保留文件并只重试上传', async ({ page }) => {
  const { logo, save, saved, writes } = await openSettings(page)
  await page.route(logoPath, (route) => route.fulfill({ status: 400, json: { title: '模拟上传错误' } }), { times: 1 })
  await save.click()
  await expect(page.getByRole('alert')).toContainText('设置已生效，但平台标志上传失败')
  await expect(page.getByRole('alert')).toContainText('模拟上传错误')
  await expect(page).toHaveTitle('系统设置 - 设置回归')
  await expect(saved).toHaveCount(0)
  await expect(logo).toContainText('platform.png')
  const retry = page.waitForRequest(logoPath)
  await page.getByRole('button', { name: '重试上传标志' }).click()
  expect((await retry).postDataBuffer()?.toString()).toContain('platform.png')
  await expect(saved).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(logo).toContainText('自定义 Logo')
  expect(writes).toEqual(['PUT', 'POST'])
})

test('重置标志失败保留文件，重置成功也不丢弃或提交其他草稿', async ({ page }) => {
  const { name, domains, logo, save, saved, writes } = await openSettings(page)
  await page.route(logoPath, (route) => route.fulfill({ status: 400, json: { title: '模拟重置错误' } }), { times: 1 })
  const reset = page.getByRole('button', { name: '重置', exact: true })
  await reset.click()
  await expect(page.getByRole('alert')).toContainText('平台标志重置失败')
  await expect(logo).toContainText('platform.png')
  await reset.click()
  await expect(logo).toContainText('使用 YIIXCRM 图标')
  await expect(saved).toHaveCount(0)
  await expect(save).toBeEnabled()
  await expect(name).toHaveValue('设置回归')
  await expect(domains).toHaveValue('example.test')
  expect(writes).toEqual(['DELETE'])
})
