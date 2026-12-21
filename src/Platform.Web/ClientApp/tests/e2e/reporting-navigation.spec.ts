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
    const reports = page.getByRole('tab', { name: '日报与周报', exact: true })
    const tickets = page.getByRole('tab', { name: '服务工单', exact: true })
    await expect(page).toHaveURL('/reports')
    await expect(page).toHaveTitle(/^日报与周报 - /)
    await expectEmptyReportPanel(page)
    await expect(tickets).toBeVisible()
    expect((await tickets.boundingBox())!.x).toBeGreaterThan((await reports.boundingBox())!.x)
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
    await reports.click()
    await expect(page).toHaveURL('/reports')
    await expect(page).toHaveTitle(/^日报与周报 - /)
    await expectEmptyReportPanel(page)
    await expect(panel).toBeHidden()
    await page.goBack()
    await expect(page).toHaveURL(ticketList)
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(content).toBeVisible()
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
  await page.getByRole('tab', { name: '日报与周报' }).click()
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
