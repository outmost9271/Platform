import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const build = fileURLToPath(new URL('../build/', import.meta.url))
const index = readFileSync(join(build, 'index.html'), 'utf8')
const showcase = readFileSync(join(build, 'ui-showcase.html'), 'utf8')
const resources = [...showcase.matchAll(/\b(?:src|href)="\/(showcase-assets\/[^"/]+)"/g)].map((match) => match[1])

if (!resources.some((path) => path.endsWith('.js')) || !resources.some((path) => path.endsWith('.css')))
  throw new Error('展示页缺少独立脚本或样式入口。')

for (const path of [...resources, 'licenses/Lexend-OFL.txt']) {
  if (!existsSync(join(build, path))) throw new Error(`展示页发布产物缺失：${path}`)
}

if (!/<link\b(?=[^>]*\brel="icon")(?=[^>]*\bhref="data:)/.test(showcase))
  throw new Error('独立展示页应内联图标，避免浏览器向站点根目录请求 favicon.ico。')
if (index.includes('/showcase-assets/')) throw new Error('业务首页不应加载展示页资源。')

console.log('展示页发布检查通过：同站点入口、独立资源和字体许可齐全。')
