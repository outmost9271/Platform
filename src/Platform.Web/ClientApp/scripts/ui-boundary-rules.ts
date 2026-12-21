import { parseSync, traverse, types as t } from '@babel/core'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import postcss from 'postcss'
import { desktopMinWidth } from '../src/shared/theme/breakpoints.ts'

export interface UiDiagnostic {
  rule: 'dependency' | 'reuse' | 'unresolved' | 'syntax' | 'desktop' | 'layout'
  file: string
  message: string
}

// Adapter exceptions are narrow and documented; directories are never blanket-exempted.
export const uiAdapters: Record<string, { files: string[]; reason: string }> = {
  Select: { files: ['shared/ui/AppSelect.tsx'], reason: '共享下拉底座' },
  Modal: { files: ['shared/ui/DraggableModal.tsx'], reason: '共享拖动弹窗底座' },
  DatePickerInput: { files: ['shared/ui/DateField.tsx'], reason: '共享日期字段底座；日期规则和浮层挂载由调用方决定' },
  MonthPickerInput: { files: ['shared/ui/DateField.tsx'], reason: '共享月份日历 MonthField 与日期字段共用浮层及触发框' },
  QuarterPickerInput: { files: ['shared/ui/DateField.tsx'], reason: '季度日历统一使用 QuarterField' },
  YearPickerInput: { files: ['shared/ui/DateField.tsx'], reason: '年份日历统一使用 YearField' },
}

const normalized = (path: string) => path.split(sep).join('/')
const isSource = (file: string) => /\.(?:[cm]?[jt]sx?|css)$/.test(file)
const isTest = (file: string) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)
function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = join(directory, entry.name)
    return entry.isDirectory() ? filesUnder(file) : isSource(file) && !isTest(file) ? [file] : []
  })
}

