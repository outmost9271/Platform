import { expect, test, type Page } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectReportPanel, loginAdmin, mockMember } from './helpers'

const sidebarSelector = '[data-modal-workspace-sidebar]'
const overlaySelector = '.mantine-LoadingOverlay-root'

const schemeCases = ['light', 'dark'] as const

function themeColor(page: Page, token: string) {
  return page.evaluate((name) => {
    const sample = document.createElement('span')
    sample.hidden = true
    sample.style.color = `var(${name})`
    document.body.append(sample)
    const color = getComputedStyle(sample).color
    sample.remove()
    return color
  }, token)
}

test('report-tabs', { tag: '@从桌面侧栏进入汇报，标签键盘切换并关联当前面板' }, async ({ page }) => {
  await loginAdmin(page)
  const sidebar = page.locator(sidebarSelector)
  await expect(sidebar.getByRole('button', { name: '切换页面语言' })).toBeVisible()
  const theme = sidebar.getByRole('button', { name: '切换到深色主题' })
  await theme.click()
  await expect(sidebar.getByRole('button', { name: '切换到浅色主题' })).toBeVisible()
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  const item = (name: string) => sidebar.getByRole('link', { name, exact: true })
  await expect(item('汇报')).toHaveAttribute('aria-current', 'location')
  await expect(item('汇报')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await item('YIIXCRM · 汇报').focus()
  for (const [name, href] of [
    ['市场计划', '/marketing'],
    ['项目管理', '/projects'],
    ['销售订单', '/sales-orders'],
    ['汇报', '/reports'],
    ['绩效管理', '/performance'],
    ['往来单位', '/customers'],
  ]) {
    await page.keyboard.press('Tab')
    await expect(item(name)).toBeFocused()
    await expect(item(name)).toHaveAttribute('href', href)
  }
  await expect(sidebar.getByRole('link', { name: /^(主页|文章|关于)$/ })).toHaveCount(0)
  await item('往来单位').click()
  await expect(page).toHaveURL('/customers')
  await item('汇报').click()
  await expect(page).toHaveURL(/\/reports$/)
  await expect(page.getByRole('menu')).toHaveCount(0)

  const list = page.getByRole('tablist', { name: '汇报', exact: true })
  const daily = list.getByRole('tab', { name: '日报', exact: true })
  const weekly = list.getByRole('tab', { name: '周报', exact: true })
  const tickets = list.getByRole('tab', { name: '服务工单' })
  const centers = await daily.evaluate((tab) => {
    const icon = tab.querySelector('svg')!.getBoundingClientRect()
    const label = tab.querySelector('span:last-child:not(:only-child)')!.getBoundingClientRect()
    return [icon.y + icon.height / 2, label.y + label.height / 2]
  })
  expect(Math.abs(centers[0] - centers[1])).toBeLessThan(1)
  await daily.focus()
  for (const [key, selected, other] of [
    ['ArrowRight', weekly, daily],
    ['ArrowRight', tickets, weekly],
    ['Home', daily, tickets],
    ['ArrowLeft', tickets, daily],
    ['ArrowRight', daily, tickets],
    ['End', tickets, daily],
  ] as const) {
    await page.keyboard.press(key)
    await expect(selected).toBeFocused()
    await expect(selected).toHaveAttribute('aria-selected', 'true')
    await expect(selected).toHaveAttribute('tabindex', '0')
    await expect(other).toHaveAttribute('aria-selected', 'false')
    await expect(other).toHaveAttribute('tabindex', '-1')
    const panel = page.getByRole('tabpanel', { name: (await selected.innerText()).trim(), exact: true })
    if (selected !== tickets) {
      await expect(page).toHaveURL(selected === daily ? '/reports' : '/reports?section=weekly')
      await expectReportPanel(page, selected === daily ? '日报' : '周报')
    } else await expect(panel).toBeVisible()
    await expect(panel.getByRole('tablist', { name: '汇报' })).toHaveCount(0)
    await expect(selected).toHaveAttribute('aria-controls', (await panel.getAttribute('id'))!)
    await expect(panel).toHaveAttribute('aria-labelledby', (await selected.getAttribute('id'))!)
  }
  await expect(page).toHaveURL('/reports?section=service-tickets')
  await expect(page.getByRole('tabpanel', { name: '服务工单' }).getByRole('button', { name: '新增服务工单' }).first()).toBeVisible()
  await expect(item('汇报')).toHaveAttribute('aria-current', 'location')
})

test('partner-tabs', { tag: '@往来单位共用侧栏入口，依次为客户、渠道、供应商，刷新和后退保持选中项' }, async ({ page }) => {
  await loginAdmin(page)
  const sidebar = page.locator(sidebarSelector)
  const entry = sidebar.getByRole('link', { name: '往来单位', exact: true })
  await expect(sidebar.getByRole('link', { name: /^(客户|渠道|供应商)(管理)?$/ })).toHaveCount(0)
  await expect(entry).toHaveAttribute('href', '/customers')
  await entry.click()
  const tabs = page.getByRole('tablist', { name: '往来单位' })
  await expect(tabs.getByRole('tab')).toHaveText(['客户', '渠道', '供应商'])
  const current = tabs.getByRole('tab', { selected: true })
  await expect(current).toHaveText('客户')
  await current.press('ArrowRight')
  await expect(page).toHaveURL('/channels')
  await expect(current).toHaveText('渠道')
  await expect(current).toBeFocused()
  await expect(entry).toHaveAttribute('aria-current', 'location')
  await current.press('ArrowRight')
  await expect(page).toHaveURL('/suppliers')
  await expect(current).toHaveText('供应商')
  await expect(current).toBeFocused()
  await expect(entry).toHaveAttribute('aria-current', 'location')
  await page.reload()
  await expect(current).toHaveText('供应商')
  await expect(page.getByRole('tabpanel', { name: '供应商' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/channels')
  await expect(current).toHaveText('渠道')
  await expect(page.getByRole('tabpanel', { name: '渠道' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/customers')
  await expect(current).toHaveText('客户')
  await expect(entry).toHaveAttribute('aria-current', 'location')
})

test('plan-history', { tag: '@从侧栏进入市场计划，切换计划标签后刷新和后退保持正确选中项' }, async ({ page }) => {
  await loginAdmin(page)
  const marketing = page.locator(sidebarSelector).getByRole('link', { name: '市场计划' })
  await marketing.click()
  await expect(page).toHaveURL('/marketing')
  await expect(marketing).toHaveAttribute('aria-current', 'location')
  const tabs = page.getByRole('tablist', { name: '市场计划' })
  await expect(tabs.getByRole('tab')).toHaveText(['个人看板', '团队看板', '计划管理'])
  const personal = tabs.getByRole('tab', { name: '个人看板' })
  const team = tabs.getByRole('tab', { name: '团队看板' })
  const plans = tabs.getByRole('tab', { name: '计划管理' })
  await expect(personal).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveTitle('个人看板 - YIIXCRM')
  await personal.press('ArrowRight')
  await expect(team).toBeFocused()
  await expect(page).toHaveURL('/marketing?tab=team')
  await page.reload()
  await expect(team).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveTitle('团队看板 - YIIXCRM')
  await team.press('ArrowRight')
  await expect(plans).toBeFocused()
  await expect(page).toHaveURL('/marketing?tab=weekly-monthly')
  await page.reload()
  await expect(plans).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: '计划管理' })).toBeAttached()
  await page.goBack()
  await expect(team).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: '团队看板' })).toBeAttached()
  await page.goBack()
  await expect(personal).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: '个人看板' })).toBeAttached()
})

