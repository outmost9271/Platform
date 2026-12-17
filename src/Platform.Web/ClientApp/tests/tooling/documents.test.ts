import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { auditDocuments, documentAnchors } from '../../scripts/check-documents'
import { verificationPlan } from '../../../../../scripts/verification/verification-plan'
import { parseVerificationArguments } from '../../../../../scripts/verification/verify'

const temporary: string[] = []
afterEach(() => temporary.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))
function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'platform-documents-'))
  temporary.push(root)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}
it('检查相对路径、引用式链接、图片与中文标题，忽略外部网址和代码块', () => {
  const root = fixture({
    'README.md':
      '[文档][doc]\n\n[doc]: docs/guide.md#中文标题\n\n![图](image.png)\n[外部](https://example.invalid)\n\n```md\n[示例](missing.md)\n```',
    'docs/guide.md': '# 中文标题\n[返回](../README.md)',
    'image.png': '',
  })
  expect(auditDocuments(root, ['README.md', 'docs/guide.md'])).toEqual([])
})
it('路径、锚点、无效编码和越界均报告来源，不将文件存在等同于锚点正确', () => {
  const root = fixture({
    'README.md': '[a](missing.md)\n[b](other.md#missing)\n[c](%ZZ)\n[d](../outside.md)',
    'other.md': '# 正确',
  })
  expect(auditDocuments(root, ['README.md'])).toHaveLength(4)
  expect(auditDocuments(root, ['README.md']).every((error) => error.startsWith('README.md:'))).toBe(true)
})
it('标题去除内联格式、生成重复后缀并识别显式HTML锚点', () => {
  expect([...documentAnchors('# **标题** `code`\n# **标题** `code`\n<a id="custom"></a>')]).toEqual([
    '标题-code',
    '标题-code-1',
    'custom',
  ])
})
it('文档目标先检查仓库路径，再安装锁定依赖并检查文档，不构建应用或启动容器', () => {
  const { options } = parseVerificationArguments(['docs'], {})
  expect(verificationPlan(options).map((step) => step.id)).toEqual(['toolchain', 'git-paths', 'dependencies', 'documents'])
})
