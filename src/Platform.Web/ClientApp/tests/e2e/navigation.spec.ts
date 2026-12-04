import { expect, test, type Page } from '@playwright/test'
import { loginAdmin } from './helpers'

const sidebarSelector = '[data-modal-workspace-sidebar]'
const overlaySelector = '.mantine-LoadingOverlay-root'

const schemeCases = ['light', 'dark'] as const

const authRoutes = [
  ['login', '登录'],
  ['register', '注册'],
  ['recovery', '找回帐号'],
  ['reset', '重置密码'],
  ['confirm', '邮箱验证'],
  ['verify', '账户验证'],
  ['pending', '等待邮箱验证'],
] as const

async function switchRoute(page: Page, path: string) {
  // Exercise the SPA's route transition without reloading, including routes without a sidebar link.
  await page.evaluate((target) => {
    const state = { ...window.history.state, usr: null, key: `route-audit-${target}` }
    window.history.replaceState(state, '', target)
    window.dispatchEvent(new PopStateEvent('popstate', { state }))
  }, path)
}

for (const scheme of schemeCases) {
  test.describe(`导航布局：${scheme}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    })

    test('后台和公共页面共用稳定的侧栏与内容宽度', async ({ page }) => {
      await loginAdmin(page)
      const main = page.getByRole('main')
      await expect(main).toBeVisible()
      const sidebar = page.locator(sidebarSelector)
      await expect(sidebar).toBeVisible()
      const mainElement = (await main.elementHandle())!
      const sidebarElement = (await sidebar.elementHandle())!
      const widths = [(await main.boundingBox())!.width, (await sidebar.boundingBox())!.width]
      await page.evaluate((selector) => {
        document.body.dataset.navOverlays = '0'
        new MutationObserver((records) => {
          for (const { addedNodes } of records) {
            for (const node of addedNodes) {
              if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
                document.body.dataset.navOverlays = '1'
              }
            }
          }
        }).observe(document.querySelector('main')!, { childList: true, subtree: true })
      }, overlaySelector)

      const response = await page.request.get('/api/posts')
      expect(response.ok()).toBeTruthy()
      const posts: { id: string; title: string }[] = await response.json()
      expect(posts.length).toBeGreaterThan(0)
      const post = posts[0]
      expect(post.id).toHaveLength(8)

      const routes: [string, () => Promise<void>][] = [
        ['/admin/roles', () => expect(main.getByRole('heading', { name: '全部角色' })).toBeVisible()],
        ['/admin/permissions', () => expect(main.getByRole('cell', { name: 'posts.create' })).toBeVisible()],
        ['/admin/users', () => expect(main.getByRole('cell', { name: /xiaoshae/ })).toBeVisible()],
        ['/admin/logs', () => expect(main.getByRole('columnheader', { name: '信息' })).toBeVisible()],
        ['/admin/settings', () => expect(main.getByLabel('平台名称')).toBeVisible()],
        ['/about', () => expect(main.getByRole('heading', { name: '相关资源' })).toBeVisible()],
        [
          '/reports',
          async () => {
            await expect(main.getByRole('heading', { name: '日报', exact: true })).toBeVisible()
            const reports = main.getByRole('article')
            await expect(reports).toHaveCount(60)
            const authorGroup = main.getByRole('region', { name: '周雨彤', exact: true }).first()
            await expect(authorGroup.getByRole('heading', { name: '周雨彤' })).toHaveCount(1)
            await expect(authorGroup.getByRole('article')).toHaveCount(2)
            await expect(reports.nth(2)).toHaveAccessibleName('周雨彤')
            await expect(reports.nth(3)).toHaveAccessibleName('周雨彤')
            await expect(reports.nth(2).locator('time')).toHaveText('2026年12月03日')
            await expect(reports.nth(3).locator('time')).toHaveText('2026年12月02日')
            const report = reports.filter({ hasText: 'FW-20261203-018' })
            await expect(report.locator('time')).toHaveText('2026年12月03日')
            await expect(report.getByRole('listitem')).toHaveCount(3)
            await expect(
              report.getByText('已在工单补充排查过程和核对结果，明早继续观察自动同步。', { exact: false })
            ).toBeVisible()
            await expect(report.getByRole('heading', { name: '明日目标' })).toBeVisible()
          },
        ],
        [
          '/reports?tab=weekly',
          async () => {
            await expect(main.getByRole('heading', { name: '周报', exact: true })).toBeVisible()
            await expect(main.getByRole('article')).toHaveCount(8)
            await expect(main.getByRole('article').first().locator('time')).toHaveText('2026年11月23日 – 11月29日')
          },
        ],
        ['/posts', () => expect(main.getByRole('heading', { name: post.title, exact: true }).first()).toBeVisible()],
        [`/posts/${post.id}`, () => expect(main.getByRole('heading', { name: post.title, exact: true })).toBeVisible()],
        [`/posts/${post.id}/edit`, () => expect(main.getByLabel('文章标题')).toHaveValue(post.title)],
        ['/posts/new/edit', () => expect(main.getByLabel('文章标题')).toHaveValue('')],
        ['/account/profile', () => expect(main.getByRole('button', { name: '保存个人信息' })).toBeVisible()],
        ['/404', () => expect(main.getByRole('heading', { name: '页面不存在' })).toBeVisible()],
        ['/', () => expect(main.getByRole('heading', { name: 'YIIXCRM', exact: true })).toBeVisible()],
      ]

      for (const [path, ready] of routes) {
        await test.step(path, async () => {
          await switchRoute(page, path)
          await ready()
          await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
          expect(await mainElement.evaluate((el) => el === document.querySelector('main'))).toBe(true)
          expect(
            await sidebarElement.evaluate((el, selector) => el === document.querySelector(selector), sidebarSelector)
          ).toBe(true)
          expect(Math.abs((await main.boundingBox())!.width - widths[0])).toBeLessThanOrEqual(1)
          expect(Math.abs((await sidebar.boundingBox())!.width - widths[1])).toBeLessThanOrEqual(1)
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
          expect(overflow).toBeLessThanOrEqual(1)
          await expect(page.locator('body')).toHaveAttribute('data-nav-overlays', '0')
        })
      }
      await expect(page.locator('html')).toHaveCSS('scrollbar-gutter', 'stable')
    })

    test('独立账号页面没有侧栏或整页数据遮罩', async ({ page }) => {
      for (const [path, title] of authRoutes) {
        await test.step(path, async () => {
          await page.goto(`/account/${path}`)
          await expect(page).toHaveTitle(`${title} - YIIXCRM`)
          await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
          await expect(page.locator(sidebarSelector)).toHaveCount(0)
          await expect(page.locator(overlaySelector)).toHaveCount(0)
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
        })
      }
    })
  })
}
