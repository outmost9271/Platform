import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectEmptyReportPanel, loginAdmin } from './helpers'

const ticketList = '/reports?section=service-tickets'

for (const [scheme, signedIn] of [['light', false], ['dark', true]] as const) {
  test(`ticket-entry-${scheme}`, { tag: `@${signedIn ? '登录' : '匿名'}打开空汇报面板不请求汇报接口，工单切换与后退正常：${scheme}` }, async ({ page }) => {
    const requests: string[] = []
    // 登录成功会先进入 /reports，须在登录前开始监听。
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (/^\/api\/reports(?:\/|$)/i.test(path)) requests.push(path)
    })
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    if (signedIn) {
      await loginAdmin(page)
      await expectEmptyReportPanel(page)
    }
    await page.goto('/customers')
    await page.getByRole('link', { name: '汇报', exact: true }).click()
    const tabs = page.getByRole('tablist', { name: '汇报' })
    const daily = tabs.getByRole('tab', { name: '日报', exact: true })
    const weekly = tabs.getByRole('tab', { name: '周报', exact: true })
    const tickets = tabs.getByRole('tab', { name: '服务工单', exact: true })
    await expect(page).toHaveURL('/reports')
    await expect(page).toHaveTitle(/^日报 - /)
    await expectEmptyReportPanel(page)
    await expect(tabs.getByRole('tab')).toHaveText(['日报', '周报', '服务工单'])
    const header = (await page.getByRole('main').locator('header').filter({ has: tabs }).boundingBox())!
    const last = (await tickets.boundingBox())!
    expect(last.x + last.width).toBeCloseTo(header.x + header.width, 0)
    expect((await daily.boundingBox())!.x).toBeLessThan((await weekly.boundingBox())!.x)
    await weekly.click()
    await expect(page).toHaveURL('/reports?section=weekly')
    await expect(page).toHaveTitle(/^周报 - /)
    await expectEmptyReportPanel(page, '周报')
    await page.reload()
    await expectEmptyReportPanel(page, '周报')
    const selection = await page.evaluateHandle(() => {
      const failures: string[] = []
      let samples = 0
      let frame = 0
      const inspect = () => {
        const active = document.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
        if (active?.dataset.tabKey === 'service-tickets') {
          samples++
          const panel = document.getElementById(active.getAttribute('aria-controls')!)
          if (!panel || panel.hidden) failures.push('选中项与面板不一致')
          if (active.getAnimations().some((a) => a instanceof CSSTransition && a.transitionProperty === 'color')) {
            failures.push('选中项仍在过渡旧文字颜色')
          }
        }
        frame = requestAnimationFrame(inspect)
      }
      inspect()
      return () => { cancelAnimationFrame(frame); return { samples, failures } }
    })
    await tickets.click()
    await expect(page).toHaveURL(ticketList)
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('link', { name: '汇报', exact: true })).toHaveAttribute('aria-current', 'location')
    await expect(page).toHaveTitle(/^服务工单 - /)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    const result = await selection.evaluate((finish) => finish())
    expect(result.samples).toBeGreaterThan(0)
    expect(result.failures).toEqual([])
    const panel = page.getByRole('tabpanel', { name: '服务工单' })
    const content = signedIn ? panel.getByRole('region', { name: '筛选工单' }) : panel.getByRole('link', { name: '重新登录' })
    await expect(content).toBeVisible()
    await page.reload()
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(content).toBeVisible()
    await daily.click()
    await expect(page).toHaveURL('/reports')
    await expect(page).toHaveTitle(/^日报 - /)
    await expectEmptyReportPanel(page)
    await expect(panel).toBeHidden()
    await page.goBack()
    await expect(page).toHaveURL(ticketList)
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(content).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL('/reports?section=weekly')
    await expectEmptyReportPanel(page, '周报')
    expect(requests).toEqual([])
  })
}

test('desktop-layout', { tag: '@最小桌面宽度切换汇报标签不横向溢出，返回工单保留筛选' }, async ({ page }) => {
  await page.setViewportSize({ width: desktopMinWidth, height: 844 })
  await loginAdmin(page)
  const filtered = `${ticketList}&q=navigation-test`
  await page.goto(filtered)
  const tickets = page.getByRole('tab', { name: '服务工单', exact: true })
  const search = page.getByLabel('搜索编号或客户')
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  await expect(tickets).toBeInViewport({ ratio: 1 })
  await expect(search).toHaveValue('navigation-test')
  expect(await overflow()).toBeLessThanOrEqual(1)
  await page.getByRole('tab', { name: '周报', exact: true }).click()
  await expectEmptyReportPanel(page, '周报')
  await page.getByRole('tab', { name: '日报', exact: true }).click()
  await expectEmptyReportPanel(page)
  await expect(search).toBeHidden()
  expect(await overflow()).toBeLessThanOrEqual(1)
  await tickets.click()
  await expect(page).toHaveURL(filtered)
  await expect(search).toHaveValue('navigation-test')
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(page).toHaveURL(ticketList)
  await expect(search).toHaveValue('')
})
