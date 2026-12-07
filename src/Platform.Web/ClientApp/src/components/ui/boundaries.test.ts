import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

it('共享UI和通用日期不反向导入业务组件或页面样式', () => {
  const directory = new URL('./', import.meta.url)
  const files = readdirSync(directory)
    .filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))
    .map((name) => new URL(name, directory))
  files.push(new URL('../WorkDatePickerInput.tsx', import.meta.url))
  for (const file of files) {
    const code = readFileSync(file, 'utf8')
    expect(code, file.pathname).not.toMatch(
      /from\s+['"]@Components\/(admin|customers|productLines|reports|serviceTickets)\//
    )
    expect(code, file.pathname).not.toMatch(/from\s+['"]@Styles\/(DailyReports|Customers|Users)\.module\.css/)
  }
})
