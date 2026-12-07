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
