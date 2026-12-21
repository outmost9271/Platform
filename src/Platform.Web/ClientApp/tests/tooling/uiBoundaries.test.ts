import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { auditUiBoundaries, repeatedUiStyles } from '../../scripts/ui-boundary-rules'

const temporary: string[] = []
afterEach(() => temporary.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))
function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'platform-ui-boundaries-'))
  temporary.push(root)
  const contents = {
    'tsconfig.app.json': JSON.stringify({
      compilerOptions: {
        paths: {
          '@Features/*': ['./src/features/*'],
          '@Shared/*': ['./src/shared/*'],
          '@App/*': ['./src/app/*'],
        },
      },
    }),
    ...files,
  }
  for (const [name, code] of Object.entries(contents)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), code)
  }
  return root
}

it('当前共享入口和反向依赖满足规范', () => {
  expect(auditUiBoundaries(fileURLToPath(new URL('../../', import.meta.url)))).toEqual([])
})

it('旧目录只保留原有受限文件，业务内同名子目录仍可用', () => {
  const root = fixture({
    'src/components/Copyright.tsx': 'export {}',
    'src/hooks/useConfig.ts': 'export {}',
    'src/components/orders/Editor.tsx': 'export {}',
    'src/styles/pages/Orders.css': '.form {}',
    'src/hooks/useOrder.ts': 'export {}',
    'src/utils/order.ts': 'export {}',
    'src/features/orders/components/Editor.tsx': 'export {}',
    'src/shared/hooks/useInput.ts': 'export {}',
  })
  expect(auditUiBoundaries(root).filter((item) => item.rule === 'layout').map((item) => item.file).sort()).toEqual([
    'components/orders/Editor.tsx', 'hooks/useOrder.ts', 'styles/pages/Orders.css', 'utils/order.ts',
  ])
})

it('桌面端禁止恢复移动布局及导航，同时允许容器重排和矮窗口样式', () => {
  const root = fixture({
    'src/components/mobile/Card.tsx': 'export const Card = () => null',
    'src/pages/Page.tsx': 'export const Page = () => useIsMobile() ? <header /> : null',
    'src/components/Menu.tsx': "import { Burger as Toggle } from '@mantine/core'; export const Menu = () => <Toggle />",
    'src/styles/Legacy.css': '.layout[data-mobile] { display: block }',
    'src/styles/Small.css': '@media (max-width: 48em) { .item { display: none } }',
    'src/styles/BelowDesktop.css': '@media (max-width: 1365px) { .item { display: none } }',
    'src/styles/Desktop.css': '@media (max-width: 1366px) { .item { display: grid } }',
    'src/styles/Theme.css': '.item { @mixin smaller-than $mantine-breakpoint-sm { display: none } }',
    'src/styles/Panel.css': '@container (width < 40rem) { .item { display: grid } } @media (max-height: 35em) { .sidebar { overflow: auto } }',
  })
  expect(auditUiBoundaries(root).filter((item) => item.rule === 'desktop').map((item) => item.file).sort()).toEqual([
    'components/Menu.tsx', 'components/mobile/Card.tsx', 'pages/Page.tsx',
    'styles/BelowDesktop.css', 'styles/Legacy.css', 'styles/Small.css', 'styles/Theme.css',
  ])
})

it('相对路径、工具函数和重导出不能藏住业务依赖', () => {
  const root = fixture({
    'src/shared/ui/Field.tsx': "import { data } from '@Shared/utils/barrel'; export const Field = () => <div>{data}</div>",
    'src/shared/utils/barrel.ts': "export { data } from '../../features/reports/data'",
    'src/features/reports/data.ts': 'export const data = 1',
  })
  expect(auditUiBoundaries(root)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        rule: 'dependency',
        message: expect.stringContaining('utils/barrel.ts → features/reports/data.ts'),
      }),
    ])
  )
})

it.each(['projects', 'marketing', 'futureModule'])('共享控件不得依赖业务目录 %s', (name) => {
  const root = fixture({
    'src/shared/ui/Field.tsx': `import '@Features/${name}/data'`,
    [`src/features/${name}/data.ts`]: 'export const data = 1',
  })
  expect(auditUiBoundaries(root)).toEqual([expect.objectContaining({ rule: 'dependency' })])
})

it('共享工具也不能通过公开入口访问业务，纯控件不能访问请求层', () => {
  const root = fixture({
    'src/shared/utils/date.ts': "export { day } from '@Features/next'",
    'src/features/next/index.ts': 'export const day = 1',
    'src/shared/ui/Field.tsx': "import '@Shared/api/read'",
    'src/shared/api/read.ts': 'export const read = () => null',
  })
  expect(auditUiBoundaries(root).map((item) => item.file).sort()).toEqual(['shared/ui/Field.tsx', 'shared/utils/date.ts'])
})

