import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { repositoryRoot } from './check-toolchain.ts'
import { sourceIdentity } from './verify.ts'

export function writeRecord(path: string, record: unknown) {
  mkdirSync(resolve(path, '..'), { recursive: true, mode: 0o700 })
  writeFileSync(`${path}.tmp`, JSON.stringify(record, null, 2), { mode: 0o600 })
  chmodSync(`${path}.tmp`, 0o600)
  renameSync(`${path}.tmp`, path)
}

export interface Registry {
  digest(image: string): string | null
  copy(source: string, target: string): void
}
const digestPattern = /^sha256:[a-f0-9]{64}$/
const repositoryPattern = '(?:[a-z0-9.-]+(?::[0-9]+)?/)?[a-z0-9._/-]+'
export function promoteImage(
  options: {
    image: string
    tags: string[]
    run: string
    commit: string
    output: string
    configuration?: 'Debug' | 'Release'
    source?: { commit: string; dirty: boolean }
  },
  registry: Registry
) {
  const { image, tags, run, commit, output } = options
  if (!new RegExp(`^${repositoryPattern}@sha256:[a-f0-9]{64}$`).test(image))
    throw new Error('候选镜像必须使用仓库摘要。')
  if (!/^\d+-\d+$/.test(run) || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('发布身份无效。')
  if (!tags.length || tags.some((tag) => !new RegExp(`^${repositoryPattern}:[\\w.-]+$`).test(tag)))
    throw new Error('发布标签无效。')
  if (new Set(tags).size !== tags.length) throw new Error('发布标签重复。')
  const expected = image.split('@')[1]
  const record = {
    image,
    commit,
    configuration: options.configuration ?? 'Release',
    source: options.source ?? null,
    installSatori: true,
    run,
    startedAt: new Date().toISOString(),
    endedAt: null as string | null,
    status: 'running',
    tags: tags.map((tag) => ({
      tag,
      previousDigest: null as string | null,
      backup: null as string | null,
      promoted: false,
    })),
  }
  const save = () => writeRecord(resolve(output, 'publication.json'), record)
  save()
  try {
    if (registry.digest(image) !== expected) throw new Error('候选摘要核对失败。')
    // Back up every existing target before changing any public tag.
    for (const item of record.tags) {
      item.previousDigest = registry.digest(item.tag)
      if (item.previousDigest) {
        if (!digestPattern.test(item.previousDigest)) throw new Error('上一版摘要无效。')
        const separator = item.tag.lastIndexOf(':')
        const repository = item.tag.slice(0, separator)
        const tag = item.tag.slice(separator + 1)
        item.backup = `${repository}:rollback-${run}-${tag}`
        if (item.backup.slice(item.backup.lastIndexOf(':') + 1).length > 128) throw new Error('回退标签过长。')
        save()
        registry.copy(`${repository}@${item.previousDigest}`, item.backup)
        if (registry.digest(item.backup) !== item.previousDigest) throw new Error('上一版保留失败。')
      }
      save()
    }
    for (const item of record.tags) {
      registry.copy(image, item.tag)
      if (registry.digest(item.tag) !== expected) throw new Error('发布摘要与已验证候选不一致。')
      item.promoted = true
      save()
    }
    record.status = 'passed'
    record.endedAt = new Date().toISOString()
    save()
  } catch (error) {
    record.status = 'failed'
    record.endedAt = new Date().toISOString()
    save()
    throw error
  }
  return record
}

const registry: Registry = {
  digest(image) {
    const result = spawnSync('docker', ['buildx', 'imagetools', 'inspect', image, '--format', '{{.Manifest.Digest}}'], {
      encoding: 'utf8',
    })
    if (result.status !== 0) {
      if (/manifest unknown|not found|no such manifest/i.test(result.stderr)) return null
      throw new Error('读取远端镜像摘要失败。')
    }
    const digest = result.stdout.trim()
    if (!digestPattern.test(digest)) throw new Error('远端镜像摘要格式无效。')
    return digest
  },
  copy(source, target) {
    const result = spawnSync(
      'docker',
      ['buildx', 'imagetools', 'create', '--prefer-index=false', '--tag', target, source],
      { stdio: 'inherit' }
    )
    if (result.status !== 0) throw new Error('复制镜像清单失败。')
  },
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const source = sourceIdentity(repositoryRoot)
    if (process.env.CI === 'true' && (source.dirty || source.commit !== process.env.GITHUB_SHA))
      throw new Error('发布工作区与待发布提交不一致。')
    const configuration = process.env.CONFIGURATION ?? 'Release'
    if (configuration !== 'Debug' && configuration !== 'Release') throw new Error('发布编译配置无效。')
    promoteImage(
      {
        source,
        configuration,
        image: process.env.IMAGE ?? '',
        tags: (process.env.RELEASE_TAGS ?? '')
          .split('\n')
          .map((tag) => tag.trim())
          .filter(Boolean),
        run: `${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
        commit: process.env.GITHUB_SHA ?? '',
        output: process.env.VERIFY_ARTIFACT_DIR ?? '.artifacts/publication',
      },
      registry
    )
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
