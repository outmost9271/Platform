import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { assertNodeVersion, clientRoot, repositoryRoot, toolchain } from './check-toolchain.ts'
import {
  verificationPlan,
  verificationTargets,
  type VerificationOptions,
  type VerificationStep,
} from './verification-plan.ts'

export function parseVerificationArguments(args: string[], env: NodeJS.ProcessEnv = process.env) {
  const options: VerificationOptions = {
    target: args[0] as VerificationOptions['target'],
    configuration: (env.CONFIGURATION ?? 'Debug') as 'Debug' | 'Release',
    integrationMode: (env.PLATFORM_INTEGRATION_TEST_MODE ?? 'local') as 'local' | 'rustfs',
    visualMode: env.UI_BASELINE_ENV === 'playwright-1.56.1-noble' ? 'current' : 'container',
    smokeScope: 'all',
    checkConfig: false,
    testFiles: [],
  }
  let plan = false
  if (!verificationTargets.includes(options.target))
    throw new Error(
      `用法：verify.sh <${verificationTargets.join('|')}> [--plan] [--configuration Debug|Release] [--integration-mode local|rustfs]`
    )
  for (let index = 1; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--plan') plan = true
    else if (arg === '--check-config') options.checkConfig = true
    else if (arg === '--test-file') {
      const file = args[++index]
      if (!file || file.startsWith('-')) throw new Error('--test-file缺少文件路径。')
      options.testFiles!.push(file)
    } else if (arg === '--configuration') options.configuration = args[++index] as typeof options.configuration
    else if (arg === '--integration-mode') options.integrationMode = args[++index] as typeof options.integrationMode
    else if (arg === '--smoke-scope') options.smokeScope = args[++index] as typeof options.smokeScope
    else throw new Error(`未知参数：${arg}`)
  }
  if (
    !['Debug', 'Release'].includes(options.configuration) ||
    !['local', 'rustfs'].includes(options.integrationMode) ||
    !['all', 'customers', 'service-tickets', 'reports'].includes(options.smokeScope)
  )
    throw new Error('验证配置参数无效。')
  if (options.checkConfig && options.target !== 'smoke') throw new Error('--check-config只用于smoke。')
  // Validate selection even for read-only plans; execution uses the same rules.
  verificationPlan(options)
  return { options, plan }
}

export function sourceIdentity(root: string) {
  const commit = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' })
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
    cwd: root,
    encoding: 'utf8',
  })
  if (commit.status !== 0 || status.status !== 0) throw new Error('读取代码版本身份失败。')
  return { commit: commit.stdout.trim(), dirty: status.stdout.length > 0 }
}

export function redactOutput(text: string, env: NodeJS.ProcessEnv) {
  let result = stripVTControlCharacters(text)
  const values = Object.entries(env)
    .filter(([name, value]) => /password|token|secret|key/i.test(name) && value && value.length >= 4)
    .map(([, value]) => value!)
    .sort((a, b) => b.length - a.length)
  for (const value of values) result = result.split(value).join('[REDACTED]')
  return result
}

export function redactSummary(value: unknown, env: NodeJS.ProcessEnv): unknown {
  if (typeof value === 'string') return redactOutput(value, env)
  if (Array.isArray(value)) return value.map((item) => redactSummary(item, env))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactSummary(item, env)]))
  return value
}

