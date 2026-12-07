import { fileURLToPath } from 'node:url'
import { auditUiBoundaries, repeatedUiStyles } from './ui-boundary-rules.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const diagnostics = auditUiBoundaries(root)
for (const advisory of repeatedUiStyles(root)) console.warn(`[样式提示] ${advisory}`)
for (const item of diagnostics) console.error(`[${item.rule}] ${item.file}: ${item.message}`)
console.log(`UI边界与共享入口检查：${diagnostics.length === 0 ? '通过' : `${diagnostics.length}项问题`}`)
process.exitCode = diagnostics.length ? 1 : 0