function inspect(file: string, source: string) {
  const imports: string[] = []
  const rawControls: string[] = []
  let mobileLayout = false
  if (file.endsWith('.css')) {
    // Parse CSS too: comments and unrelated quoted strings are not dependencies.
    const css = postcss.parse(source, { from: file })
    css.walkAtRules((rule) => {
      // Check viewport-only branches, not container queries or short-window rules.
      if (rule.name === 'media') {
        const limit = /(?:max-width\s*:|width\s*<=?)\s*([\d.]+)(px|r?em)\b/i.exec(rule.params)
        if (limit && Number(limit[1]) * (limit[2].toLowerCase() === 'px' ? 1 : 16) < desktopMinWidth) mobileLayout = true
      }
      if (rule.name === 'mixin' && /^smaller-than\s+\$mantine-breakpoint-(xs|sm|md)\b/.test(rule.params)) {
        mobileLayout = true
      }
      if (rule.name !== 'import' && rule.name !== 'value') return
      const match = /(?:^\s*(?:url\()?|\bfrom\s+)["']([^"']+)["']/.exec(rule.params)
      if (match) imports.push(match[1])
    })
    css.walkDecls('composes', (declaration) => {
      const match = /\bfrom\s+["']([^"']+)["']/.exec(declaration.value)
      if (match) imports.push(match[1])
    })
    css.walkRules(({ selector }) => {
      if (selector.includes('[data-mobile')) mobileLayout = true
    })
    return { imports, rawControls, mobileLayout }
  }
  const ast = parseSync(source, {
    filename: file,
    configFile: false,
    babelrc: false,
    parserOpts: { sourceType: 'unambiguous', plugins: ['typescript', 'jsx'] },
  })
  if (!ast) return { imports, rawControls, mobileLayout }
  const bindings = new Map<string, string>()
  const namespaces = new Set<string>()
  traverse(ast, {
    Identifier({ node }) {
      if (node.name === 'useIsMobile' || node.name === 'isMobile') mobileLayout = true
    },
    JSXAttribute({ node }) {
      if (t.isJSXIdentifier(node.name, { name: 'data-mobile' })) mobileLayout = true
    },
    ImportDeclaration({ node }) {
      imports.push(node.source.value)
      if (!['@mantine/core', '@mantine/dates'].includes(node.source.value)) return
      for (const specifier of node.specifiers) {
        if (t.isImportSpecifier(specifier) && node.importKind !== 'type' && specifier.importKind !== 'type') {
          bindings.set(
            specifier.local.name,
            t.isIdentifier(specifier.imported) ? specifier.imported.name : specifier.imported.value
          )
        } else if (t.isImportNamespaceSpecifier(specifier)) namespaces.add(specifier.local.name)
      }
    },
    ExportNamedDeclaration({ node }) {
      if (!node.source) return
      imports.push(node.source.value)
      if (['@mantine/core', '@mantine/dates'].includes(node.source.value) && node.exportKind !== 'type') {
        for (const specifier of node.specifiers) {
          if (!t.isExportSpecifier(specifier)) continue
          const name = t.isIdentifier(specifier.local) ? specifier.local.name : specifier.local.value
          if (name in uiAdapters) rawControls.push(name)
        }
      }
    },
    ExportAllDeclaration({ node }) {
      imports.push(node.source.value)
      if (node.source.value === '@mantine/core') rawControls.push('Select', 'Modal')
      if (node.source.value === '@mantine/dates') rawControls.push('DatePickerInput', 'MonthPickerInput', 'QuarterPickerInput', 'YearPickerInput')
    },
    ImportExpression({ node }) {
      if (t.isStringLiteral(node.source)) imports.push(node.source.value)
    },
    CallExpression({ node }) {
      if (t.isIdentifier(node.callee, { name: 'require' }) && t.isStringLiteral(node.arguments[0]))
        imports.push(node.arguments[0].value)
    },
    JSXOpeningElement({ node }) {
      const tag = node.name
      const name = t.isJSXIdentifier(tag)
        ? bindings.get(tag.name)
        : t.isJSXMemberExpression(tag) && t.isJSXIdentifier(tag.object) && namespaces.has(tag.object.name)
          ? tag.property.name
          : undefined
      if (name === 'Burger') mobileLayout = true
      if (name && name in uiAdapters) rawControls.push(name)
    },
  })
  return { imports, rawControls, mobileLayout }
}

export function auditUiBoundaries(root: string): UiDiagnostic[] {
  const src = resolve(root, 'src')
  const config = JSON.parse(readFileSync(join(root, 'tsconfig.app.json'), 'utf8')) as {
    compilerOptions?: { paths?: Record<string, string[]> }
  }
  const aliases = config.compilerOptions?.paths ?? {}
  const diagnostics: UiDiagnostic[] = []
  const cache = new Map<string, ReturnType<typeof inspect>>()
  const load = (file: string) => {
    if (!cache.has(file)) cache.set(file, inspect(file, readFileSync(file, 'utf8')))
    return cache.get(file)!
  }
  const findFile = (path: string) =>
    [
      path,
      ...['.ts', '.tsx', '.js', '.mjs', '.css'].map((ext) => path + ext),
      join(path, 'index.ts'),
      join(path, 'index.tsx'),
    ].find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
  const localTarget = (from: string, specifier: string): { local: boolean; file?: string } => {
    if (specifier.startsWith('.')) return { local: true, file: findFile(resolve(dirname(from), specifier)) }
    for (const [pattern, targets] of Object.entries(aliases)) {
      const [prefix, suffix = ''] = pattern.split('*')
      if (pattern.includes('*') ? specifier.startsWith(prefix) && specifier.endsWith(suffix) : specifier === pattern) {
        const wildcard = pattern.includes('*')
          ? specifier.slice(prefix.length, specifier.length - suffix.length || undefined)
          : ''
        return {
          local: true,
          file: targets.map((target) => findFile(resolve(root, target.replace('*', wildcard)))).find(Boolean),
        }
      }
    }
    return { local: false }
  }
  const sourceName = (file: string) => normalized(relative(src, file))
  const allFiles = filesUnder(src)
  // The two licensed files must stay at their original paths. Do not reopen the retired roots.
  const retained = new Set(['components/Copyright.tsx', 'hooks/useConfig.ts'])
  for (const file of allFiles) {
    const name = sourceName(file)
    if (/^(?:components|hooks|styles|utils)\//.test(name) && !retained.has(name)) {
      diagnostics.push({ rule: 'layout', file: name, message: '旧目录不再新增实现，请按职责放在 app、features 或 shared 下。' })
    }
    try {
      const { imports, mobileLayout, rawControls } = load(file)
      // Shared entries are checked transitively below, including re-exports and styles.
      for (const specifier of name.startsWith('shared/') ? [] : imports) {
        const target = localTarget(file, specifier)
        if (!target.file) {
          if (target.local) diagnostics.push({ rule: 'unresolved', file: name, message: `本地依赖未解析：${specifier}` })
          continue
        }
        const path = sourceName(target.file)
        const [, feature, member] = /^features\/([^/]+)\/(.+)$/.exec(path) ?? []
        if (feature && !name.startsWith(`features/${feature}/`) && !/^(?:index\.tsx?$|public\/)/.test(member)) {
          diagnostics.push({ rule: 'dependency', file: name, message: `请通过业务模块公开入口访问：${path}` })
        }
        if (name.startsWith('features/') && path.startsWith('pages/')) {
          diagnostics.push({ rule: 'dependency', file: name, message: `业务模块不能反向依赖路由：${path}` })
        }
      }
      if (mobileLayout || /(^|\/)(mobile\/|Mobile[A-Z]|AppHeader\.)/.test(name)) {
        diagnostics.push({ rule: 'desktop', file: name, message: '桌面端由 WithWiderScreen 统一限制访问，不新增手机布局分支。' })
      }
      for (const control of rawControls) {
        if (!uiAdapters[control].files.includes(name))
          diagnostics.push({
            rule: 'reuse',
            file: name,
            message: `${control} 应使用共享入口；确有独立设计时在 uiAdapters 中逐文件记录理由。`,
          })
      }
    } catch (error) {
      diagnostics.push({ rule: 'syntax', file: name, message: error instanceof Error ? error.message : String(error) })
    }
  }
  for (const entry of allFiles.filter((file) => sourceName(file).startsWith('shared/'))) {
    const ui = sourceName(entry).startsWith('shared/ui/')
    const forbidden = (name: string) =>
      !/^(?:shared\/|locales\/|types\/|Api\.ts$)/.test(name) || (ui && /^(?:Api\.ts$|shared\/api\/)/.test(name))
    const visited = new Set<string>()
    const visit = (file: string, chain: string[]) => {
      if (visited.has(file)) return
      visited.add(file)
      for (const specifier of load(file).imports) {
        const target = localTarget(file, specifier)
        if (!target.local) continue
        if (!target.file) {
          diagnostics.push({
            rule: 'unresolved',
            file: normalized(relative(src, entry)),
            message: `${normalized(relative(src, file))} 的本地依赖未解析：${specifier}`,
          })
          continue
        }
        const next = [...chain, normalized(relative(src, target.file))]
        if (forbidden(sourceName(target.file)))
          diagnostics.push({
            rule: 'dependency',
            file: normalized(relative(src, entry)),
            message: `共享层反向依赖：${next.join(' → ')}`,
          })
        else if (isSource(target.file)) visit(target.file, next)
      }
    }
    try {
      visit(entry, [normalized(relative(src, entry))])
    } catch (error) {
      diagnostics.push({ rule: 'syntax', file: normalized(relative(src, entry)), message: String(error) })
    }
  }
  return diagnostics
}

/** Advisory only: equal declarations can still be intentionally different designs. */
export function repeatedUiStyles(root: string): string[] {
  const groups = new Map<string, { file: string; selector: string }[]>()
  for (const file of filesUnder(join(root, 'src')).filter((file) => file.endsWith('.css'))) {
    postcss.parse(readFileSync(file, 'utf8'), { from: file }).walkRules((rule) => {
      const declarations = rule.nodes.filter((node) => node.type === 'decl')
      if (
        declarations.length < 4 ||
        !declarations.some((node) => /^(background|background-color|color|border)$/.test(node.prop))
      )
        return
      const signature = declarations
        .map((node) => `${node.prop}:${node.value}${node.important ? '!important' : ''}`)
        .sort()
        .join(';')
      const entries = groups.get(signature) ?? []
      entries.push({ file: normalized(relative(root, file)), selector: rule.selector })
      groups.set(signature, entries)
    })
  }
  return [...groups.values()]
    .filter((entries) => new Set(entries.map((entry) => entry.file)).size > 1)
    .map(
      (entries) =>
        `相同样式声明待核对（不自动合并）：${entries.map((entry) => `${entry.file} ${entry.selector}`).join('；')}`
    )
}
