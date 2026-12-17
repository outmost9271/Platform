import { expect, test } from '@playwright/test'
import { desktopMinWidth } from '../../src/shared/theme/breakpoints'
import { loginAdmin } from './helpers'

test('search-reset', { tag: '@从第二页检索只提交新词首页，切换范围不沿用旧操作和总数' }, async ({ page }) => {
  await loginAdmin(page)
  const searchGate = Promise.withResolvers<void>()
  const scopeGate = Promise.withResolvers<void>()
  const reads: string[] = []
  await page.route('**/api/admin/users?*', async (route) => {
    const params = new URL(route.request().url()).searchParams
    const skip = Number(params.get('skip'))
    const keyword = params.get('keyword') ?? ''
    const unassigned = params.get('unassigned') === 'true'
    reads.push(`${keyword}:${skip}:${unassigned}`)
    if (unassigned) await scopeGate.promise
    else if (keyword) await searchGate.promise
    const data = unassigned ? [] : [{ id: 'sample', userName: keyword || `员工${skip}`, role: 'User', active: true }]
    await route.fulfill({ json: { data, total: keyword ? data.length : 31, length: data.length } })
  })
  await page.goto('/admin/users')
  const stats = page.getByRole('status').filter({ hasText: /名用户/ })
  try {
    await page.getByRole('button', { name: '2', exact: true }).click()
    const employee = page.getByText('员工30', { exact: true })
    await expect(employee).toBeVisible()
    // Observe the lock before typing, without depending on Playwright getting a turn in the 300 ms window.
    await employee.evaluate((name) => {
      const body = name.closest('tbody')!
      const observer = new MutationObserver(() => {
        if (!name.isConnected || !body.inert) return
        document.body.dataset.keptLockedRow = 'true'
        observer.disconnect()
      })
      observer.observe(body, { attributes: true, attributeFilter: ['inert'] })
    })
    await page.getByRole('textbox', { name: /搜索姓名/ }).fill('新词')
    await expect.poll(() => reads.at(-1)).toBe('新词:0:false')
    await expect(page.locator('body')).toHaveAttribute('data-kept-locked-row', 'true')
    await expect(employee).toHaveCount(0)
    expect(reads).toEqual([':0:false', ':30:false', '新词:0:false'])
    await expect(page.getByRole('table').getByRole('button')).toHaveCount(0)
    await expect(stats).toHaveCount(0)
    searchGate.resolve()
    await expect(page.getByText('新词', { exact: true })).toBeVisible()
    const table = page.getByRole('table')
    const openUser = table.getByRole('button', { name: '新词', exact: true })
    await expect(openUser).toBeVisible()
    await page.getByRole('button', { name: '未分配', exact: true }).click()
    await expect(table.locator('[aria-busy="true"]')).toBeVisible()
    await expect(table.getByRole('switch')).toHaveCount(0)
    await expect(openUser).toHaveCount(0)
    await expect(stats).toHaveCount(0)
  } finally {
    searchGate.resolve()
    scopeGate.resolve()
  }
  await expect(stats).toHaveText('共 0 名用户')
  await expect(page.getByText('当前范围内暂无用户')).toBeVisible()
})

test('delete-last-user', { tag: '@删除末页最后一名用户后回到有效页并重新读取' }, async ({ page }) => {
  await loginAdmin(page)
  let users = Array.from({ length: 31 }, (_, i) => ({
    id: `pagination-${i + 1}`,
    userName: `分页员工${i + 1}`,
    role: 'User',
    active: true,
  }))
  const skips: number[] = []
  await page.route('**/api/admin/users?*', (route) => {
    const skip = Number(new URL(route.request().url()).searchParams.get('skip') ?? 0)
    skips.push(skip)
    const data = users.slice(skip, skip + 30)
    return route.fulfill({ json: { data, total: users.length, length: data.length } })
  })
  await page.route('**/api/admin/users/pagination-*', (route) => {
    if (route.request().method() !== 'DELETE') return route.continue()
    const id = new URL(route.request().url()).pathname.split('/').pop()
    users = users.filter((user) => user.id !== id)
    return route.fulfill({ json: 'ok' })
  })
  await page.goto('/admin/users')
  await page.getByRole('button', { name: '2', exact: true }).click()
  const last = page.getByRole('row').filter({ hasText: '分页员工31' })
  await expect(last).toBeVisible()
  await last.getByRole('button', { name: '分页员工31' }).click()
  const details = page.getByRole('dialog', { name: '分页员工31' })
  await details.getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('dialog', { name: '删除', exact: true }).getByRole('button', { name: '确认', exact: true }).click()
  await expect(details).toBeHidden()
  await expect(page.getByRole('row').filter({ hasText: '分页员工1' }).first()).toBeVisible()
  await expect(last).toHaveCount(0)
  await expect.poll(() => skips.at(-1)).toBe(0)
  expect(skips).toContain(30)
})

