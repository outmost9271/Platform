import { expect, test, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/utils/breakpoints'
import { loginAdmin } from './helpers'

const sidebarSelector = '[data-modal-workspace-sidebar]'
const overlaySelector = '.mantine-LoadingOverlay-root'

const schemeCases = ['light', 'dark'] as const

test('从桌面侧栏进入汇报，标签键盘切换并关联当前面板', async ({ page }) => {
  await loginAdmin(page)
  const sidebar = page.locator(sidebarSelector)
  await expect(sidebar.getByRole('button', { name: '切换页面语言' })).toBeVisible()
  const theme = sidebar.getByRole('button', { name: '切换到深色主题' })
  await theme.click()
  await expect(sidebar.getByRole('button', { name: '切换到浅色主题' })).toBeVisible()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  const item = (name: string) => sidebar.getByRole('link', { name, exact: true })
  await expect(item('主页')).toHaveAttribute('aria-current', 'location')
  await expect(item('主页')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(item('文章')).toHaveAttribute('href', '/posts')
  await expect(item('关于')).toHaveAttribute('href', '/about')
  await expect(item('项目管理')).toHaveAttribute('href', '/projects')
  await item('汇报').click()
  await expect(page).toHaveURL(/\/reports$/)
  await expect(page.getByRole('menu')).toHaveCount(0)

  const list = page.getByRole('tablist', { name: '汇报', exact: true })
  const reports = list.getByRole('tab', { name: '日报与周报' })
  const tickets = list.getByRole('tab', { name: '服务工单' })
  const centers = await reports.evaluate((tab) => {
    const icon = tab.querySelector('svg')!.getBoundingClientRect()
    const label = tab.querySelector('span:last-child:not(:only-child)')!.getBoundingClientRect()
    return [icon.y + icon.height / 2, label.y + label.height / 2]
  })
  expect(Math.abs(centers[0] - centers[1])).toBeLessThan(1)
  await reports.focus()
  for (const [key, selected, other] of [
    ['ArrowRight', tickets, reports],
    ['Home', reports, tickets],
    ['ArrowLeft', tickets, reports],
    ['ArrowRight', reports, tickets],
    ['End', tickets, reports],
  ] as const) {
    await page.keyboard.press(key)
    await expect(selected).toBeFocused()
    await expect(selected).toHaveAttribute('aria-selected', 'true')
    await expect(selected).toHaveAttribute('tabindex', '0')
    await expect(other).toHaveAttribute('aria-selected', 'false')
    await expect(other).toHaveAttribute('tabindex', '-1')
    const panel = page.getByRole('tabpanel', { name: (await selected.innerText()).trim(), exact: true })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('tablist', { name: '汇报' })).toHaveCount(0)
    await expect(selected).toHaveAttribute('aria-controls', (await panel.getAttribute('id'))!)
    await expect(panel).toHaveAttribute('aria-labelledby', (await selected.getAttribute('id'))!)
  }
  await expect(page).toHaveURL(/section=service-tickets/)
  await expect(page.getByRole('tabpanel', { name: '服务工单' }).getByRole('button', { name: '新增服务工单' }).first()).toBeVisible()
  await expect(item('汇报')).toHaveAttribute('aria-current', 'location')
})

test('从侧栏进入市场工作，切换计划标签后刷新和后退保持正确选中项', async ({ page }) => {
  await page.goto('/')
  const marketing = page.locator(sidebarSelector).getByRole('link', { name: '市场工作' })
  await marketing.click()
  await expect(page).toHaveURL('/marketing')
  await expect(marketing).toHaveAttribute('aria-current', 'location')
  const tabs = page.getByRole('tablist', { name: '市场工作' })
  const board = tabs.getByRole('tab', { name: '计划看板' })
  const plans = tabs.getByRole('tab', { name: '周与月计划' })
  await expect(board).toHaveAttribute('aria-selected', 'true')
  await board.press('ArrowRight')
  await expect(plans).toBeFocused()
  await expect(page).toHaveURL('/marketing?tab=weekly-monthly')
  await page.reload()
  await expect(plans).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: '周与月计划' })).toBeAttached()
  await page.goBack()
  await expect(board).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: '计划看板' })).toBeAttached()
})

test('桌面二级导航只有一项文字折行时，图标仍在同一排', async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await page.goto('/reports')
  const reports = page.getByRole('tab', { name: '日报与周报' })
  const tickets = page.getByRole('tab', { name: '服务工单' })
  const label = reports.getByText('日报与周报', { exact: true })
  // 仅限制一项的文字宽度，稳定覆盖长译文，不依赖浏览器的回退字体。
  await label.evaluate((el) => { el.style.maxInlineSize = '3em' })
  expect((await label.boundingBox())!.height).toBeGreaterThan((await tickets.getByText('服务工单').boundingBox())!.height)
  const first = (await reports.locator('svg').boundingBox())!
  const second = (await tickets.locator('svg').boundingBox())!
  expect(Math.abs(first.y + first.height / 2 - (second.y + second.height / 2))).toBeLessThan(1)
})

test('个人主题的色盘始终匹配当前实际生效的品牌', async ({ page }) => {
  await page.route('**/api/config', (route) => route.fulfill({ json: { title: 'YIIXCRM', customTheme: '#6655CC' } }))
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await page.goto('/')
  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '个人主题颜色' }).click()
  const dialog = page.getByRole('dialog', { name: '个人主题颜色' })
  const sample = dialog.locator('.mantine-ColorSwatch-colorOverlay').nth(6)
  await expect(sample).toHaveCSS('background-color', 'rgb(84, 66, 199)')
  await dialog.getByRole('radio', { name: '默认', exact: true }).click()
  await expect(sample).toHaveCSS('background-color', 'rgb(24, 203, 158)')
  await dialog.getByRole('radio', { name: '管理员提供' }).click()
  await expect(sample).toHaveCSS('background-color', 'rgb(84, 66, 199)')
})

