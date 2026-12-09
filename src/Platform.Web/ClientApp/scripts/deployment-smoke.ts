import type { Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

export type SmokeScope = 'all' | 'customers' | 'service-tickets' | 'reports'
export interface SmokeConfig {
  baseUrl: string
  username: string
  password: string
  scope: SmokeScope
}
export function smokeConfig(env: NodeJS.ProcessEnv, scope: SmokeScope): SmokeConfig {
  const file = env.PLATFORM_SMOKE_ENV_FILE
  const values = file && existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  const base = env.SMOKE_BASE_URL ?? values.SMOKE_BASE_URL
  const password = env.PLATFORM_TEST_ADMIN_PASSWORD ?? values.PLATFORM_TEST_ADMIN_PASSWORD
  const username = env.PLATFORM_TEST_ADMIN_USERNAME ?? values.PLATFORM_TEST_ADMIN_USERNAME
  if (!base || !password || !username)
    throw new Error('冒烟检查需要显式配置站点地址、测试管理员用户名和口令；使用环境变量或仓库外smoke.env配置。')
  const url = new URL(base)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== '/' && url.pathname !== '')
  )
    throw new Error('SMOKE_BASE_URL应为不含凭据、查询和子路径的站点根地址。')
  if (!['all', 'customers', 'service-tickets', 'reports'].includes(scope)) throw new Error('未知冒烟范围。')
  return { baseUrl: url.origin, username, password, scope }
}
export const smokePages = [
  { scope: 'customers', path: '/customers', api: '/api/customers', heading: '客户' },
  { scope: 'service-tickets', path: '/product-lines', api: '/api/product-lines', heading: '产品线管理' },
  {
    scope: 'service-tickets',
    path: '/reports?section=service-tickets',
    api: '/api/service-tickets',
    heading: '服务工单',
  },
  { scope: 'reports', path: '/reports', api: '/api/reports', heading: /^(日报|周报|日报与周报)$/ },
  { scope: 'all', path: '/admin/users', api: '/api/admin/users', heading: '用户管理' },
  { scope: 'all', path: '/projects', api: '/api/sales-projects', heading: '全部项目' },
  { scope: 'all', path: '/projects/leads', api: '/api/sales-projects/leads', heading: '线索池' },
  { scope: 'all', path: '/projects/approvals', api: '/api/sales-projects/approvals', heading: '报价审批' },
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
    for (const item of smokePages.filter((item) => config.scope === 'all' || item.scope === config.scope)) {
      const api = await context.request.get(item.api)
      if (api.status() !== 200) throw new Error(`HTTP ${api.status()} ${item.api}`)
      const body = await api.json()
      if (item.api !== '/api/reports' && !Array.isArray(body.items ?? body.data) && !Array.isArray(body))
        throw new Error(`接口响应结构异常：${item.api}`)
      await page.goto(item.path)
      await page.getByRole('heading', { name: item.heading, exact: true }).first().waitFor()
      await page.waitForLoadState('networkidle')
      if (errors.length) throw new Error(errors.join('; '))
      checked.push(item.path)
      console.log(`页面与读取接口通过：${item.path}`)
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
