import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { rollbackImage, type DeploymentRecord } from '../../../../../scripts/deployment/record'
import { sourceIdentity } from '../../../../../scripts/lib/artifacts'
import { repositoryRoot } from '../../../../../scripts/lib/check-toolchain'
import { promoteImage, type Registry } from '../../../../../scripts/publication/promote-image'

const temporary: string[] = []
const directory = () => {
  const root = mkdtempSync(join(tmpdir(), 'platform-publication-'))
  temporary.push(root)
  return root
}
afterEach(() => temporary.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))
const digest = `sha256:${'a'.repeat(64)}`
const previous = `sha256:${'b'.repeat(64)}`
const image = `ghcr.io/owner/platform@${digest}`
const tag = 'ghcr.io/owner/platform:latest'
function fixture() {
  const output = directory()
  const entries = new Map([
    [image, digest],
    [tag, previous],
  ])
  const copies: string[][] = []
  const registry: Registry = {
    digest: (ref) => entries.get(ref) ?? (ref.endsWith(`@${previous}`) ? previous : null),
    copy: (source, target) => {
      copies.push([source, target])
      entries.set(target, source.split('@')[1])
    },
  }
  const options = { image, tags: [tag], run: '123-1', commit: 'c'.repeat(40), output }
  const record = () => JSON.parse(readFileSync(join(output, 'publication.json'), 'utf8'))
  return { options, registry, copies, entries, record }
}

it('先保留上一版再提升同一摘要，发布结果可追溯', () => {
  const f = fixture()
  const record = promoteImage(f.options, f.registry)
  expect(f.copies).toEqual([
    [`ghcr.io/owner/platform@${previous}`, 'ghcr.io/owner/platform:rollback-123-1-latest'],
    [image, tag],
  ])
  expect(record).toMatchObject({
    status: 'passed',
    image,
    commit: 'c'.repeat(40),
    tags: [{ previousDigest: previous, promoted: true }],
  })
  expect(f.record()).toEqual(record)
})

it('新标签允许首次发布，移动候选标签与空发布范围被阻止', () => {
  const f = fixture()
  f.entries.delete(tag)
  expect(promoteImage(f.options, f.registry).tags[0]).toMatchObject({
    previousDigest: null,
    backup: null,
    promoted: true,
  })
  expect(() => promoteImage({ ...f.options, image: 'owner/app:latest' }, f.registry)).toThrow('摘要')
  expect(() => promoteImage({ ...f.options, tags: [] }, f.registry)).toThrow('标签')
})

it('候选身份错误或保留上一版失败时不改变发布标签', () => {
  const f = fixture()
  f.entries.set(image, previous)
  expect(() => promoteImage(f.options, f.registry)).toThrow('候选')
  expect(f.copies).toEqual([])
  f.entries.set(image, digest)
  f.registry.copy = () => {
    throw new Error('保留失败')
  }
  expect(() => promoteImage(f.options, f.registry)).toThrow('保留失败')
  expect(f.entries.get(tag)).toBe(previous)
  expect(f.record().status).toBe('failed')
})

it('提升失败或摘要漂移留下失败记录，不报告全部发布成功', () => {
  const f = fixture()
  const copy = f.registry.copy
  f.registry.copy = (source, target) => {
    if (target === tag) throw new Error('复制失败')
    copy(source, target)
  }
  expect(() => promoteImage(f.options, f.registry)).toThrow('复制失败')
  expect(f.record()).toMatchObject({ status: 'failed', tags: [{ promoted: false, previousDigest: previous }] })
  f.registry.copy = (source, target) => {
    copy(source, target)
    if (target === tag) f.entries.set(target, previous)
  }
  expect(() => promoteImage(f.options, f.registry)).toThrow('不一致')
})

it('普通应用回退只选择记录中的保留镜像，专项重建和缺失上一版需先处理', () => {
  const record = {
    previous: { ref: 'platform-main-8081-app:123-previous', id: previous },
    resetServiceTickets: false,
  } as DeploymentRecord
  expect(rollbackImage(record)).toEqual(record.previous)
  expect(() => rollbackImage({ ...record, resetServiceTickets: true })).toThrow('结构兼容性')
  expect(() => rollbackImage({ ...record, previous: null })).toThrow('没有上一版')
  expect(() => rollbackImage({ ...record, previous: { ref: 'app:latest', id: previous } })).toThrow('无效')
})

