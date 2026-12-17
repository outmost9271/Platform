import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { smokeConfig } from '../../../../../scripts/deployment/smoke-config'
import { redactOutput, redactSummary, sourceIdentity } from '../../../../../scripts/lib/artifacts'
import { assertNodeVersion, clientRoot, repositoryRoot, toolchain } from '../../../../../scripts/lib/check-toolchain'
import { verificationPlan, type VerificationOptions } from '../../../../../scripts/verification/verification-plan'
import { parseVerificationArguments, runVerification } from '../../../../../scripts/verification/verify'
import { smokePages } from '../../scripts/deployment-smoke'

const temporary: string[] = []
afterEach(() => {
  temporary.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  vi.restoreAllMocks()
})
const defaults: VerificationOptions = {
  target: 'frontend',
  configuration: 'Debug',
  integrationMode: 'local',
  visualMode: 'container',
  smokeScope: 'all',
  checkConfig: false,
}
const directory = () => {
  const dir = mkdtempSync(join(tmpdir(), 'platform-verification-'))
  temporary.push(dir)
  return dir
}

it('工具版本来自仓库声明，错误Node版本明确失败', () => {
  const declaredNode = readFileSync(join(repositoryRoot, '.node-version'), 'utf8').trim()
  const packageJson = JSON.parse(readFileSync(join(repositoryRoot, 'src/Platform.Web/ClientApp/package.json'), 'utf8'))
  expect(toolchain()).toMatchObject({ node: declaredNode, packageManager: packageJson.packageManager })
  expect(toolchain().pnpm).toBe(packageJson.packageManager.slice('pnpm@'.length))
  expect(() => assertNodeVersion('0.0.0', declaredNode)).toThrow(`Node.js版本应为${declaredNode}`)
})

it('路径目标只检查工具链和Git索引，保留路由语法，完整报告含换行的违规路径', () => {
  const plan = verificationPlan({ ...defaults, target: 'paths' })
  expect(plan.map((step) => step.id)).toEqual(['toolchain', 'git-paths'])
  const cwd = directory()
  const env = { ...process.env, GIT_DIR: join(cwd, '.git'), GIT_WORK_TREE: cwd, GIT_INDEX_FILE: join(cwd, '.git/index') }
  execFileSync('git', ['init', '-q'], { cwd, env })
  // Create invalid paths only in the temporary index, never on disk.
  const hash = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd, env, input: '', encoding: 'utf8' }).trim()
  const stage = (paths: string[]) =>
    execFileSync('git', ['update-index', '-z', '--index-info'], {
      cwd,
      env,
      input: paths.map((path) => `100644 ${hash}\t${path}\0`).join(''),
    })
  const [command, ...args] = plan[1].command
  expect(plan[1].cwd).toBe('repository')
  const check = () => spawnSync(command, args, { cwd: repositoryRoot, env, encoding: 'utf8' })
  const pages = 'src/Platform.Web/ClientApp/src/pages'
  stage(['.github/A_1-b.yml', `${pages}/projects/[projectId]/Index.tsx`, `${pages}/[id].tsx`, `${pages}/[...all].tsx`])
  expect(check().status).toBe(0)
  const invalid = [
    '目录/file.cs',
    'docs/说明.md',
    'a b.png',
    'a\nb.txt',
    'name.ts\n',
    'other/pages/[id].tsx',
    `${pages}/[中文]/Index.tsx`,
    `${pages}/[id].txt`,
    `${pages}/[...].tsx`,
    `${pages}/bad[id].tsx`,
  ]
  stage(invalid)
  const result = check()
  expect(result.status).toBe(1)
  for (const file of invalid) expect(result.stderr).toContain(JSON.stringify(file))
})

it('前端检查不要求数据库、Docker或后端，也不自动修复源码', () => {
  const plan = verificationPlan(defaults)
  expect(plan.some((step) => step.command.includes('dotnet') || step.command.includes('test:ui:container'))).toBe(false)
  expect(plan.find((step) => step.id === 'lint')?.command).toEqual(['pnpm', 'lint'])
  expect(plan.some((step) => step.command.includes('--fix'))).toBe(false)
  expect(plan.find((step) => step.id === 'frontend-unit')?.command).toContain('--allowOnly=false')
  const packageJson = JSON.parse(readFileSync(join(repositoryRoot, 'src/Platform.Web/ClientApp/package.json'), 'utf8'))
  expect(packageJson.scripts.lint).not.toContain('--fix')
  expect(packageJson.scripts.lint).toContain('--deny-warnings')
  expect(packageJson.scripts['lint:fix']).toContain('--fix')
  expect(plan.find((step) => step.id === 'frontend-build')?.command).toEqual(['pnpm', 'build:bundle'])
  expect(plan.find((step) => step.id === 'production-showcase')?.command).toEqual(['pnpm', 'check:ui:production'])
})