interface StepResult {
  id: string
  status: 'passed' | 'failed' | 'skipped'
  exitCode?: number
  durationMs?: number
  log?: string
  command: string[]
}
export async function runVerification(
  steps: VerificationStep[],
  settings: {
    root: string
    client: string
    output: string
    env?: NodeJS.ProcessEnv
    prefix?: string[]
    timeoutMs?: number
    metadata?: Record<string, unknown>
  }
) {
  const env = { ...process.env, ...settings.env }
  const redactionEnv = Object.assign({}, env, ...steps.map((step) => step.env ?? {})) as NodeJS.ProcessEnv
  mkdirSync(settings.output, { recursive: true, mode: 0o700 })
  chmodSync(settings.output, 0o700)
  const results: StepResult[] = steps.map((step) => ({ id: step.id, status: 'skipped', command: step.command }))
  const startedAt = new Date().toISOString()
  let exitCode = 0
  let status: 'running' | 'passed' | 'failed' | 'interrupted' = 'running'
  const prefix = settings.prefix ?? ['bash', resolve(settings.root, 'scripts/with-toolchain.sh')]
  const save = () => {
    const summary = {
      status,
      startedAt,
      endedAt: status === 'running' ? null : new Date().toISOString(),
      metadata: settings.metadata,
      exitCode,
      passed: results.filter((r) => r.status === 'passed').length,
      failed: results.filter((r) => r.status === 'failed').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      results,
    }
    const temporary = resolve(settings.output, 'summary.json.tmp')
    writeFileSync(temporary, JSON.stringify(redactSummary(summary, redactionEnv), null, 2), { mode: 0o600 })
    renameSync(temporary, resolve(settings.output, 'summary.json'))
  }
  save()
  for (const [index, step] of steps.entries()) {
    const started = Date.now()
    console.log(`[${index + 1}/${steps.length}] ${step.id}`)
    const command = [...prefix, ...step.command]
    const chunks: string[] = []
    const code = await new Promise<number>((done) => {
      const child = spawn(command[0], command.slice(1), {
        cwd: step.cwd === 'client' ? settings.client : settings.root,
        env: { ...env, ...step.env, VERIFY_ARTIFACT_DIR: settings.output },
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let interrupted = 0
      let forceTimer: ReturnType<typeof setTimeout> | undefined
      const stop = (signal: NodeJS.Signals) => {
        interrupted = signal === 'SIGINT' ? 130 : 143
        try {
          if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal)
          else child.kill(signal)
        } catch {
          /* Process already exited. */
        }
        forceTimer ??= setTimeout(() => {
          try {
            if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL')
            else child.kill('SIGKILL')
          } catch {
            /* Process group already exited. */
          }
        }, 15_000)
      }
      const interrupt = () => stop('SIGINT')
      const terminate = () => stop('SIGTERM')
      process.once('SIGINT', interrupt)
      process.once('SIGTERM', terminate)
      const timer = setTimeout(
        () => {
          chunks.push('\n验证阶段超时。\n')
          stop('SIGTERM')
        },
        settings.timeoutMs ?? 15 * 60_000
      )
      const finish = (value: number) => {
        clearTimeout(timer)
        clearTimeout(forceTimer)
        process.removeListener('SIGINT', interrupt)
        process.removeListener('SIGTERM', terminate)
        done(interrupted || value)
      }
      child.stdout.setEncoding('utf8').on('data', (data: string) => chunks.push(data))
      child.stderr.setEncoding('utf8').on('data', (data: string) => chunks.push(data))
      child.once('error', (error) => {
        chunks.push(error.message)
        finish(1)
      })
      child.once('close', (value) => finish(value ?? 1))
    })
    const output = redactOutput(chunks.join(''), redactionEnv)
    const log = `${String(index + 1).padStart(2, '0')}-${step.id}.log`
    writeFileSync(resolve(settings.output, log), output, { mode: 0o600 })
    Object.assign(results[index], {
      status: code === 0 ? 'passed' : 'failed',
      exitCode: code,
      durationMs: Date.now() - started,
      log,
    })
    exitCode = code
    save()
    console.log(`${code === 0 ? '通过' : '失败'} ${step.id} (${((Date.now() - started) / 1000).toFixed(1)}秒)`)
    if (code) {
      console.error(output.split('\n').slice(-40).join('\n'))
      break
    }
    const counts = output
      .split('\n')
      .filter((line) => /Test Files|Tests\s|Passed!|Failed!|\d+ passed \(/.test(line))
      .slice(-4)
    if (counts.length) console.log(counts.join('\n'))
  }
  status = exitCode === 130 || exitCode === 143 ? 'interrupted' : exitCode ? 'failed' : 'passed'
  save()
  console.log(`结果摘要：${resolve(settings.output, 'summary.json')}`)
  return { exitCode, results }
}

async function main() {
  assertNodeVersion()
  const { options, plan } = parseVerificationArguments(process.argv.slice(2))
  const steps = verificationPlan(options)
  if (plan) {
    console.log(JSON.stringify({ ...options, steps }, null, 2))
    return
  }
  const output = resolve(
    repositoryRoot,
    '.artifacts/verification',
    `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`
  )
  const result = await runVerification(steps, {
    root: repositoryRoot,
    client: clientRoot,
    output,
    metadata: {
      ...options,
      source: sourceIdentity(repositoryRoot),
      toolchain: {
        ...toolchain(),
        actualNode: process.versions.node,
        dotnetDeclaration: JSON.parse(readFileSync(resolve(repositoryRoot, 'src/global.json'), 'utf8')).sdk,
      },
      workflow: process.env.GITHUB_RUN_ID
        ? {
            run: process.env.GITHUB_RUN_ID,
            attempt: process.env.GITHUB_RUN_ATTEMPT,
            repository: process.env.GITHUB_REPOSITORY,
          }
        : null,
    },
  })
  process.exitCode = result.exitCode
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