test('icon-alignment', { tag: '@桌面二级导航只有一项文字折行时，图标仍在同一排' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await loginAdmin(page)
  const daily = page.getByRole('tab', { name: '日报', exact: true })
  const tickets = page.getByRole('tab', { name: '服务工单' })
  const label = tickets.getByText('服务工单', { exact: true })
  // 仅限制一项的文字宽度，稳定覆盖长译文，不依赖浏览器的回退字体。
  await label.evaluate((el) => { el.style.maxInlineSize = '3em' })
  expect((await label.boundingBox())!.height).toBeGreaterThan((await daily.getByText('日报').boundingBox())!.height)
  const first = (await daily.locator('svg').boundingBox())!
  const second = (await tickets.locator('svg').boundingBox())!
  expect(Math.abs(first.y + first.height / 2 - (second.y + second.height / 2))).toBeLessThan(1)
})

test('brand-palette', { tag: '@个人主题的色盘始终匹配当前实际生效的品牌' }, async ({ page }) => {
  await page.route('**/api/config', (route) => route.fulfill({ json: { title: 'YIIXCRM', customTheme: '#6655CC' } }))
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await mockMember({ page })
  await page.goto('/reports')
  await page.getByRole('button', { name: '账号菜单' }).click()
  await page.getByRole('menuitem', { name: '个人主题颜色' }).click()
  const dialog = page.getByRole('dialog', { name: '个人主题颜色' })
  const sample = dialog.locator('.mantine-ColorSwatch-colorOverlay').nth(6)
  await expect(sample).toHaveCSS('background-color', 'rgb(84, 66, 199)')
  await dialog.getByRole('radio', { name: '默认', exact: true }).click()
  await expect(sample).toHaveCSS('background-color', await themeColor(page, '--mantine-color-brand-6'))
  await dialog.getByRole('radio', { name: '管理员提供' }).click()
  await expect(sample).toHaveCSS('background-color', 'rgb(84, 66, 199)')
})

