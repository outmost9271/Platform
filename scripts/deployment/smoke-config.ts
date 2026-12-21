import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

export const smokeScopes = ['all', 'customers', 'service-tickets'] as const
export type SmokeScope = (typeof smokeScopes)[number]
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
  if (!smokeScopes.includes(scope)) throw new Error('未知冒烟范围。')
  return { baseUrl: url.origin, username, password, scope }
}
