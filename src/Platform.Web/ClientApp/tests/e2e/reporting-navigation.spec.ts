import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { expectReportPanel, loginAdmin } from './helpers'

const ticketList = '/reports?section=service-tickets'

for (const [scheme, signedIn] of [['light', false], ['dark', true]] as const) {
  test(`ticket-entry-${scheme}`, { tag: `@${signedIn ? '登录' : '匿名'}进入日报，周报留空，工单切换与后退正常：${scheme}` }, async ({ page }) => {
    const requests: string[] = []
    // 登录成功会先进入 /reports，须在登录前开始监听。
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path === '/api/daily-reports') requests.push(path)
    })
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    if (signedIn) {
      await loginAdmin(page)
      await expectReportPanel(page)
    }
    await page.goto('/customers')
    await page.getByRole('link', { name: '汇报', exact: true }).click()
    const tabs = page.getByRole('tablist', { name: '汇报' })
    const daily = tabs.getByRole('tab', { name: '日报', exact: true })
    const weekly = tabs.getByRole('tab', { name: '周报', exact: true })
    const tickets = tabs.getByRole('tab', { name: '服务工单', exact: true })
    await expect(page).toHaveURL('/reports')
    await expect(page).toHaveTitle(/^日报 - /)
    await expectReportPanel(page, '日报', signedIn)
    const reads = requests.length
    expect(reads > 0).toBe(signedIn)
    await expect(tabs.getByRole('tab')).toHaveText(['日报', '周报', '服务工单'])
    const header = (await page.getByRole('main').locator('header').filter({ has: tabs }).boundingBox())!
    const last = (await tickets.boundingBox())!
    expect(last.x + last.width).toBeCloseTo(header.x + header.width, 0)
    expect((await daily.boundingBox())!.x).toBeLessThan((await weekly.boundingBox())!.x)
    await weekly.click()
    await expect(page).toHaveURL('/reports?section=weekly')
    await expect(page).toHaveTitle(/^周报 - /)
    await expectReportPanel(page, '周报')
    await page.reload()
    await expectReportPanel(page, '周报')
    expect(requests).toHaveLength(reads)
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
    await expectReportPanel(page, '日报', signedIn)
    await expect(panel).toBeHidden()
    await page.goBack()
    await expect(page).toHaveURL(ticketList)
    await expect(tickets).toHaveAttribute('aria-selected', 'true')
    await expect(content).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL('/reports?section=weekly')
    await expectReportPanel(page, '周报')
    if (!signedIn) expect(requests).toEqual([])
  })
}

test('daily-backfill', { tag: '@补写历史日报，草稿跨日切换保留，复盘和目标必填，提交后可按首次提交日修改' }, async ({ page }) => {
  await loginAdmin(page)
  await page.goto('/reports?date=2024-02-29')
  const modes = page.getByRole('radiogroup', { name: '日报模式' })
  const editor = page.getByRole('form', { name: '填写日报' })
  const submit = editor.getByRole('button', { name: '确认提交' })
  await expect(modes.getByRole('radio', { name: '提交日报' })).toBeChecked()
  await expect(page.getByRole('region', { name: '填报人列表' })).toHaveCount(0)
  await expect(editor.getByRole('textbox')).toHaveCount(3)
  await submit.click()
  await expect(editor.getByText('请填写当日复盘。')).toBeVisible()
  await expect(editor.getByText('请填写明日目标。')).toBeVisible()
  const review = page.getByRole('textbox', { name: '当日复盘' })
  await expect(review).toBeFocused()
  await review.fill('已核对需求。\n客户还需确认档期。')
  await expect(editor.getByRole('status')).toContainText('私人草稿已保存')
  const date = page.getByRole('button', { name: '选择日报日期' })
  await expect(date).toHaveCount(1)
  await expect(page.getByRole('region', { name: '填报记录' })).toHaveCount(0)
  await date.click()
  const calendar = page.locator('[data-dates-dropdown]')
  await expect(calendar).toBeVisible()
  await expect(calendar.getByRole('button', { name: '今天', exact: true })).toBeVisible()
  await calendar.getByRole('button', { name: '2024-02-27' }).click()
  await expect(page).toHaveURL('/reports?date=2024-02-27')
  await expect(review).toHaveValue('')
  await date.click()
  await calendar.getByRole('button', { name: /2024-02-29.*草稿/ }).click()
  await expect(review).toHaveValue('已核对需求。\n客户还需确认档期。')
  await modes.getByText('查看日报').click()
  await expect(page).toHaveURL('/reports?date=2024-02-29&mode=view')
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('main')).not.toContainText('已核对需求')
  await modes.getByText('提交日报').click()
  await expect(review).toHaveValue('已核对需求。\n客户还需确认档期。')
  await page.getByRole('textbox', { name: '明日计划与目标' }).fill('联系采购\n确认交期')
  await submit.click()
  const edit = page.getByRole('button', { name: '编辑日报' })
  await expect(modes.getByRole('radio', { name: '查看日报' })).toBeChecked()
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('article')).toContainText('联系采购 确认交期')
  await expect(editor).toHaveCount(0)
  await modes.getByText('提交日报').click()
  await expect(editor).toHaveCount(0)
  await edit.click()
  await expect(editor).toBeVisible()
  await page.getByRole('textbox', { name: '其他工作' }).fill('整理纪要')
  await modes.getByText('查看日报').click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page.getByRole('textbox', { name: '其他工作' })).toHaveValue('整理纪要')
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(page).toHaveURL('/reports?date=2024-02-29&mode=view')
  await expect(page.getByText('整理纪要', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('整理纪要', { exact: true })).toBeVisible()
  await expect(edit).toHaveCount(0)
})