it('轻量计划仅执行必要静态检查及指定测试，不构建应用或启动容器', () => {
  const testFiles = ['tests/tooling/verification.test.ts', 'src/features/reports/model/reportGuidance.test.ts']
  for (const file of testFiles) expect(readFileSync(join(clientRoot, file), 'utf8')).toContain('vitest')
  const plan = verificationPlan({ ...defaults, target: 'quick', testFiles })
  expect(plan.map((step) => step.id)).toEqual([
    'toolchain',
    'git-paths',
    'dependencies',
    'frontend-types',
    'tooling-types',
    'ui-boundaries',
    'lint',
    'targeted-unit',
  ])
  expect(plan.at(-1)?.command).toEqual([
    'pnpm',
    'exec',
    'vitest',
    'run',
    ...testFiles,
    '--allowOnly=false',
    '--passWithNoTests=false',
  ])
  expect(plan.filter((step) => step.cwd === 'repository').map((step) => step.id)).toEqual(['git-paths'])
  expect(plan.some((step) => step.command.includes('--fix'))).toBe(false)
})

it('轻量过滤必填且只用于轻量目标，范围记录在解析结果中', () => {
  const file = 'tests/tooling/verification.test.ts'
  expect(parseVerificationArguments(['quick', '--test-file', file, '--test-file', file, '--plan'], {})).toMatchObject({
    plan: true,
    options: { target: 'quick', testFiles: [file, file] },
  })
  expect(() => parseVerificationArguments(['quick'], {})).toThrow('至少一个')
  expect(() => parseVerificationArguments(['quick', '--test-file'], {})).toThrow('缺少')
  expect(() => parseVerificationArguments(['quick', '--test-file', '--plan'], {})).toThrow('缺少')
  expect(() => parseVerificationArguments(['frontend', '--test-file', file], {})).toThrow('只用于quick')
  for (const invalid of [
    '../outside.test.ts',
    'src/../outside.test.ts',
    'tests/tooling/../outside.test.ts',
    'tests/tooling/**/*.test.ts',
    'tests/tooling-other/file.test.ts',
    'tests/e2e/page.test.ts',
    'tests/ui/page.test.ts',
    'src/**/*.test.ts',
    'src/example.ts',
    '--help',
  ]) {
    expect(() => parseVerificationArguments(['quick', '--test-file', invalid], {})).toThrow()
  }
})

it('同时选择有效测试和已迁走的路径时，不以部分命中冒充全选通过', () => {
  const result = spawnSync(process.execPath, [
    'scripts/verification/verify.ts', 'quick',
    '--test-file', 'tests/tooling/verification.test.ts', '--test-file', 'src/missing.test.ts',
  ], { cwd: repositoryRoot, encoding: 'utf8', timeout: 5_000 })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('未找到指定测试文件：src/missing.test.ts')
})

it('模块和完整计划均先检查仓库路径，再执行对应回归', () => {
  const setup = ['toolchain', 'git-paths', 'dependencies']
  const frontend = [
    ...setup,
    'frontend-types',
    'tooling-types',
    'ui-boundaries',
    'lint',
    'frontend-unit',
  ]
  for (const target of ['customers', 'service-tickets'] as const) {
    expect(verificationPlan({ ...defaults, target }).map((step) => step.id)).toEqual([
      ...frontend,
      'backend-build',
      'integration-test',
      'browser',
    ])
  }
  expect(verificationPlan({ ...defaults, target: 'reports' }).map((step) => step.id)).toEqual([
    ...frontend,
    'backend-build',
    'unit-test',
    'integration-test',
    'browser',
  ])
  expect(verificationPlan({ ...defaults, target: 'all' }).map((step) => step.id)).toEqual([
    ...setup,
    'documents',
    ...frontend.slice(setup.length),
    'frontend-build',
    'production-showcase',
    'backend-build',
    'unit-test',
    'integration-test',
    'browser',
    'showcase-build',
    'visual',
  ])
})

