import { expect, test } from '@playwright/test'
import { loginAdmin } from './helpers'

test('删除末页最后一名用户后回到有效页并重新读取', async ({ page }) => {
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
  await last.getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: '分页员工1' }).first()).toBeVisible()
  await expect(last).toHaveCount(0)
  await expect.poll(() => skips.at(-1)).toBe(0)
  expect(skips).toContain(30)
})

for (const scheme of ['light', 'dark']) {
  test(`系统日志区分级别与任务状态，长消息可展开，翻页与筛选独立（${scheme}）`, async ({ page }) => {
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
    await expect(error.locator('td').first().locator('p')).toHaveCSS('font-family', /monospace/)
    await expect(error.locator('td').nth(1)).toHaveText('错误')
    await expect(error.locator('td').last()).toHaveText('—')
    await expect(warning.locator('td').nth(1)).toHaveText('警告')
    await expect(warning.locator('td').last()).toHaveText('Success')
    await expect(warning.getByRole('button', { name: '展开全文' })).toHaveCount(0)
    const badges = warning.locator('.mantine-Badge-root')
    await expect(badges).toHaveCount(2)
    for (const badge of await badges.all()) {
      await expect(badge).toHaveCSS('height', '20px')
      await expect(badge).toHaveCSS('font-size', '11px')
      await expect(badge).toHaveCSS('padding-inline-start', '10px')
    }
    const message = error.getByRole('region')
    const clipped = () => message.evaluate((element) => element.scrollHeight > element.clientHeight + 1)
    await expect.poll(clipped).toBe(true)
    await error.getByRole('button', { name: '展开全文' }).press('Enter')
    await expect.poll(clipped).toBe(false)
    await expect(message).toContainText('末尾原因：上游超时')
    expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    for (const row of [warning, error]) {
      const positions = await row.evaluate((tr) => {
        const headers = tr.closest('table')!.querySelectorAll('th')
        return Array.from(tr.querySelectorAll('td'), (cell, index) => {
          const header = headers[index]
          const content = index === 4 ? cell.querySelector('[role="region"] .mantine-Text-root') : cell.firstElementChild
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
    await error.getByRole('button', { name: '收起全文' }).click()
    await expect.poll(clipped).toBe(true)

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
    expect(requests).toEqual(expect.arrayContaining(['Information:0:50', 'All:0:50', 'All:50:50', 'Warning:0:50']))
  })
}
