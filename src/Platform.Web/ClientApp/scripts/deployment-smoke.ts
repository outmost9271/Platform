import type { Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { smokeConfig, type SmokeConfig, type SmokeScope } from '../../../../scripts/deployment/smoke-config.ts'

export const smokePages = [
  { scope: 'customers', path: '/customers', api: '/api/customers', heading: '往来单位', tab: '客户' },
  { scope: 'all', path: '/channels', api: '/api/channels', heading: '往来单位', tab: '渠道' },
  { scope: 'all', path: '/suppliers', api: '/api/suppliers', heading: '往来单位', tab: '供应商' },
  {
    scope: 'service-tickets',
    path: '/reports?section=service-tickets',
    api: '/api/service-tickets',
    heading: '服务工单',
  },
  { scope: 'all', path: '/admin/users', api: '/api/admin/users', heading: '用户管理' },
  { scope: 'all', path: '/projects', api: '/api/sales-projects', heading: '项目管理', tab: '项目管理' },
  { scope: 'all', path: '/projects/approvals', api: '/api/sales-projects/approvals', heading: '项目管理', tab: '报价审批' },
] as const

export async function deploymentSmoke(config: SmokeConfig, output: string) {
  const clean = (value: string) => value.split(config.password).join('[REDACTED]')
  mkdirSync(output, { recursive: true, mode: 0o700 })
  const errors: string[] = []
  const checked: string[] = []
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch({ headless: true })
  let page: Page | undefined
  let phase = 'login'
  let expectedMissingPath: string | undefined
  try {
    const context = await browser.newContext({
      baseURL: config.baseUrl,
      locale: 'zh-CN',
      viewport: { width: 1440, height: 900 },
    })
    page = await context.newPage()
    page.setDefaultTimeout(15_000)
    page.on('pageerror', (error) => errors.push(clean(error.message)))
    page.on('response', (response) => {
      const url = new URL(response.url())
      if (
        phase !== 'login' &&
        url.origin === config.baseUrl &&
        url.pathname.startsWith('/api/') &&
        response.status() >= 400
        && !(url.pathname === expectedMissingPath && response.status() === 404 && response.request().method() === 'GET')
      )
        errors.push(`HTTP ${response.status()} ${url.pathname}`)
    })
    await page.goto('/account/login')
    await page.waitForLoadState('networkidle')
    await page.getByLabel('用户名或邮箱').fill(config.username)
    await page.locator('#your-password').fill(config.password)
    const [login] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.toLowerCase() === '/api/account/login' &&
          response.request().method() === 'POST'
      ),
      page.getByRole('button', { name: '登录', exact: true }).click(),
    ])
    if (login.status() !== 200) throw new Error(`登录接口HTTP ${login.status()}`)
    await page.waitForURL((url) => !url.pathname.startsWith('/account/login'))
    const profile = await context.request.get('/api/Account/Profile')
    if (profile.status() !== 200 || !(await profile.json()).userId) throw new Error('登录后的身份接口验证失败。')
    checked.push('administrator-login')
    console.log('测试管理员实际登录和身份接口通过')
    phase = 'pages'
    if (config.scope === 'all' || config.scope === 'service-tickets') {
      const api = '/api/product-lines'
      const response = await context.request.get(api)
      if (response.status() !== 200 || !Array.isArray((await response.json()).items))
        throw new Error(`产品线读取接口异常：HTTP ${response.status()} ${api}`)
      checked.push(api)
      console.log(`读取接口通过：${api}`)
    }
    for (const item of smokePages.filter((item) => config.scope === 'all' || item.scope === config.scope)) {
      const api = await context.request.get(item.api)
      if (api.status() !== 200) throw new Error(`HTTP ${api.status()} ${item.api}`)
      const body = await api.json()
      if (!Array.isArray(body.items ?? body.data) && !Array.isArray(body))
        throw new Error(`接口响应结构异常：${item.api}`)
      await page.goto(item.path)
      await page.getByRole('heading', { name: item.heading, exact: true }).first().waitFor()
      if ('tab' in item) await page.getByRole('tab', { name: item.tab, exact: true, selected: true }).waitFor()
      if (item.path === '/projects') await page.getByRole('button', { name: '项目列表', exact: true }).waitFor()
      await page.waitForLoadState('networkidle')
      if (errors.length) throw new Error(errors.join('; '))
      checked.push(item.path)
      console.log(`页面与读取接口通过：${item.path}`)
      if (item.api === '/api/service-tickets') {
        await page.getByRole('button', { name: '产品线管理', exact: true }).click()
        const catalog = page.getByRole('dialog', { name: '产品线管理' })
        await catalog.getByRole('button', { name: '新增产品线', exact: true }).and(catalog.locator(':enabled')).waitFor()
        await catalog.getByRole('button', { name: '关闭产品线窗口', exact: true }).click()
        await catalog.waitFor({ state: 'hidden' })
        checked.push('product-lines-dialog')
        console.log('产品线管理弹窗及列表读取通过')
        if (body.pageSize !== 30 || !/^\d{4}-\d{2}-\d{2}$/.test(body.businessToday) || typeof body.requestToken !== 'string')
          throw new Error('工单列表读模型异常。')
        const ticket = body.items[0] as { id: string; customerName: string } | undefined
        const id = ticket?.id ?? '00000000-0000-4000-8000-000000000001'
        const detailApi = `${item.api}/${id}`
        const detailPath = `/reports/service-tickets/${id}`
        const response = await context.request.get(detailApi)
        if (ticket) {
          if (response.status() !== 200 || (await response.json()).ticket?.id !== id || !response.headers().etag)
            throw new Error('工单详情读模型或版本响应异常。')
        } else {
          if (response.status() !== 404 || (await response.json()).code !== 'ticket_not_found') throw new Error('空库工单详情缺失契约异常。')
          expectedMissingPath = detailApi
        }
        await page.goto(detailPath)
        if (ticket) await page.getByRole('heading', { name: ticket.customerName, exact: true }).first().waitFor()
        else await page.getByText('该工单不存在或已被删除。', { exact: true }).waitFor()
        await page.getByRole('link', { name: /返回工单列表/ }).waitFor()
        await page.waitForLoadState('networkidle')
        expectedMissingPath = undefined
        if (errors.length) throw new Error(errors.join('; '))
        checked.push(ticket ? '/reports/service-tickets/:ticketId' : '/reports/service-tickets/:ticketId (missing)')
        console.log('工单详情深链接及读取契约通过')
      }
    }
    writeFileSync(
      resolve(output, 'smoke-summary.json'),
      JSON.stringify({ passed: true, baseUrl: config.baseUrl, scope: config.scope, checked }, null, 2),
      { mode: 0o600 }
    )
  } catch (error) {
    // Never persist authentication traces, storage state, request bodies or password values.
    const message = clean(
      phase === 'login'
        ? `管理员登录失败；${error instanceof Error && /^登录接口HTTP \d+$/.test(error.message) ? error.message : '检查账号、口令及登录页面。'}`
        : error instanceof Error
          ? error.message
          : String(error)
    )
    if (page)
      await page
        .screenshot({ path: resolve(output, 'smoke-failed.png'), mask: [page.locator('input[type="password"]')] })
        .catch(() => {})
    writeFileSync(
      resolve(output, 'smoke-summary.json'),
      JSON.stringify({ passed: false, baseUrl: config.baseUrl, scope: config.scope, checked, error: message }, null, 2),
      { mode: 0o600 }
    )
    throw new Error(message)
  } finally {
    await browser.close()
  }
}

async function main() {
  const args = process.argv.slice(2)
  const index = args.indexOf('--scope')
  const scope = (index >= 0 ? args[index + 1] : 'all') as SmokeScope
  const config = smokeConfig(process.env, scope)
  if (args.includes('--check-config')) {
    console.log('冒烟配置检查通过，未连接站点。')
    return
  }
  if (args.includes('--check-browser')) {
    const { chromium } = await import('@playwright/test')
    const browser = await chromium.launch({ headless: true })
    await browser.close()
    console.log('浏览器环境检查通过，未连接站点。')
    return
  }
  const output = process.env.VERIFY_ARTIFACT_DIR ?? resolve('test-results/deployment-smoke')
  await deploymentSmoke(config, output)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