test('user-count-recovery', { tag: '@用户数回升后进入曾经越界的页，先核实新响应再决定是否纠页' }, async ({ page }) => {
  await loginAdmin(page)
  let total = 31
  const reads: number[] = []
  const gate = Promise.withResolvers<void>()
  await page.route('**/api/admin/users?*', async (route) => {
    const skip = Number(new URL(route.request().url()).searchParams.get('skip'))
    reads.push(skip)
    if (skip === 30 && reads.filter((value) => value === 30).length === 3) await gate.promise
    const data = skip < total ? [{ id: `user-${skip}`, userName: `分页用户${skip}` }] : []
    await route.fulfill({ json: { data, length: data.length, total } })
  })
  await page.goto('/admin/users')
  const second = page.getByRole('button', { name: '2', exact: true })
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  const stats = page.getByRole('status').filter({ hasText: /名用户/ })
  await second.click()
  await expect(page.getByText('分页用户30', { exact: true })).toBeVisible()
  total = 30
  await refresh.click()
  await expect(stats).toHaveText('共 30 名用户')
  await expect(page.getByText('分页用户0', { exact: true })).toBeVisible()
  total = 31
  await refresh.click()
  await expect(stats).toHaveText('共 31 名用户')
  try {
    await second.click()
    await expect.poll(() => reads.filter((value) => value === 30).length).toBe(3)
    await expect(page.locator('table .mantine-Loader-root')).toBeVisible()
    await expect(stats).toHaveCount(0)
    expect(reads.at(-1)).toBe(30)
  } finally {
    gate.resolve()
  }
  await expect(page.getByText('分页用户30', { exact: true })).toBeVisible()
  await expect(second).toHaveAttribute('aria-current', 'page')
})