it('分支、标签及手动发布统一经过验证与最终镜像门禁，不再独立推送', () => {
  const workflow = (name: string) => readFileSync(join(repositoryRoot, '.github/workflows', name), 'utf8')
  for (const file of ['ci.yml', 'work.yml']) {
    const code = workflow(file)
    expect(code).toContain('uses: ./.github/workflows/publish.yml')
    expect(code).toContain("'.github/workflows/**'")
    expect(code).toContain('workflow_dispatch:')
    expect(code).not.toContain('build-push-action')
  }
  expect(workflow('ci.yml')).toContain("tags: ['v*']")
  const code = workflow('publish.yml')
  expect(code).toContain('needs: [verify, visual, documents]')
  expect(code).toContain('needs: configuration')
  expect(code).toContain('Missing SIXLABORS_LICENSE')
  expect(code).toContain('Missing DOCKER_PASSWORD')
  expect(code).toContain('uses: ./.github/workflows/integration-tests.yml')
  expect(code).toContain('uses: ./.github/workflows/ui-regression.yml')
  expect(code).toContain('needs: [candidate, image-smoke]')
  expect(code).toContain('build-args: INSTALL_SATORI=true')
  expect(code).toContain('ubuntu-24.04-arm')
  expect(code).toContain('cancel-in-progress: false')
  expect(code).not.toContain('ghcr-cleanup-action')
  expect(code.slice(code.indexOf('\n  promote:'))).not.toContain('build-push-action')
})

function imageSmoke(overrides: NodeJS.ProcessEnv = {}) {
  const root = directory()
  const log = join(root, 'docker.log')
  writeFileSync(
    join(root, 'bash'),
    '#!/bin/sh\ncase "$*" in *--check-browser*) exit 0;; *scripts/deployment-smoke.ts*) exit "${MOCK_SMOKE_EXIT:-0}";; esac\nexit 0\n',
    { mode: 0o700 }
  )
  writeFileSync(
    join(root, 'docker'),
    `#!/bin/sh
printf '%s\\n' "$*" >> "$MOCK_DOCKER_LOG"
case "$*" in
  *io.platform.install-satori*) echo true;;
  *org.opencontainers.image.revision*) echo "$EXPECTED_REVISION";;
  *'{{.Os}}/{{.Architecture}}'*) echo linux/amd64;;
  *'{{.Id}}'*|*'{{.Image}}'*) echo "$MOCK_IMAGE_ID";;
  *' up '*) case "$PLATFORM_TEST_ADMIN_PASSWORD" in *[A-Z]*) ;; *) exit 88;; esac; exit "\${MOCK_START_EXIT:-0}";;
  *' port app '*) echo 127.0.0.1:12345;;
  *' ps -q app'*) echo isolated-container;;
  *' logs '*) echo "$PLATFORM_TEST_ADMIN_PASSWORD";;
esac
`,
    { mode: 0o700 }
  )
  const result = spawnSync('/bin/bash', [join(repositoryRoot, 'scripts/test-image.sh')], {
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      ...process.env,
      PATH: `${root}:${process.env.PATH}`,
      IMAGE: digest,
      MOCK_IMAGE_ID: digest,
      EXPECTED_REVISION: sourceIdentity(repositoryRoot).commit,
      VERIFY_ARTIFACT_DIR: root,
      MOCK_DOCKER_LOG: log,
      ...overrides,
    },
  })
  return { result, log: readFileSync(log, 'utf8'), root }
}

it('最终镜像隔离启动和登录失败均传递非零，退出仅清理本次容器', () => {
  for (const overrides of [{}, { MOCK_START_EXIT: '5' }, { MOCK_SMOKE_EXIT: '9' }]) {
    const { result, log, root } = imageSmoke(overrides)
    expect(result.status, result.stderr).toBe(Number(overrides.MOCK_START_EXIT ?? overrides.MOCK_SMOKE_EXIT ?? 0))
    expect(log).toContain('down --timeout 3 --volumes --remove-orphans')
    expect(log).toContain('-p platform-image-')
    expect(log).not.toMatch(/(?:^|\s)(?:prune|build)(?:\s|$)/)
    expect(readFileSync(join(root, 'image-services.log'), 'utf8')).toContain('[REDACTED]')
  }
})

