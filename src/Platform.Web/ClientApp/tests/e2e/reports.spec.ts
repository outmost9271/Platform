import { expect, test } from '@playwright/test'

test('从新增日报标题右侧提交本地草稿', async ({ page }) => {
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  await expect(composer).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const initialCount = await page.getByRole('article').count()
  const today = composer.getByLabel('今日目标')
  const tomorrow = composer.getByLabel('明日目标')
  const save = composer.locator('header').getByRole('button', { name: '提交' })
  await expect(composer.locator('button[type="submit"]')).toHaveCount(1)
  await expect(composer.getByRole('button', { name: '撤销修改' })).toHaveCount(0)
  await expect(composer.getByLabel('日报日期')).toHaveText(/^\d{4}年\d{2}月\d{2}日$/)
  const references = composer.getByRole('region', { name: '跟进内容' })
  await expect(references.getByRole('listitem')).toHaveCount(3)
  await expect(references.getByText(/已在工单补充排查过程/)).toBeVisible()
  await expect(save).toBeDisabled()
  await today.fill('核对库存同步记录')
  await tomorrow.fill('回访实施进度')
  await save.click()
  await expect(save).toBeDisabled()
  await expect(page.getByRole('article')).toHaveCount(initialCount)
  await page.reload()
  await expect(today).toHaveValue('核对库存同步记录')
  await expect(tomorrow).toHaveValue('回访实施进度')
  await page.getByRole('button', { name: '切换到周报', exact: true }).click()
  await expect(page.getByRole('heading', { name: '周报', exact: true })).toBeVisible()
  await expect(composer).toBeVisible()
  await expect(today).toHaveValue('核对库存同步记录')
})

test('桌面向下查看日报时，新增表单仍固定且跟进区可独立滚动', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 760 })
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  const followUps = composer.getByRole('region', { name: '跟进内容' }).getByRole('list')
  await expect(followUps).toBeVisible()
  await followUps.evaluate((list) => {
    const content = list.querySelector('li:last-child p')!
    content.textContent += '\n补充跟进说明。'.repeat(50)
  })
  await expect.poll(() => composer.evaluate((panel) => panel.getBoundingClientRect().bottom)).toBeLessThanOrEqual(745)
  const bottom = await followUps.evaluate((list) => {
    list.scrollTop = list.scrollHeight
    return {
      listBottom: list.getBoundingClientRect().bottom,
      lastLineBottom: list.querySelector('li:last-child p')!.getBoundingClientRect().bottom,
      endPadding: parseFloat(getComputedStyle(list).paddingInlineEnd),
    }
  })
  expect(bottom.lastLineBottom).toBeLessThanOrEqual(bottom.listBottom)
  expect(bottom.endPadding).toBeGreaterThanOrEqual(12)
  expect(await page.evaluate(() => scrollY)).toBe(0)

  await page.evaluate(() => window.scrollTo(0, 1200))
  await expect.poll(async () => (await composer.boundingBox())!.y).toBeCloseTo(16, 0)
  expect(await followUps.evaluate((list) => list.scrollHeight > list.clientHeight)).toBe(true)
  const pageScroll = await page.evaluate(() => scrollY)
  await followUps.evaluate((list) => (list.scrollTop = list.scrollHeight))
  expect(await followUps.evaluate((list) => list.scrollTop)).toBeGreaterThan(0)
  expect(await page.evaluate(() => scrollY)).toBe(pageScroll)
  await expect(composer.getByRole('button', { name: '提交' })).toBeInViewport()
  await composer.getByLabel('今日目标').fill('向下浏览后仍可编辑')
  await expect(composer.getByLabel('今日目标')).toHaveValue('向下浏览后仍可编辑')
})

test('收起窗口时保持跟进内容的底部，但不中断中段阅读', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  const list = composer.getByRole('region', { name: '跟进内容' }).getByRole('list')
  await expect(list).toBeVisible()
  await list.evaluate((node) => {
    node.querySelector('li:last-child p')!.textContent += '\n补充跟进记录。'.repeat(80)
    node.scrollTop = node.scrollHeight
  })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const bottomDistance = (node: HTMLElement) => node.scrollHeight - node.clientHeight - node.scrollTop

  await page.setViewportSize({ width: 1440, height: 740 })
  await expect.poll(() => list.evaluate(bottomDistance)).toBeLessThanOrEqual(2)

  await page.setViewportSize({ width: 1440, height: 650 })
  const body = composer.locator('form > div')
  await expect.poll(() => body.evaluate(bottomDistance)).toBeLessThanOrEqual(2)

  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(() => list.evaluate(bottomDistance)).toBeLessThanOrEqual(2)
  await list.evaluate((node) => (node.scrollTop = 100))
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.setViewportSize({ width: 1440, height: 740 })
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBe(100)
  expect(await list.evaluate(bottomDistance)).toBeGreaterThan(100)
})

