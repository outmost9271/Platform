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
        ['/admin/users', () => expect(main.getByRole('cell', { name: /小沙鳄Crocodile.*xiaoshae/ })).toBeVisible()],
        ['/admin/logs', () => expect(main.locator('thead').getByText('信息', { exact: true })).toBeVisible()],
        ['/admin/settings', () => expect(main.getByLabel('平台名称')).toBeVisible()],
        ['/about', () => expect(main.getByRole('heading', { name: '相关资源' })).toBeVisible()],
        [
          '/reports',
          async () => {
            await expect(main.getByRole('heading', { name: '日报', exact: true })).toBeVisible()
            const composer = main.getByRole('region', { name: /^(新增|编辑)日报$/ })
            await expect(composer.getByRole('button', { name: '日期', exact: true })).toHaveText(
              /^\d{4}年\d{2}月\d{2}日$/
            )
            await expect(composer.getByRole('region', { name: '跟进内容' }).getByRole('listitem')).toHaveCount(1)
          },
        ],
        [
          '/reports?tab=weekly',
          async () => {
            await expect(main.getByRole('heading', { name: '周报', exact: true })).toBeVisible()
            await expect(main.getByText('跟进内容将在相关业务模块接入后自动引用。').first()).toBeVisible()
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
