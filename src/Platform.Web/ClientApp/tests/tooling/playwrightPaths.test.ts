import type { JSONReport, JSONReportSuite } from '@playwright/test/reporter'
import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { clientRoot } from '../../../../../scripts/lib/check-toolchain'

// Playwright builds result paths from the file, describe groups, test title and project (not tags).
function checkSuite(suite: JSONReportSuite) {
  expect(suite.title, suite.file).toMatch(/^[A-Za-z0-9_./-]+$/)
  for (const spec of suite.specs) {
    expect(spec.title, `${spec.file}:${spec.line} 请将中文说明放入 tag`).toMatch(/^[A-Za-z0-9_.-]+$/)
  }
  suite.suites?.forEach(checkSuite)
}

it.each(['playwright.config.ts', 'playwright.ui.config.ts'])('%s 展开后的测试路径只使用英文标识', (config) => {
  const output = execFileSync(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', '--config', config, '--list', '--reporter=json', '--forbid-only'],
    { cwd: clientRoot, encoding: 'utf8', stdio: 'pipe', maxBuffer: 8 * 1024 * 1024, timeout: 25_000 }
  )
  const report: JSONReport = JSON.parse(output)
  expect(report.suites.length).toBeGreaterThan(0)
  for (const project of report.config.projects) expect(project.name).toMatch(/^[A-Za-z0-9_.-]*$/)
  report.suites.forEach(checkSuite)
}, 30_000)