test('tab-focus', { tag: '@后台和项目跨路由切换后焦点仍在激活的二级标签' }, async ({ page }) => {
  await loginAdmin(page)
  for (const [start, from, key, to, destination] of [
    ['/admin/users', '用户管理', 'End', '绩效组', '/admin/performance-groups'],
    ['/projects', '项目管理', 'ArrowRight', '报价审批', '/projects/approvals'],
  ]) {
    await page.goto(start)
    if (start === '/projects') {
      const tabs = page.getByRole('tablist', { name: '项目管理' })
      await expect(tabs.getByRole('tab')).toHaveText(['项目管理', '报价审批', '审批设置'])
    }
    await page.getByRole('tab', { name: from, exact: true }).press(key)
    await expect(page).toHaveURL(destination)
    const current = page.getByRole('tab', { name: to, exact: true })
    await expect(current).toBeFocused()
    await expect(current).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel', { name: to, exact: true })).toBeVisible()
  }
})

for (const signedIn of [false, true]) {
  test(`root-${signedIn ? 'signed-in' : 'guest'}`, { tag: `@根路径替换为${signedIn ? '汇报' : '登录'}，后退不再经过根路径` }, async ({ page }) => {
    if (signedIn) await loginAdmin(page)
    const start = signedIn ? '/customers' : '/account/recovery'
    await page.goto(start)
    await expect(page.getByRole('main')).toBeVisible()
    const before = await page.evaluate(() => history.length)
    await page.goto('/')
    await expect(page).toHaveURL(signedIn ? '/reports' : '/account/login')
    if (signedIn) await expectReportPanel(page)
    else {
      await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
      await expect(page.locator(sidebarSelector)).toHaveCount(0)
    }
    expect(await page.evaluate(() => history.length)).toBe(before + 1)
    await page.goBack()
    await expect(page).toHaveURL(start)
  })
}

