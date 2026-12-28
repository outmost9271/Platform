import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { smokeConfig } from './smoke-config.ts'

// Explicit HTTP-only mode for hosts whose browser verification runs remotely.
// This is not a browser test; its report keeps that distinction visible.
export async function apiSmoke() {
  const config = smokeConfig(process.env, 'all')
  const output = process.env.VERIFY_ARTIFACT_DIR ?? resolve('test-results/deployment-api-smoke')
  mkdirSync(output, { recursive: true, mode: 0o700 })
  const checked: string[] = []
  let cookie = ''
  try {
    const login = await fetch(`${config.baseUrl}/api/Account/LogIn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName: config.username, password: config.password }),
      signal: AbortSignal.timeout(20000),
      redirect: 'error',
    })
    if (login.status !== 200) throw new Error(`管理员登录接口 HTTP ${login.status}`)
    cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ')
    if (!cookie) throw new Error('登录接口未返回会话')
    for (const path of [
      '/api/Account/Profile',
      '/api/customers',
      '/api/channels',
      '/api/suppliers',
      '/api/product-lines',
      '/api/service-tickets',
      '/api/sales-projects/metadata',
      '/api/sales-projects',
    ]) {
      const response = await fetch(config.baseUrl + path, {
        headers: { Cookie: cookie },
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
      })
      if (response.status !== 200) throw new Error(`读取接口 HTTP ${response.status} ${path}`)
      const data = (await response.json()) as { userId?: string; items?: unknown }
      if (path === '/api/Account/Profile' && !data.userId) throw new Error('登录身份验证失败')
      if (path === '/api/channels' && !Array.isArray(data.items)) throw new Error('渠道列表结构异常')
      if (path === '/api/suppliers' && !Array.isArray(data.items)) throw new Error('供应商列表结构异常')
      if (path === '/api/sales-projects' && !Array.isArray(data.items)) throw new Error('项目列表结构异常')
      checked.push(path)
    }
    writeFileSync(
      resolve(output, 'smoke-summary.json'),
      JSON.stringify(
        { passed: true, mode: 'api-only', browserVerified: false, baseUrl: config.baseUrl, checked },
        null,
        2
      ),
      { mode: 0o600 }
    )
    console.log('实际管理员登录与业务读取接口通过；浏览器页面须另行验收。')
  } catch (error) {
    const message = (error instanceof Error ? error.message : '接口冒烟失败').split(config.password).join('[REDACTED]')
    writeFileSync(
      resolve(output, 'smoke-summary.json'),
      JSON.stringify({ passed: false, mode: 'api-only', browserVerified: false, checked, error: message }, null, 2),
      { mode: 0o600 }
    )
    throw new Error(message)
  } finally {
    cookie = ''
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  apiSmoke().catch((error) => {
    console.error(error instanceof Error ? error.message : '接口冒烟失败')
    process.exitCode = 1
  })
}
