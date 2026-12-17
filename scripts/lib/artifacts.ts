import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

export function sourceIdentity(root: string) {
  const commit = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' })
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
    cwd: root,
    encoding: 'utf8',
  })
  if (commit.status !== 0 || status.status !== 0) throw new Error('读取代码版本身份失败。')
  return { commit: commit.stdout.trim(), dirty: status.stdout.length > 0 }
}

export function redactOutput(text: string, env: NodeJS.ProcessEnv) {
  let result = stripVTControlCharacters(text)
  const values = Object.entries(env)
    .filter(([name, value]) => /password|token|secret|key/i.test(name) && value && value.length >= 4)
    .map(([, value]) => value!)
    .sort((a, b) => b.length - a.length)
  for (const value of values) result = result.split(value).join('[REDACTED]')
  return result
}

export function redactSummary(value: unknown, env: NodeJS.ProcessEnv): unknown {
  if (typeof value === 'string') return redactOutput(value, env)
  if (Array.isArray(value)) return value.map((item) => redactSummary(item, env))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactSummary(item, env)]))
  return value
}

export function writeRecord(path: string, record: unknown) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(`${path}.tmp`, JSON.stringify(record, null, 2), { mode: 0o600 })
  chmodSync(`${path}.tmp`, 0o600)
  renameSync(`${path}.tmp`, path)
}