test('brand-links', { tag: '@已登录时认证页和侧栏品牌均可用键盘通过原生链接进入汇报' }, async ({ page }) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: desktopMinWidth, height: 720 })
  await page.goto('/account/login')
  const brand = { name: 'YIIXCRM · 汇报', exact: true }
  const authLink = page.getByRole('link', brand)
  await expect(authLink).toHaveAttribute('href', '/reports')
  await authLink.press('Enter')
  await expect(page).toHaveURL('/reports')
  const sidebar = page.locator(sidebarSelector)
  await sidebar.getByRole('link', { name: '往来单位' }).click()
  await expect(page).toHaveURL('/customers')
  const sidebarLink = sidebar.getByRole('link', brand)
  await expect(sidebarLink).toHaveAttribute('href', '/reports')
  await sidebarLink.press('Enter')
  await expect(page).toHaveURL('/reports')
})

test('removed-routes', { tag: '@已移除的入口对管理员也只显示 404' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/projects')
  const tabs = page.getByRole('tablist', { name: '项目管理' })
  await expect(tabs.getByRole('tab', { name: '项目管理' })).toBeVisible()
  await expect(tabs.getByRole('tab', { name: /周与月计划|计划管理/ })).toHaveCount(0)
  for (const path of ['/posts', '/posts/ab12cd34', '/posts/ab12cd34/edit', '/posts/new/edit', '/about', '/projects/plans']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
  }
})

