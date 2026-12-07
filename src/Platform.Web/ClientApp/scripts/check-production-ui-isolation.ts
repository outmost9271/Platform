import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const build = fileURLToPath(new URL('../build/', import.meta.url))
if (!existsSync(join(build, 'index.html'))) throw new Error('请先构建正常应用，再检查展示页隔离。')
const failures: string[] = []
function inspect(directory: string) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) inspect(file)
    else if (entry.name === 'ui-showcase.html' || entry.name.startsWith('ui-showcase-')) failures.push(file)
    else if (
      /\.(?:js|css|html)$/.test(entry.name) &&
      /showcase-navigation|YIIXCRM 组件设计展示|ui-showcase\.html/.test(readFileSync(file, 'utf8'))
    )
      failures.push(file)
  }
}
inspect(build)
if (failures.length) throw new Error(`正常应用混入展示页：${failures.join(', ')}`)
console.log('生产构建隔离检查通过：不包含独立展示入口和专用页面代码。')