it('模块计划包含对应集成过滤和浏览器用例，不把其他模块标成已验证', () => {
  const plan = verificationPlan({ ...defaults, target: 'customers' })
  expect(plan.find((step) => step.id === 'integration-test')?.command).toContain(
    'FullyQualifiedName~CustomersTests|FullyQualifiedName~CustomerModulesTests'
  )
  expect(plan.find((step) => step.id === 'browser')?.command).toContain('customer-modules.spec.ts')
  expect(plan.find((step) => step.id === 'browser')?.command).not.toContain('reports.spec.ts')
  expect(plan.some((step) => step.id === 'unit-test')).toBe(false)
})

it('完整计划保留全部浏览器回归，固定视觉镜像内不再套Docker', () => {
  const all = verificationPlan({ ...defaults, target: 'all' })
  expect(all.find((step) => step.id === 'browser')?.command).toEqual(['bash', 'scripts/test-browser.sh'])
  expect(all.find((step) => step.id === 'visual')?.command).toContain('test:ui:container')
  expect(all.find((step) => step.id === 'visual')?.command).toContain('--forbid-only')
  expect(
    verificationPlan({ ...defaults, target: 'browser', configuration: 'Release' }).find((step) => step.id === 'browser')
      ?.env?.CONFIGURATION
  ).toBe('Release')
  expect(
    verificationPlan({ ...defaults, target: 'ui', visualMode: 'current' }).find((step) => step.id === 'visual')?.command
  ).toContain('test:ui')
})

it('仅为串行完整浏览器回归预留更长时间，不修改模块或单用例超时', () => {
  for (const target of ['all', 'browser', 'service-tickets', 'customers', 'reports'] as const) {
    const plan = verificationPlan({ ...defaults, target })
    const budgets = plan.filter((step) => step.timeoutMs).map(({ id, timeoutMs }) => [id, timeoutMs])
    expect(budgets).toEqual(target === 'browser' || target === 'all' ? [['browser', 30 * 60_000]] : [])
  }
})

it('计划和配置参数严格解析，默认Debug，Release显式传递', () => {
  expect(parseVerificationArguments(['reports', '--plan'], {}).plan).toBe(true)
  expect(
    parseVerificationArguments(['backend', '--configuration', 'Release', '--integration-mode', 'rustfs'], {}).options
  ).toMatchObject({ configuration: 'Release', integrationMode: 'rustfs' })
  expect(() => parseVerificationArguments(['unknown'], {})).toThrow('用法')
  expect(() => parseVerificationArguments(['frontend', '--configuration', 'invalid'], {})).toThrow('无效')
  expect(() => parseVerificationArguments(['frontend', '--check-config'], {})).toThrow('只用于smoke')
})

it('失败保留完整脱敏日志、原退出码和摘要，后续步骤为未执行', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const root = directory()
  const steps = [
    {
      id: 'failed',
      cwd: 'repository' as const,
      command: [process.execPath, '-e', 'console.log(process.env.TEST_SECRET); process.exit(7)'],
    },
    { id: 'later', cwd: 'repository' as const, command: [process.execPath, '-e', 'process.exit(0)'] },
  ]
  const result = await runVerification(steps, {
    root,
    client: root,
    output: join(root, 'out'),
    prefix: [],
    env: { TEST_SECRET: 'example-sensitive-value' },
  })
  expect(result.exitCode).toBe(7)
  expect(result.results.map((step) => step.status)).toEqual(['failed', 'skipped'])
  const log = readFileSync(join(root, 'out/01-failed.log'), 'utf8')
  expect(log).toContain('[REDACTED]')
  expect(log).not.toContain('example-sensitive-value')
  expect(JSON.parse(readFileSync(join(root, 'out/summary.json'), 'utf8'))).toMatchObject({
    status: 'failed',
    exitCode: 7,
    failed: 1,
    skipped: 1,
  })
})

it('成功执行返回零，汇总通过步骤数', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  const root = directory()
  const result = await runVerification(
    [{ id: 'ok', cwd: 'client', command: [process.execPath, '-e', 'console.log("complete")'] }],
    {
      root,
      client: root,
      output: join(root, 'out'),
      prefix: [],
      metadata: { target: 'quick', testFiles: ['src/example.test.ts'] },
    }
  )
  expect(result.exitCode).toBe(0)
  expect(JSON.parse(readFileSync(join(root, 'out/summary.json'), 'utf8'))).toMatchObject({
    status: 'passed',
    metadata: { target: 'quick', testFiles: ['src/example.test.ts'] },
    passed: 1,
    failed: 0,
    skipped: 0,
  })
})