it('跨模块只允许公开入口，业务模块不得反向依赖文件路由', () => {
  const root = fixture({
    'src/features/one/index.ts': "export * from './private'; export * from '@Features/two/public/links'",
    'src/features/one/private.ts': 'export const value = 1',
    'src/features/two/public/links.ts': 'export const href = "/"',
    'src/features/two/read.ts': "import '@Features/one'; import '../one/private'; import '../../pages/Home'",
    'src/pages/Home.tsx': "import '@Features/one'",
  })
  expect(auditUiBoundaries(root)).toEqual([
    expect.objectContaining({ file: 'features/two/read.ts', message: expect.stringContaining('one/private.ts') }),
    expect.objectContaining({ file: 'features/two/read.ts', message: expect.stringContaining('pages/Home.tsx') }),
  ])
})

it('动态导入和CSS组合也检查边界', () => {
  const root = fixture({
    'src/shared/ui/Field.tsx': "import './field.css'; export const load = () => import('../../features/customers/data')",
    'src/shared/ui/field.css': ".field { composes: row from '../../features/customers/Business.module.css'; }",
    'src/features/customers/data.ts': 'export const data = 1',
    'src/features/customers/Business.module.css': '.row {}',
  })
  const failures = auditUiBoundaries(root).filter((item) => item.rule === 'dependency')
  expect(failures).toHaveLength(3)
  expect(failures.some((item) => item.message.includes('features/customers/data.ts'))).toBe(true)
  expect(failures.some((item) => item.message.includes('features/customers/Business.module.css'))).toBe(true)
})

it('识别控件导入别名、命名空间与直接重导出', () => {
  const root = fixture({
    'src/components/Example.tsx':
      "import { Select as Raw } from '@mantine/core'; import * as M from '@mantine/core'; export const Example = () => <><Raw /><M.Modal /></>",
    'src/shared/utils/shortcut.ts': "export { Select as Shortcut } from '@mantine/core'",
  })
  expect(auditUiBoundaries(root).filter((item) => item.rule === 'reuse')).toHaveLength(3)
})

it.each(['DatePickerInput', 'MonthPickerInput', 'QuarterPickerInput', 'YearPickerInput'])('%s 只允许在共享日期字段中渲染', (control) => {
  const source = `import { ${control} as Raw } from '@mantine/dates'; export const Field = () => <Raw />`
  const root = fixture({
    'src/shared/ui/DateField.tsx': source,
    'src/features/reports/Date.tsx': source,
  })
  expect(auditUiBoundaries(root)).toEqual([
    expect.objectContaining({ rule: 'reuse', file: 'features/reports/Date.tsx' }),
  ])
})

it('纯样式默认配置和注释不误报为原生控件使用', () => {
  const root = fixture({
    'src/shared/utils/theme.ts': "import { Modal } from '@mantine/core'; export const theme = Modal.extend({}); // <Modal />",
    'src/shared/ui/Field.tsx': "// import '../reports/data'\nexport const Field = () => <div />",
  })
  expect(auditUiBoundaries(root)).toEqual([])
})

it('样式重复只提醒核对，不擅自合并差异化设计或阻塞门禁', () => {
  const root = fixture({
    'src/shared/styles/Shared.module.css': '.first { color: red; border: 0; padding: 4px; margin: 0; }',
    'src/features/customers/Business.module.css': '.second { margin: 0; padding: 4px; border: 0; color: red; }',
  })
  expect(repeatedUiStyles(root)).toHaveLength(1)
  expect(repeatedUiStyles(root)[0]).toContain('不自动合并')
  expect(auditUiBoundaries(root)).toEqual([])
})

it('允许纯UI工具hooks，但拒绝用户会话与平台配置依赖', () => {
  const root = fixture({
    'src/shared/ui/Field.tsx': "import '../hooks/useSyncOnChange'; export const Field = () => <div />",
    'src/shared/hooks/useSyncOnChange.ts': 'export const useSyncOnChange = () => undefined',
  })
  expect(auditUiBoundaries(root)).toEqual([])
  writeFileSync(
    join(root, 'src/shared/ui/Field.tsx'),
    "import '@App/session/useUser'; export const Field = () => <div />"
  )
  mkdirSync(join(root, 'src/app/session'), { recursive: true })
  writeFileSync(join(root, 'src/app/session/useUser.ts'), 'export const useUser = () => undefined')
  expect(auditUiBoundaries(root)).toEqual([expect.objectContaining({ rule: 'dependency' })])
})

it('共享入口和业务路由的本地依赖缺失均阻止通过', () => {
  const root = fixture({
    'src/shared/ui/Field.tsx': "export { value } from '@Shared/utils/missing'",
    'src/pages/Orders.tsx': "export { default } from '@Features/orders'",
  })
  expect(auditUiBoundaries(root)).toEqual([
    expect.objectContaining({ rule: 'unresolved', file: 'pages/Orders.tsx' }),
    expect.objectContaining({ rule: 'unresolved', file: 'shared/ui/Field.tsx' }),
  ])
})
