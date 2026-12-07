import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { repositoryRoot } from './check-toolchain.ts'
import { writeRecord } from './publication.ts'
import { sourceIdentity } from './verify.ts'

export interface DeploymentImage {
  ref: string
  id: string
}
export interface DeploymentRecord {
  operation: 'update' | 'rollback'
  configuration: 'Debug'
  source: { commit: string; dirty: boolean } | null
  previous: DeploymentImage | null
  candidate: DeploymentImage
  resetServiceTickets: boolean
  status: 'running' | 'passed' | 'failed'
  startedAt: string
  endedAt?: string
  exitCode?: number
  rollbackOf?: string
}
function validateImage(image: DeploymentImage) {
  if (
    !/^[a-z0-9]+(?:[._-]+[a-z0-9]+)*:[a-zA-Z0-9-]+-(?:previous|candidate)$/.test(image.ref) ||
    !/^sha256:[a-f0-9]{64}$/.test(image.id)
  )
    throw new Error('部署镜像记录无效。')
  return image
}
export function rollbackImage(record: DeploymentRecord) {
  if (typeof record.resetServiceTickets !== 'boolean') throw new Error('部署记录缺少数据重建边界。')
  if (record.resetServiceTickets) throw new Error('专项重建涉及数据变化，需先核对结构兼容性，不执行直接回退。')
  if (!record.previous) throw new Error('该部署没有上一版应用。')
  return validateImage(record.previous)
}
export function readDeployment(path: string) {
  return JSON.parse(readFileSync(path, 'utf8')) as DeploymentRecord
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [action, path, code] = process.argv.slice(2)
    if (!path) throw new Error('缺少部署记录路径。')
    if (action === 'create') {
      const env = process.env
      const rollbackOf = env.DEPLOY_ROLLBACK_OF
      const record: DeploymentRecord = {
        operation: rollbackOf ? 'rollback' : 'update',
        configuration: 'Debug',
        source: rollbackOf ? null : sourceIdentity(repositoryRoot),
        previous: env.DEPLOY_PREVIOUS_ID
          ? validateImage({ ref: env.DEPLOY_PREVIOUS_REF!, id: env.DEPLOY_PREVIOUS_ID })
          : null,
        candidate: validateImage({ ref: env.DEPLOY_CANDIDATE_REF!, id: env.DEPLOY_CANDIDATE_ID! }),
        resetServiceTickets: env.RESET_SERVICE_TICKETS === '1',
        status: 'running',
        startedAt: new Date().toISOString(),
        rollbackOf,
      }
      writeRecord(path, record)
    } else if (action === 'finish') {
      const record = readDeployment(path)
      const exitCode = Number(code)
      if (!Number.isInteger(exitCode) || exitCode < 0) throw new Error('部署退出码无效。')
      Object.assign(record, {
        exitCode,
        status: exitCode === 0 ? 'passed' : 'failed',
        endedAt: new Date().toISOString(),
      })
      writeRecord(path, record)
    } else if (action === 'rollback-ref' || action === 'rollback-id') {
      const image = rollbackImage(readDeployment(path))
      console.log(action === 'rollback-ref' ? image.ref : image.id)
    } else throw new Error('未知部署记录操作。')
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