test('daily-colleague', { tag: '@同事已提交的日报只读，切换到未提交日不残留正文或写入草稿' }, async ({ page }) => {
  await loginAdmin(page)
  const colleague = { id: '01900000-0000-7000-8000-000000000002', name: '程敏' }
  const published = '2024-02-28'
  const submittedAt = '2024-02-28T10:30:00Z'
  const review = '采购已确认联合评审时间。'
  const tomorrow = '把验收清单交给客户。'
  const panel = page.getByRole('tabpanel', { name: '日报' })
  let writes = 0
  await page.route((url) => url.pathname === '/api/daily-reports', async (route) => {
    if (route.request().method() !== 'GET') {
      writes++
      return route.fulfill({ status: 403 })
    }
    const url = new URL(route.request().url())
    const other = url.searchParams.get('userId') === colleague.id
    url.searchParams.delete('userId')
    const response = await route.fetch({ url: url.href })
    const mine = await response.json()
    const users = [...mine.users, colleague]
    if (!other) return route.fulfill({ json: { ...mine, users } })
    return route.fulfill({ json: {
      ...mine, users, userId: colleague.id, canEdit: false, followUps: [], days: [{ date: published, submitted: true }],
      report: mine.date === published ? { version: 1, otherWork: '', review, tomorrow, submittedAt, updatedAt: submittedAt } : null,
    } })
  })
  await page.goto(`/reports?date=${published}`)
  const modes = panel.getByRole('radiogroup', { name: '日报模式' })
  await modes.getByText('查看日报').click()
  await panel.getByRole('button', { name: colleague.name }).click()
  await expect(page).toHaveURL(`/reports?date=${published}&mode=view&userId=${colleague.id}`)
  await expect(panel.getByText(review, { exact: true })).toBeVisible()
  await expect(panel.getByText(tomorrow, { exact: true })).toBeVisible()
  await expect(panel.locator('textarea')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: /确认提交|编辑日报/ })).toHaveCount(0)
  const date = panel.getByRole('button', { name: '选择日报日期' })
  const calendar = page.locator('[data-dates-dropdown]')
  await date.click()
  await calendar.getByRole('button', { name: '2024-02-27' }).click()
  await expect(panel.getByText('当日没有已提交的日报', { exact: true })).toBeVisible()
  await expect(panel).not.toContainText(review)
  await expect(panel.locator('textarea')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: /查看最近一篇|回到今天/ })).toHaveCount(0)
  await date.click()
  await calendar.getByRole('button', { name: /2024-02-28.*已提交/ }).click()
  await expect(panel.getByText(review, { exact: true })).toBeVisible()
  await modes.getByText('提交日报').click()
  await expect(page).toHaveURL(`/reports?date=${published}`)
  await expect(panel.getByRole('form', { name: '填写日报' })).toBeVisible()
  await expect(panel).not.toContainText(review)
  expect(writes).toBe(0)
})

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
  await expectReportPanel(page, '周报')
  await page.getByRole('tab', { name: '日报', exact: true }).click()
  await expectReportPanel(page)
  await expect(search).toBeHidden()
  expect(await overflow()).toBeLessThanOrEqual(1)
  await tickets.click()
  await expect(page).toHaveURL(filtered)
  await expect(search).toHaveValue('navigation-test')
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(page).toHaveURL(ticketList)
  await expect(search).toHaveValue('')
})