it('密钥在日志和命令摘要中均按值脱敏', () => {
  expect(redactOutput('Bearer abcdef and xyz123', { AUTH_TOKEN: 'abcdef', TEST_PASSWORD: 'xyz123' })).toBe(
    'Bearer [REDACTED] and [REDACTED]'
  )
})

it('摘要逐字段脱敏，不破坏布尔值或包含转义字符的JSON', () => {
  const secret = 'quoted-"value'
  const cleaned = redactSummary(
    { passed: true, detail: secret, nested: [secret] },
    { TEST_SECRET: secret, OTHER_TOKEN: 'true' }
  )
  expect(JSON.parse(JSON.stringify(cleaned))).toEqual({ passed: true, detail: '[REDACTED]', nested: ['[REDACTED]'] })
})

it('阶段超时返回非零并留下中断状态，不把未完成当通过', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const root = directory()
  const result = await runVerification(
    [{ id: 'timeout', cwd: 'client', command: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], timeoutMs: 100 }],
    { root, client: root, output: join(root, 'out'), prefix: [] }
  )
  expect(result.exitCode).toBe(143)
  expect(JSON.parse(readFileSync(join(root, 'out/summary.json'), 'utf8'))).toMatchObject({
    status: 'interrupted', results: [{ timeoutMs: 100, exitCode: 143 }],
  })
})

it('冒烟配置要求显式账号和口令，仓库外dotenv只作数据读取，进程环境优先', () => {
  expect(() => smokeConfig({ SMOKE_BASE_URL: 'http://localhost:8080' }, 'all')).toThrow('显式')
  expect(() =>
    smokeConfig({ SMOKE_BASE_URL: 'http://localhost:8080', PLATFORM_TEST_ADMIN_PASSWORD: 'example' }, 'all')
  ).toThrow('用户名')
  const root = directory()
  const file = join(root, 'smoke.env')
  writeFileSync(
    file,
    'SMOKE_BASE_URL=http://localhost:8080\nPLATFORM_TEST_ADMIN_USERNAME=file-admin\nPLATFORM_TEST_ADMIN_PASSWORD="file-password"\nNODE_OPTIONS=ignored\n'
  )
  expect(
    smokeConfig({ PLATFORM_SMOKE_ENV_FILE: file, PLATFORM_TEST_ADMIN_PASSWORD: 'process-password' }, 'customers')
  ).toMatchObject({
    baseUrl: 'http://localhost:8080',
    username: 'file-admin',
    password: 'process-password',
    scope: 'customers',
  })
  expect(() =>
    smokeConfig(
      {
        SMOKE_BASE_URL: 'http://user:password@localhost',
        PLATFORM_TEST_ADMIN_USERNAME: 'test-admin',
        PLATFORM_TEST_ADMIN_PASSWORD: 'example',
      },
      'all'
    )
  ).toThrow('不含凭据')
  expect(smokePages.map((item) => item.api)).toContain('/api/service-tickets')
})

it('验证身份包含当前提交和工作区状态', () => {
  expect(sourceIdentity(repositoryRoot)).toMatchObject({
    commit: expect.stringMatching(/^[a-f0-9]{40}$/),
    dirty: expect.any(Boolean),
  })
})

it('持续集成统一读取版本来源，依赖更新以main为目标且不自动合并', () => {
  for (const file of ['publish.yml', 'integration-tests.yml', 'codeql.yml', 'ui-regression.yml', 'documents.yml']) {
    const code = readFileSync(join(repositoryRoot, '.github/workflows', file), 'utf8')
    expect(code, file).toContain('node-version-file: .node-version')
    expect(code, file).toContain('package_json_file: src/Platform.Web/ClientApp/package.json')
    expect(code, file).not.toContain('version: latest')
  }
  const documents = readFileSync(join(repositoryRoot, '.github/workflows/documents.yml'), 'utf8')
  expect(documents).toContain('bash scripts/verify.sh docs')
  expect(documents).toMatch(/^  push:$/m)
  expect(documents).toMatch(/^  pull_request:$/m)
  expect(documents).not.toMatch(/^\s+paths(?:-ignore)?:/m)
  const renovate = JSON.parse(readFileSync(join(repositoryRoot, 'renovate.json'), 'utf8'))
  expect(renovate.baseBranchPatterns).toEqual(['main'])
  expect(renovate.automerge).toBe(false)
})
