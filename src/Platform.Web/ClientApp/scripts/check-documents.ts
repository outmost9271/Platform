import { marked, type Token } from 'marked'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { repositoryRoot } from '../../../../scripts/lib/check-toolchain.ts'

function plain(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if ('tokens' in token && token.tokens) return plain(token.tokens)
      if (token.type === 'html') return token.text.replace(/<[^>]*>/g, '')
      return 'text' in token ? token.text : ''
    })
    .join('')
}
export function documentAnchors(text: string) {
  const anchors = new Set<string>()
  const counts = new Map<string, number>()
  marked.walkTokens(marked.lexer(text), (token) => {
    if (token.type === 'heading') {
      const slug = plain(token.tokens ?? marked.lexer(token.text))
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_\s-]/gu, '')
        .replace(/\s/g, '-')
      const count = counts.get(slug) ?? 0
      anchors.add(count ? `${slug}-${count}` : slug)
      counts.set(slug, count + 1)
    }
    if (token.type === 'html') {
      for (const match of token.text.matchAll(/\b(?:id|name)=["']([^"']+)["']/g)) anchors.add(match[1])
    }
  })
  return anchors
}
export function auditDocuments(root: string, files: string[]) {
  const errors: string[] = []
  const anchors = new Map<string, Set<string>>()
  for (const file of files) {
    const source = resolve(root, file)
    marked.walkTokens(marked.lexer(readFileSync(source, 'utf8')), (token) => {
      if (token.type !== 'link' && token.type !== 'image') return
      const href = token.href
      if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return
      try {
        const hash = href.indexOf('#')
        const path = decodeURIComponent((hash < 0 ? href : href.slice(0, hash)).split('?')[0])
        const anchor = hash < 0 ? '' : decodeURIComponent(href.slice(hash + 1))
        const target = path ? resolve(path.startsWith('/') ? root : dirname(source), path.replace(/^\//, '')) : source
        const fromRoot = relative(root, target)
        if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || !existsSync(target)) {
          errors.push(`${file}: 路径缺失或越出仓库：${href}`)
          return
        }
        if (anchor && target.endsWith('.md')) {
          if (!anchors.has(target)) anchors.set(target, documentAnchors(readFileSync(target, 'utf8')))
          if (!anchors.get(target)!.has(anchor)) errors.push(`${file}: 标题锚点缺失：${href}`)
        }
      } catch {
        errors.push(`${file}: 链接格式无效：${href}`)
      }
    })
  }
  return errors
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const tracked = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md'], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    })
    if (tracked.status !== 0) throw new Error('读取文档清单失败。')
    const files = [...new Set(tracked.stdout.split('\0').filter(Boolean))]
    if (!files.length) throw new Error('未匹配任何文档。')
    const errors = auditDocuments(repositoryRoot, files)
    if (errors.length) throw new Error(errors.join('\n'))
    console.log(`文档链接及标题锚点检查通过：${files.length}份文档；不检查外部网址。`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