test('unknown-route', { tag: '@未知路径不追加历史项，直接打开 404 可替换为汇报' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/customers')
  await page.goto('/missing-page')
  await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/customers')
  await page.goto('/404')
  const reports = page.getByRole('main').getByRole('link', { name: '汇报', exact: true })
  await expect(reports).toHaveAttribute('href', '/reports')
  await reports.click()
  await expect(page).toHaveURL('/reports')
  await page.goBack()
  await expect(page).toHaveURL('/customers')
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
  test.describe(`layout-${scheme}`, { tag: `@导航布局：${scheme}` }, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    })

    test('workspace-frame', { tag: '@侧栏保留唯一品牌，单页和多标签工作台共用标题、正文与工具栏起点' }, async ({ page }) => {
      await loginAdmin(page)
      const main = page.getByRole('main')
      const sidebar = page.locator(sidebarSelector)
      const current = sidebar.getByRole('link', { name: '汇报', exact: true })
      const daily = main.getByRole('tab', { name: '日报', exact: true })
      const weekly = main.getByRole('tab', { name: '周报', exact: true })
      await expect(sidebar).toHaveCSS('border-inline-end-width', '0px')
      await expect(sidebar).toHaveCSS('background-color', await themeColor(page, '--app-nav-surface'))
      await expect(current).toHaveCSS('background-color', await themeColor(page, '--app-nav-active-bg'))
      await expect(current).toHaveCSS('color', await themeColor(page, '--app-nav-active-color'))
      await expect(daily).toHaveCSS('background-color', await themeColor(page, '--app-tab-active-bg'))
      await expect(daily).toHaveCSS('color', await themeColor(page, '--app-tab-active-color'))
      await expect(weekly).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await weekly.hover()
      await expect(weekly).toHaveCSS('background-color', await themeColor(page, '--app-page-field'))
      await expect(daily).toHaveCSS('background-color', await themeColor(page, '--app-tab-active-bg'))
      await main.getByRole('heading', { level: 1 }).hover()
      await expect(weekly).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      const routes = [
        ['/reports', '汇报', '日报'],
        ['/reports?section=service-tickets', '汇报', '服务工单'],
        ['/customers', '往来单位', '客户'],
        ['/channels', '往来单位', '渠道'],
        ['/suppliers', '往来单位', '供应商'],
        ['/projects', '项目管理', '项目管理'],
        ['/marketing', '市场计划', '个人看板'],
        ['/admin/users', '用户与组织', '用户管理'],
        ['/admin/settings', '系统管理', '系统设置'],
        ['/account/profile', '个人资料', ''],
      ]
      for (const width of [desktopMinWidth, 1920]) {
        await page.setViewportSize({ width, height: width === desktopMinWidth ? 560 : 900 })
        for (const [path, title, tab] of routes) await test.step(`${width} ${path}`, async () => {
          await switchRoute(page, path)
          const heading = main.getByRole('heading', { level: 1 })
          await expect(heading).toHaveText(title)
          await expect(sidebar.getByRole('link', { name: 'YIIXCRM · 汇报' })).toBeVisible()
          const header = main.locator('header').filter({ has: page.getByRole('heading', { level: 1 }) })
          // Settings may legitimately show platform logo previews in the form, never in this header.
          await expect(header.getByText('YIIXCRM', { exact: true })).toHaveCount(0)
          await expect(header.locator('img, svg:not([role="tab"] *)')).toHaveCount(0)
          if (tab) {
            const list = header.getByRole('tablist', { name: title, exact: true })
            await expect(list.getByRole('tab', { selected: true })).toHaveText(tab)
            if (path === '/reports') await expectReportPanel(page)
            else await expect(main.getByRole('tabpanel', { name: tab, exact: true })).toBeVisible()
          } else await expect(header.getByRole('tablist')).toHaveCount(0)
          const bounds = (await header.boundingBox())!
          const shell = (await main.locator('[data-field-surface="page"]').boundingBox())!
          const expected = Math.min(shell.width * 0.9, 1520)
          expect(bounds.width).toBeCloseTo(expected, 0)
          expect(bounds.x).toBeCloseTo(shell.x + (shell.width - expected) / 2, 0)
          expect(bounds.y).toBeCloseTo(24, 0)
          expect(bounds.height).toBeCloseTo(40, 0)
          expect((await heading.boundingBox())!.x).toBeCloseTo(bounds.x, 0)
          if (['汇报', '往来单位', '项目管理', '市场计划'].includes(title)) {
            const toolbar = main.locator('[data-workspace-toolbar]').first()
            await expect(toolbar).toBeVisible()
            const box = (await toolbar.boundingBox())!
            expect(box.y).toBeCloseTo(bounds.y + bounds.height + 20, 0)
            expect(box.x).toBeCloseTo(bounds.x, 0)
            expect(box.width).toBeCloseTo(bounds.width, 0)
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
        })
      }
    })

    test('sidebar-width', { tag: '@后台和公共页面共用稳定的侧栏与内容宽度' }, async ({ page }) => {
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

      const routes: [string, () => Promise<void>][] = [
        ['/admin/roles', () => expect(main.getByRole('heading', { name: '全部角色' })).toBeVisible()],
        ['/admin/permissions', () => expect(main.getByRole('cell', { name: 'projects.access' })).toBeVisible()],
        ['/admin/users', () => expect(main.getByRole('cell', { name: /^小沙鳄Crocodile\s*（xiaoshae）$/ })).toBeVisible()],
        ['/admin/logs', () => expect(main.locator('thead').getByText('信息', { exact: true })).toBeVisible()],
        ['/admin/settings', () => expect(main.getByLabel('平台名称')).toBeVisible()],
        ['/customers', () => expect(main.getByRole('heading', { name: '往来单位', level: 1, exact: true })).toBeVisible()],
        ['/reports', () => expectReportPanel(page)],
        ['/reports?section=service-tickets', () => expect(main.getByRole('region', { name: '筛选工单' })).toBeVisible()],
        ['/account/profile', () => expect(main.getByRole('button', { name: '保存个人信息' })).toBeVisible()],
        ['/404', () => expect(main.getByRole('heading', { name: '页面不存在' })).toBeVisible()],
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

    test('standalone-account', { tag: '@独立账号页面没有侧栏或整页数据遮罩' }, async ({ page }) => {
      for (const [path, title] of authRoutes) {
        await test.step(path, async () => {
          await page.goto(`/account/${path}`)
          await expect(page).toHaveTitle(`${title} - YIIXCRM`)
          const brand = page.getByRole('link', { name: 'YIIXCRM · 汇报', exact: true })
          if (path === 'login') await expect(brand).toHaveCount(0)
          else await expect(brand).toHaveAttribute('href', '/reports')
          await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
          await expect(page.locator(sidebarSelector)).toHaveCount(0)
          await expect(page.locator(overlaySelector)).toHaveCount(0)
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
        })
      }
    })
  })
}