test('log-retry', { tag: '@日志失败可在表内重试，空结果与恰好满页的末页均不能再翻页' }, async ({ page }) => {
  await loginAdmin(page)
  await page.route('**/hub/admin/**', (route) => route.abort())
  await page.route('**/api/admin/logs?*', (route) => {
    const level = new URL(route.request().url()).searchParams.get('level')
    const logs = level === 'Warning' ? Array.from({ length: 50 }, (_, i) => ({ level, msg: `测试警告 ${i}` })) : []
    return route.fulfill({ json: logs })
  })
  await page.route('**/api/admin/logs?*', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await page.goto('/admin/logs')
  const table = page.getByRole('table')
  await expect(table.getByRole('alert')).toContainText('获取日志失败')
  await expect(table.getByText('没有数据')).toHaveCount(0)
  await table.getByRole('button', { name: '重试' }).click()
  await expect(table.getByText('没有数据')).toBeVisible()
  const next = page.getByRole('button', { name: '下一页', exact: true })
  await expect(next).toBeDisabled()
  await page.getByRole('radiogroup', { name: '日志级别' }).getByText('警告', { exact: true }).click()
  await expect(table.locator('tbody tr')).toHaveCount(50)
  await expect(next).toBeDisabled()

  const viewport = page.locator('[data-scrollarea-viewport]').filter({ has: table })
  for (const height of [900, 560]) {
    await page.setViewportSize({ width: desktopMinWidth, height })
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
    await viewport.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await expect(table.getByText('测试警告 49', { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(table.getByRole('columnheader', { name: '信息', exact: true })).toBeInViewport({ ratio: 1 })
    await expect(next).toBeInViewport({ ratio: 1 })
  }
})

for (const scheme of ['light', 'dark']) {
  test(`log-filters-${scheme}`, { tag: `@系统日志区分级别与任务状态，整行打开全文，翻页与筛选独立（${scheme}）` }, async ({ page }) => {
    await page.addInitScript((theme) => {
      localStorage.setItem('mantine-color-scheme-value', theme)
      localStorage.setItem('custom-theme', theme === 'dark' ? '#6655CC' : 'brand')
    }, scheme)
    await loginAdmin(page)
    const logs = Array.from({ length: 51 }, (_, index) => ({
      time: Date.UTC(2026, 9, 1, 10, 0, index),
      level: index === 0 ? 'Error' : index === 1 ? 'Warning' : 'Information',
      ip: '192.0.2.1',
      name: '同步用户',
      msg: index === 0 ? `同步异常\n${'x'.repeat(360)}\n末尾原因：上游超时` : `同步记录 ${index}`,
      status: index === 0 ? null : 'Success',
    }))
    const requests: string[] = []
    await page.route('**/api/admin/logs?*', (route) => {
      const params = new URL(route.request().url()).searchParams
      const level = params.get('level')
      const skip = Number(params.get('skip'))
      const count = Number(params.get('count'))
      requests.push(`${level}:${skip}:${count}`)
      const data = logs.filter((log) => level === 'All' || log.level === level)
      return route.fulfill({ json: data.slice(skip, skip + count) })
    })
    await page.goto('/admin/logs')
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
    const filters = page.getByRole('radiogroup', { name: '日志级别' })
    const previous = page.getByRole('button', { name: '上一页', exact: true })
    const next = page.getByRole('button', { name: '下一页', exact: true })
    const table = page.getByRole('table')
    await expect(filters.getByRole('radio', { name: '普通' })).toBeChecked()
    await expect(table.getByText('同步记录 2', { exact: true })).toBeVisible()
    await expect(next).toBeDisabled()
    await filters.getByText('全部', { exact: true }).click()
    await expect(table.locator('thead')).toHaveCSS('position', 'sticky')
    await expect(table.locator('thead')).toContainText('日志级别')
    await expect(table.locator('thead')).toContainText('任务状态')
    const error = table.getByRole('row').filter({ hasText: '同步异常' })
    const warning = table.getByRole('row').filter({ has: page.getByText('同步记录 1', { exact: true }) })
    const trigger = error.getByRole('button', { name: /展开全文.*同步异常/ })
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog')
    await expect(trigger.getByText(/\d{2}:\d{2}:\d{2}/)).toHaveCSS('font-family', /monospace/)
    await expect(error.locator('td').nth(1)).toHaveText('错误')
    await expect(error.locator('td').last()).toHaveText('—')
    await expect(warning.locator('td').nth(1)).toHaveText('警告')
    await expect(warning.locator('td').last()).toHaveText('Success')
    await expect(warning.getByRole('button')).toHaveCount(1)
    await expect(error.getByRole('button')).toHaveCount(1)
    const badges = warning.locator('.mantine-Badge-root')
    await expect(badges).toHaveCount(2)
    for (const badge of await badges.all()) {
      await expect(badge).toHaveCSS('height', '20px')
      await expect(badge).toHaveCSS('font-size', '11px')
      await expect(badge).toHaveCSS('padding-inline-start', '10px')
    }
    const preview = error.getByText('末尾原因：上游超时')
    const clipped = () => preview.evaluate((element) => element.scrollHeight > element.clientHeight + 1)
    await expect.poll(clipped).toBe(true)
    await trigger.press('Enter')
    const details = page.getByRole('dialog', { name: '系统日志' })
    const message = details.getByText('末尾原因：上游超时')
    await expect(message).toHaveText(logs[0].msg)
    await expect(message).toHaveCSS('white-space', 'pre-wrap')
    await expect(details).toContainText('错误')
    await expect(details).toContainText('同步用户')
    expect(await message.evaluate((element) =>
      element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1
    )).toBe(true)
    await page.keyboard.press('Escape')
    await expect(details).toBeHidden()
    await expect.poll(clipped).toBe(true)
    await warning.click()
    await expect(details).toContainText('同步记录 1')
    await expect(details).toContainText('Success')
    await details.getByRole('button', { name: '关闭窗口' }).click()
    await expect(details).toBeHidden()
    for (const row of [warning, error]) {
      const positions = await row.evaluate((tr) => {
        const headers = tr.closest('table')!.querySelectorAll('th')
        return Array.from(tr.querySelectorAll('td'), (cell, index) => {
          const header = headers[index]
          const content = cell.firstElementChild
          if (!content) return null // No task status.
          const { left, top, height } = content.getBoundingClientRect()
          const start = header.getBoundingClientRect().left + parseFloat(getComputedStyle(header).paddingInlineStart)
          const line = index === 4 ? parseFloat(getComputedStyle(content).lineHeight) : height
          return { indent: left - start, center: top + line / 2 }
        })
      })
      expect(positions.filter(Boolean)).toHaveLength(row === warning ? 6 : 5)
      for (const position of positions) {
        if (!position) continue
        expect(position.indent).toBeCloseTo(0, 0)
        expect(position.center).toBeCloseTo(positions[0]!.center, 0)
      }
    }

    await expect(previous).toBeDisabled()
    await next.click()
    await expect(table.getByText('同步记录 50', { exact: true })).toBeVisible()
    await expect(next).toBeDisabled()
    await previous.click()
    await expect(error).toBeVisible()
    await next.click()
    await expect(previous).toBeEnabled()
    await filters.getByText('警告', { exact: true }).click()
    await expect(previous).toBeDisabled()
    await expect(warning).toBeVisible()
    await expect(error).toHaveCount(0)
    await expect(next).toBeDisabled()
    // Read one extra entry to distinguish a full final page from a page with a successor.
    expect(requests).toEqual(expect.arrayContaining(['Information:0:51', 'All:0:51', 'All:50:51', 'Warning:0:51']))
  })
}
