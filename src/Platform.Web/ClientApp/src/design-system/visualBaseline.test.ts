import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

const baseline = new URL('../../tests/ui/baselines/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('manifest.json', baseline), 'utf8')) as {
  status: string
  image: string
  projects: string[]
  snapshotsPerProject: number
  snapshotCount: number
  lexendSha256: string
}

it('候选基线具有明确审核状态，所有项目截图齐全，不拿缺失基线自动通过', () => {
  expect(['candidate-awaiting-owner-review', 'approved']).toContain(manifest.status)
  let count = 0
  for (const project of manifest.projects) {
    const files = readdirSync(new URL(`${project}/`, baseline)).filter((name) => name.endsWith('.png'))
    expect(files, project).toHaveLength(manifest.snapshotsPerProject)
    expect(files).toEqual(
      expect.arrayContaining(['select-open.png', 'calendar-open.png', 'form-dialog.png', 'form-saving.png'])
    )
    count += files.length
  }
  expect(count).toBe(manifest.snapshotCount)
})

it('固定字体没有被静默替换，持续集成和基线记录使用同一镜像', () => {
  const font = readFileSync(new URL('./fonts/lexend-latin.woff2', import.meta.url))
  expect(createHash('sha256').update(font).digest('hex')).toBe(manifest.lexendSha256)
  const workflow = readFileSync(new URL('../../../../../.github/workflows/ui-regression.yml', import.meta.url), 'utf8')
  expect(workflow).toContain(manifest.image)
  expect(workflow).not.toContain('--update-snapshots')
})
