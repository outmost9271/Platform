import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url))
export const clientRoot = resolve(repositoryRoot, 'src/Platform.Web/ClientApp')
export function toolchain() {
  const node = readFileSync(resolve(repositoryRoot, '.node-version'), 'utf8').trim()
  const { packageManager } = JSON.parse(readFileSync(resolve(clientRoot, 'package.json'), 'utf8')) as {
    packageManager: string
  }
  if (!/^\d+\.\d+\.\d+$/.test(node) || !/^pnpm@\d+\.\d+\.\d+$/.test(packageManager))
    throw new Error('工具版本必须明确锁定。')
  return { node, packageManager, pnpm: packageManager.slice('pnpm@'.length) }
}
export function assertNodeVersion(actual = process.versions.node, expected = toolchain().node) {
  if (actual !== expected)
    throw new Error(`Node.js版本应为${expected}，当前为${actual}；请使用仓库.node-version启用运行时。`)
}
export function assertToolchain() {
  assertNodeVersion()
  const result = spawnSync('pnpm', ['--version'], { cwd: clientRoot, encoding: 'utf8' })
  if (result.status !== 0 || result.stdout.trim() !== toolchain().pnpm)
    throw new Error('pnpm版本不匹配；请通过scripts/with-toolchain.sh执行。')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes('--node-only')) assertNodeVersion()
    else assertToolchain()
    console.log('工具版本检查通过')
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
