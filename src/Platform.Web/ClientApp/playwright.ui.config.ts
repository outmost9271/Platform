import { defineConfig } from '@playwright/test'

const updating = process.argv.some((value) => value.startsWith('--update-snapshots'))
if (process.env.CI && updating) throw new Error('持续集成只比较基线，不接受截图更新。')
if (updating && process.env.UI_BASELINE_ENV !== 'playwright-1.56.1-noble') {
  throw new Error('请在固定的 Playwright 1.56.1 noble 环境中显式更新基线，见 docs/design/visual-regression.md。')
}

const variants = [
  { name: 'light-desktop', scheme: 'light', brand: 'default', width: 1280, height: 900 },
  { name: 'dark-desktop', scheme: 'dark', brand: 'default', width: 1280, height: 900 },
  { name: 'custom-light', scheme: 'light', brand: 'custom', width: 1280, height: 900 },
  { name: 'custom-dark', scheme: 'dark', brand: 'custom', width: 1280, height: 900 },
  { name: 'light-mobile', scheme: 'light', brand: 'default', width: 360, height: 800 },
  { name: 'custom-mobile', scheme: 'light', brand: 'custom', width: 360, height: 800 },
  { name: 'dark-short', scheme: 'dark', brand: 'default', width: 1024, height: 560 },
] as const

export default defineConfig({
  testDir: './tests/ui',
  testMatch: '**/*.spec.ts',
  snapshotPathTemplate: '{testDir}/baselines/{projectName}/{arg}{ext}',
  outputDir: './test-results/ui',
  reporter: [['list'], ['html', { outputFolder: 'playwright-report/ui', open: 'never' }]],
  updateSnapshots: 'none',
  forbidOnly: !!process.env.CI,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css', threshold: 0.2, maxDiffPixels: 50 },
  },
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:63010',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    contextOptions: { reducedMotion: 'reduce', deviceScaleFactor: 1 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: variants.map((variant) => ({
    name: variant.name,
    metadata: { scheme: variant.scheme, brand: variant.brand },
    use: { viewport: { width: variant.width, height: variant.height }, colorScheme: variant.scheme },
  })),
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --config vite.showcase.config.mts',
    url: 'http://127.0.0.1:63010/ui-showcase.html',
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