const deployScript = join(repositoryRoot, 'scripts/deploy.sh')

it('部署要求显式选择环境目录并在缺少配置时提前退出', () => {
  const root = directory()
  for (const [args, message] of [
    [[], '--env-dir'],
    [['--env-dir', root], 'compose.yml'],
  ] as const) {
    const result = spawnSync('/bin/bash', [deployScript, ...args], { encoding: 'utf8', timeout: 5_000 })
    expect(result.status, result.stderr).toBe(2)
    expect(result.stderr).toContain(message)
    expect(readdirSync(root)).toEqual([])
  }
})

it('部署回退核对镜像归属与身份、保留数据库并再次冒烟，失败如实记录', () => {
  for (const [imageRepository, smokeExit] of [
    ['platform-main-8081-app', '0'],
    ['platform-main-8081-app', '9'],
    ['platform-other-8082-app', '0'],
  ]) {
    const root = directory()
    const records = join(root, 'deployments')
    mkdirSync(records)
    const original = '20261207T120000Z-1'
    writeFileSync(
      join(records, `${original}.json`),
      JSON.stringify({
        previous: { ref: `${imageRepository}:123-previous`, id: previous },
        resetServiceTickets: false,
      })
    )
    writeFileSync(join(root, 'compose.yml'), '')
    writeFileSync(join(root, '.env'), '')
    writeFileSync(
      join(root, 'bash'),
      '#!/bin/sh\ncase "$*" in *--check-config*|*--check-browser*) exit 0;; *scripts/deployment-smoke.ts*) exit "$MOCK_SMOKE_EXIT";; esac\nexit 0\n',
      { mode: 0o700 }
    )
    const log = join(root, 'docker.log')
    const state = join(root, 'image-id')
    writeFileSync(state, digest)
    writeFileSync(
      join(root, 'docker'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "$MOCK_DOCKER_LOG"
case "$*" in
  *' config --format json') echo '{"services":{"app":{"image":"platform-main-8081-app:local"}}}';;
  *' ps -a -q app'*|*' ps -q app'*) echo isolated-container;;
  inspect*) cat "$MOCK_IMAGE_STATE";;
  *'image inspect'*) echo "$MOCK_PREVIOUS";;
  *'up -d --no-build --no-deps --wait app'*) printf '%s' "$MOCK_PREVIOUS" > "$MOCK_IMAGE_STATE";;
esac
`,
      { mode: 0o700 }
    )
    const result = spawnSync('/bin/bash', [deployScript, '--env-dir', root, '--rollback', original], {
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${root}:${process.env.PATH}`,
        CONFIRM_APPLICATION_ROLLBACK: '1',
        RESET_SERVICE_TICKETS: '0',
        MOCK_SMOKE_EXIT: smokeExit,
        MOCK_DOCKER_LOG: log,
        MOCK_IMAGE_STATE: state,
        MOCK_PREVIOUS: previous,
      },
    })
    const commands = readFileSync(log, 'utf8')
    if (imageRepository !== 'platform-main-8081-app') {
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('回退镜像不属于当前实例')
      expect(commands).not.toMatch(/image inspect| up /)
      expect(readFileSync(state, 'utf8')).toBe(digest)
      continue
    }
    expect(result.status, result.stderr).toBe(Number(smokeExit))
    const created = readdirSync(records).find((file) => file.endsWith('.json') && file !== `${original}.json`)!
    const record = JSON.parse(readFileSync(join(records, created), 'utf8'))
    expect(record).toMatchObject({
      operation: 'rollback',
      source: null,
      rollbackOf: join(records, `${original}.json`),
      candidate: { id: previous, ref: expect.stringMatching(/^platform-main-8081-app:.*-candidate$/) },
      previous: { id: digest, ref: expect.stringMatching(/^platform-main-8081-app:.*-previous$/) },
      status: smokeExit === '0' ? 'passed' : 'failed',
      exitCode: Number(smokeExit),
    })
    expect(commands).toContain(`--env-file ${root}/.env -f ${root}/compose.yml config --quiet`)
    expect(commands).not.toMatch(/DROP TABLE| down | exec |build app/)
    expect(readFileSync(state, 'utf8')).toBe(previous)
  }
})