test('日报与周报列表和编辑区分别切换', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 3, 12))
  await page.goto('/reports')
  await expect(page).toHaveTitle(/日报与周报/)
  await expect(page.getByRole('tab')).toHaveCount(1)
  const entry = page.getByRole('tab', { name: '日报与周报', selected: true })
  await expect(entry).toBeVisible()
  const dailyGoal = page.getByRole('region', { name: '新增日报' }).getByLabel('今日目标')
  await dailyGoal.fill('仍要继续填写的日报')
  await page.getByRole('button', { name: '切换到新增周报' }).click()
  const weekly = page.getByRole('region', { name: '新增周报' })
  await expect(page.getByRole('heading', { name: '日报', exact: true })).toBeVisible()
  await expect(weekly.getByLabel('周报周期')).toHaveText('2026年11月30日 – 12月06日')
  await weekly.getByLabel('本周目标').fill('周报演示：验收项目')
  await weekly.getByRole('button', { name: '提交' }).click()
  await page.getByRole('button', { name: '切换到周报', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(8)
  await expect(weekly.getByLabel('本周目标')).toHaveValue('周报演示：验收项目')
  await weekly.getByRole('button', { name: '切换到新增日报' }).click()
  await expect(dailyGoal).toHaveValue('仍要继续填写的日报')
  await expect(page.getByRole('heading', { name: '周报', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '切换到日报与周报', exact: true }).click()
  await expect(page.getByRole('heading', { name: '日报与周报', exact: true })).toBeVisible()
  const reports = page.getByRole('article')
  await expect(reports).toHaveCount(68)
  await expect(reports.filter({ has: page.getByRole('heading', { name: '今日目标', exact: true }) })).toHaveCount(60)
  await expect(reports.filter({ has: page.getByRole('heading', { name: '本周目标', exact: true }) })).toHaveCount(8)
  await page.getByRole('button', { name: '切换到日报', exact: true }).click()
  await expect(reports).toHaveCount(60)
  await expect(dailyGoal).toHaveValue('仍要继续填写的日报')
  await entry.click()
  await expect(reports).toHaveCount(68)
  await expect(dailyGoal).toHaveValue('仍要继续填写的日报')
})

test('复制日报正文时移除首尾多余换行，保留段落之间的换行', async ({ page }) => {
  await page.goto('/reports')
  const report = page.getByRole('article').filter({ hasText: 'FW-20261203-018' })
  await expect(report).toBeVisible()
  const copied = await report.evaluate((article) => {
    const paragraphs = article.querySelectorAll('p')
    const first = paragraphs[0]
    const next = paragraphs[1]
    const selectAndCopy = (end: Node, offset: number) => {
      const selection = window.getSelection()!
      const range = document.createRange()
      range.setStart(first.firstChild!, 0)
      range.setEnd(end, offset)
      selection.removeAllRanges()
      selection.addRange(range)
      const clipboardData = new DataTransfer()
      first.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
      selection.removeAllRanges()
      return clipboardData.getData('text/plain')
    }
    return {
      single: selectAndCopy(first.closest('section')!, 2),
      multiple: selectAndCopy(next.firstChild!, next.textContent!.length),
      first: first.textContent,
    }
  })
  expect(copied.single).toBe(copied.first)
  expect(copied.multiple.startsWith(`${copied.first}\n`)).toBe(true)
  expect(copied.multiple).not.toMatch(/\n$/)
})

test('长文本在固定高度的日报编辑框内滚动', async ({ page }) => {
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  for (const name of ['今日目标', '明日目标']) {
    const field = composer.getByLabel(name)
    await expect(field).toBeVisible()
    const height = (await field.boundingBox())!.height
    await field.fill('工作进度测试\n'.repeat(30))
    expect((await field.boundingBox())!.height).toBe(height)
    expect(await field.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)
  }
})

test('日报日期可选今天及过去，且不同日期的草稿互不覆盖', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 3, 12))
  await page.goto('/reports')
  const composer = page.getByRole('region', { name: '新增日报' })
  const date = composer.getByLabel('日报日期')
  const goal = composer.getByLabel('今日目标')
  await expect(date).toHaveText('2026年12月03日')
  await goal.fill('今天尚未保存的目标')
  await date.click()
  const future = page.getByRole('button', { name: '2026年12月04日', exact: true })
  await expect(future).toBeDisabled()
  await page.getByRole('button', { name: '2026年12月02日', exact: true }).click()
  await expect(date).toHaveText('2026年12月02日')
  await expect(goal).toBeEmpty()
  await goal.fill('昨天的目标')
  await composer.getByRole('button', { name: '提交' }).click()
  await date.click()
  await page.getByRole('button', { name: '2026年12月03日', exact: true }).click()
  await expect(goal).toHaveValue('今天尚未保存的目标')
  await date.click()
  await page.getByRole('button', { name: '2026年12月02日', exact: true }).click()
  await expect(goal).toHaveValue('昨天的目标')
})
