import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

it('共享UI和通用日期不反向导入业务组件或页面样式', () => {
  const directory = new URL('./', import.meta.url)
  const files = readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))
    .map((name) => new URL(name, directory))
  expect(files.map((file) => file.pathname)).toContain(new URL('./WorkDatePickerInput.tsx', directory).pathname)
  for (const file of files) {
    const code = readFileSync(file, 'utf8')
    expect(code, file.pathname).not.toMatch(/from\s+['"]@(?:Features\/|App\/|Hooks\/|Api['"]|Shared\/api\/)/)
  }
})
