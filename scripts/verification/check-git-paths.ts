import { execFileSync } from 'node:child_process'
import { repositoryRoot } from '../lib/check-toolchain.ts'

function validPath(path: string) {
  return path.split('/').every((part, index, parts) => {
    if (/^[A-Za-z0-9._-]+$/.test(part)) return true
    if (!path.startsWith('src/Platform.Web/ClientApp/src/pages/')) return false
    return index === parts.length - 1
      ? /^\[(?:\.\.\.)?[A-Za-z_]\w*\]\.tsx$/.test(part)
      : /^\[[A-Za-z_]\w*\]$/.test(part)
  })
}

const paths = execFileSync('git', ['ls-files', '--cached', '-z'], {
  cwd: repositoryRoot,
  encoding: 'utf8',
  maxBuffer: Infinity,
}).split('\0').filter(Boolean)
if (!paths.length) throw new Error('Git 索引中没有可检查的路径。')

const invalid = paths.filter((path) => !validPath(path))
if (invalid.length) {
  console.error('以下 Git 路径不合规：除客户端动态路由外，每段仅允许英文字母、数字、下划线、连字符和点。请改名后重新暂存：')
  for (const path of invalid) console.error(JSON.stringify(path))
  process.exitCode = 1
} else {
  console.log(`Git 路径检查通过：${paths.length} 条。`)
}