test('方向键切换受离开确认保护，继续编辑保留日报和原面板', async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/reports')
  const panel = page.getByRole('tabpanel', { name: '日报与周报' })
  const target = panel.getByLabel('明日目标')
  await target.fill('保留我的键盘输入')
  const reports = page.getByRole('tab', { name: '日报与周报' })
  await reports.press('ArrowRight')
  const confirm = page.getByRole('dialog', { name: '放弃未提交的修改？' })
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: '继续编辑' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(reports).toHaveAttribute('aria-selected', 'true')
  await expect(target).toHaveValue('保留我的键盘输入')
  await expect(page).toHaveURL(/\/reports$/)
})

test('后台和项目跨路由切换后焦点仍在激活的二级标签', async ({ page }) => {
  await loginAdmin(page)
  for (const [start, from, key, to, destination] of [
    ['/admin/users', '用户管理', 'End', '权限目录', '/admin/permissions'],
    ['/projects/new', '项目列表', 'ArrowRight', '线索池', '/projects/leads'],
  ]) {
    await page.goto(start)
    await page.getByRole('tab', { name: from, exact: true }).press(key)
    await expect(page).toHaveURL(destination)
    const current = page.getByRole('tab', { name: to, exact: true })
    await expect(current).toBeFocused()
    await expect(current).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel', { name: to, exact: true })).toBeVisible()
  }
})

test('认证标志、文章阅读与侧栏返回均为独立的原生链接', async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  const post = { id: 'ab12cd34', title: '键盘阅读文章', summary: '文章摘要 [相关链接](/about)', content: '正文' }
  await page.route('**/api/posts/latest', (route) => route.fulfill({ json: [post] }))
  await page.route(`**/api/posts/${post.id}`, (route) => route.fulfill({ json: post }))
  await page.route('**/api/account/profile', (route) =>
    route.fulfill({ json: { userId: 'author', role: 'User', permissions: ['posts.update'] } })
  )
  await page.goto('/account/login')
  const home = page.getByRole('link', { name: /YIIXCRM.*主页/ })
  await expect(home).toHaveAttribute('href', '/')
  await home.press('Enter')
  await expect(page).toHaveURL('/')
  const read = page.getByRole('link', { name: post.title, exact: true })
  await expect(read).toHaveAttribute('href', `/posts/${post.id}`)
  await expect(read.locator('a, button')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '相关链接' })).toHaveAttribute('href', '/about')
  await expect(page.getByRole('link', { name: '编辑文章' })).toHaveAttribute('href', `/posts/${post.id}/edit`)
  await expect(page.getByRole('button', { name: '置顶文章' })).toBeVisible()
  await page.getByRole('button', { name: '账号菜单' }).press('Tab')
  await expect(read).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`/posts/${post.id}`)
  await expect(page.getByRole('heading', { name: post.title })).toBeVisible()
  await home.press('Enter')
  await expect(page).toHaveURL('/')
})

test('减少动态效果时首页副标题保留静态光标', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const cursor = page.getByRole('heading', { name: /^>/ }).getByText('_', { exact: true })
  await expect(cursor).toBeVisible()
  await expect(cursor).toHaveCSS('animation-name', 'none')
  await expect(cursor).toHaveCSS('opacity', '1')
})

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
        ['/admin/users', () => expect(main.getByRole('cell', { name: /^小沙鳄Crocodile\s*（xiaoshae）$/ })).toBeVisible()],
        ['/admin/logs', () => expect(main.locator('thead').getByText('信息', { exact: true })).toBeVisible()],
        ['/admin/settings', () => expect(main.getByLabel('平台名称')).toBeVisible()],
        ['/about', () => expect(main.getByRole('heading', { name: '相关资源' })).toBeVisible()],
        [
          '/reports',
          async () => {
            await expect(main.getByRole('heading', { name: '日报', exact: true })).toBeVisible()
            const composer = main.getByRole('region', { name: /^(新增|编辑)日报$/ })
            // On a non-working day the label also contains the date reminder button.
            await expect(composer.getByRole('button', { name: /^日期(?: 日期提醒)?$/ })).toHaveText(
              /^\d{4}年\d{2}月\d{2}日$/
            )
            await expect(main.getByRole('radiogroup', { name: '阅读范围' }).getByRole('radio', { name: '日报' })).toBeChecked()
            await expect(main.getByRole('note')).toHaveText('跟进内容将在相关业务模块接入后自动引用。')
            await expect(composer.getByRole('region', { name: '跟进内容' })).toHaveCount(0)
          },
        ],
        [
          '/reports?tab=weekly',
          async () => {
            await expect(main.getByRole('heading', { name: '周报', exact: true })).toBeVisible()
            await expect(main.getByRole('radiogroup', { name: '阅读范围' }).getByRole('radio', { name: '周报' })).toBeChecked()
            await expect(main.getByText('跟进内容将在相关业务模块接入后自动引用。')).toBeVisible()
          },
        ],
        ['/posts', () => expect(main.getByRole('link', { name: post.title, exact: true }).first()).toBeVisible()],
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
