export const verificationTargets = [
  'paths',
  'docs',
  'quick',
  'frontend',
  'backend',
  'customers',
  'service-tickets',
  'reports',
  'browser',
  'ui',
  'smoke',
  'all',
] as const
export type VerificationTarget = (typeof verificationTargets)[number]
export interface VerificationOptions {
  target: VerificationTarget
  configuration: 'Debug' | 'Release'
  integrationMode: 'local' | 'rustfs'
  visualMode: 'container' | 'current'
  smokeScope: 'all' | 'customers' | 'service-tickets' | 'reports'
  checkConfig: boolean
  testFiles?: string[]
}
export interface VerificationStep {
  id: string
  cwd: 'repository' | 'client'
  command: string[]
  env?: Record<string, string>
  timeoutMs?: number
}
const client = (id: string, ...command: string[]): VerificationStep => ({ id, cwd: 'client', command })
const repository = (id: string, ...command: string[]): VerificationStep => ({ id, cwd: 'repository', command })

export function verificationPlan(options: VerificationOptions): VerificationStep[] {
  const { target, configuration, integrationMode } = options
  if (!verificationTargets.includes(target)) throw new Error('未知验证目标')
  const testFiles = options.testFiles ?? []
  if (target === 'quick' && !testFiles.length) throw new Error('quick需要至少一个--test-file。')
  if (target !== 'quick' && testFiles.length) throw new Error('--test-file只用于quick。')
  if (testFiles.some((file) => !/^(?:src|tests\/tooling)\/(?:[\w-]+\/)*[\w.-]+\.test\.tsx?$/.test(file)))
    throw new Error('--test-file应为客户端 src 或 tests/tooling 下的测试文件路径，不使用通配符或上级目录。')
  const steps: VerificationStep[] = [client('toolchain', 'pnpm', 'check:toolchain')]
  const install = () => steps.push(client('dependencies', 'pnpm', 'install', '--frozen-lockfile'))
  const checks = () =>
    steps.push(
      client('frontend-types', 'pnpm', 'check'),
      client('tooling-types', 'pnpm', 'check:node'),
      client('ui-boundaries', 'pnpm', 'check:ui'),
      client('lint', 'pnpm', 'lint'),
      client('frontend-unit', 'pnpm', 'test', '--allowOnly=false')
    )
  const backend = (integrationFilter?: string, unitFilter?: string, includeUnit = true) => {
    steps.push(repository('backend-build', 'dotnet', 'build', 'src/Platform.slnx', '-c', configuration, '-m:1'))
    const test = (project: string, id: string, filter?: string) => {
      const command = [
        'dotnet',
        'test',
        `${project}/${project}.csproj`,
        '--no-build',
        '-c',
        configuration,
        '--logger',
        `trx;LogFileName=${id}-results.trx`,
        '--logger',
        'console;verbosity=minimal',
        '/p:CollectCoverage=true',
        '/p:CoverletOutputFormat=cobertura',
        '/p:CoverletOutput=./coverage/',
      ]
      if (filter) command.push('--filter', filter)
      steps.push({
        id,
        cwd: 'repository',
        command: command.map((part) => (part === `${project}/${project}.csproj` ? `src/${part}` : part)),
        env: { PLATFORM_INTEGRATION_TEST_MODE: integrationMode },
      })
    }
    if (includeUnit) test('Platform.UnitTests', 'unit-test', unitFilter)
    test('Platform.IntegrationTests', 'integration-test', integrationFilter)
  }
  const browser = (...files: string[]) =>
    steps.push({
      ...repository('browser', 'bash', 'scripts/test-browser.sh', ...files),
      // The full suite runs serially in one disposable environment. Keep module and per-test limits unchanged.
      ...(files.length === 0 && { timeoutMs: 30 * 60_000 }),
      env: { CONFIGURATION: configuration },
    })
  const modules = {
    customers: {
      integration: 'FullyQualifiedName~CustomersTests|FullyQualifiedName~CustomerModulesTests',
      files: [
        'customers.spec.ts',
        'customer-actions.spec.ts',
        'customer-modules.spec.ts',
        'customer-workspace.spec.ts',
      ],
    },
    'service-tickets': {
      integration: 'FullyQualifiedName~ServiceTicketsTests',
      files: ['service-tickets.spec.ts', 'ticket-details.spec.ts', 'ui-popovers.spec.ts', 'shared-ui.spec.ts', 'reporting-navigation.spec.ts'],
    },
    reports: {
      integration: 'FullyQualifiedName~ReportsTests',
      files: ['reports.spec.ts', 'report-guidance.spec.ts', 'reporting-navigation.spec.ts'],
    },
  }
  if (target === 'smoke') {
    if (!options.checkConfig) install()
    steps.push(
      client(
        'smoke',
        'node',
        'scripts/deployment-smoke.ts',
        '--scope',
        options.smokeScope,
        ...(options.checkConfig ? ['--check-config'] : [])
      )
    )
    return steps
  }
  steps.push(repository('git-paths', 'node', 'scripts/verification/check-git-paths.ts'))
  if (target === 'paths') return steps
  install()
  if (target === 'docs' || target === 'all') steps.push(client('documents', 'pnpm', 'check:docs'))
  if (target === 'docs') return steps
  if (target === 'quick') {
    steps.push(
      client('frontend-types', 'pnpm', 'check'),
      client('tooling-types', 'pnpm', 'check:node'),
      client('ui-boundaries', 'pnpm', 'check:ui'),
      client('lint', 'pnpm', 'lint'),
      client(
        'targeted-unit',
        'pnpm',
        'exec',
        'vitest',
        'run',
        ...testFiles,
        '--allowOnly=false',
        '--passWithNoTests=false'
      )
    )
    return steps
  }
  if (target === 'frontend' || target === 'all' || target in modules || target === 'ui') checks()
  if (target === 'frontend' || target === 'all')
    steps.push(
      client('frontend-build', 'pnpm', 'build:bundle'),
      client('production-showcase', 'pnpm', 'check:ui:production')
    )
  if (target === 'backend' || target === 'all') backend()
  if (target in modules) {
    const module = modules[target as keyof typeof modules]
    backend(
      module.integration,
      target === 'reports' ? 'FullyQualifiedName~ReportCalendarTests' : undefined,
      target === 'reports'
    )
    browser(...module.files)
  }
  if (target === 'browser' || target === 'all') browser()
  if (target === 'ui' || target === 'all')
    steps.push(
      client('showcase-build', 'pnpm', 'build:ui'),
      client('visual', 'pnpm', options.visualMode === 'current' ? 'test:ui' : 'test:ui:container', '--forbid-only')
    )
  return steps
}
