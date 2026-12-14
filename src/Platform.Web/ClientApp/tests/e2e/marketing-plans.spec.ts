import { expect, test } from '@playwright/test'
import { loginAdmin } from './helpers'

test('周计划和月计划独立保存，跨入口回访、渠道跟进和其他工作按各自周期更新', async ({ page }) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  const channels = '/api/channels'
  const { requestToken } = await (await page.request.get(channels)).json()
  const headers = { 'X-CSRF-TOKEN': requestToken }
  const name = `周月跟进渠道${Date.now()}`
  const created = await page.request.post(channels, { headers, data: { fullName: name, channelType: 'Standard' } })
  expect(created.status()).toBe(201)
  const { id } = await created.json()
  const date = '2030-03-01'
  await page.goto(`/projects/plans?date=${date}`)
  await expect(page.getByRole('tab', { name: '周与月计划' })).toHaveAttribute('aria-selected', 'true')
  for (const kind of ['周计划', '月计划']) {
    if (kind === '月计划') await page.getByText('月计划', { exact: true }).click()
    const title = `新建${kind}`
    await page.getByRole('button', { name: title }).click()
    const form = page.getByRole('dialog', { name: new RegExp(title) })
    await form.getByRole('button', { name: '保存' }).click()
    await expect(form.getByLabel('商机数量')).toBeFocused()
    await form.getByLabel('商机数量').fill('2')
    await form.getByLabel('商机金额（元）').fill('16.50')
    await form.getByRole('button', { name: '选择渠道' }).click()
    const picker = page.getByRole('dialog', { name: '选择渠道' })
    const search = picker.getByRole('textbox')
    await search.fill(name)
    await picker.getByRole('checkbox', { name, exact: true }).check()
    await search.press('Escape')
    await expect(search).toHaveValue('')
    await picker.getByRole('button', { name: '确定' }).click()
    await expect(form.getByText(name)).toBeVisible()
    await expect(form.getByRole('button', { name: '选择渠道' })).toBeFocused()
    await form.getByRole('button', { name: '添加任务' }).click()
    await form.getByLabel('任务 1').fill(`${kind}准备材料`)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '继续编辑' }).click()
    await form.getByRole('button', { name: '保存' }).click()
    await expect(form).toHaveCount(0)
    await expect(page.getByRole('checkbox', { name: `${kind}准备材料` })).not.toBeChecked()
  }
  const task = page.getByRole('checkbox', { name: '月计划准备材料' })
  await task.click()
  await expect(task).toBeChecked()
  // The date belongs to the same Monday–Sunday week as March 1 but a different month.
  const follow = await page.request.post(`${channels}/${id}/follow-ups`, {
    headers, data: { date: '2030-02-28', content: '核对渠道合作事项' },
  })
  expect(follow.status()).toBe(201)
  await page.reload()
  await expect(task).toBeChecked()
  await page.getByRole('button', { name: '渠道工作明细' }).click()
  await expect(page.getByText('未跟进', { exact: true })).toBeVisible()
  await page.goto(`/marketing?tab=weekly-monthly&kind=week&date=${date}`)
  await expect(page.getByRole('checkbox', { name: '周计划准备材料' })).not.toBeChecked()
  await page.getByRole('button', { name: '渠道工作明细' }).click()
  await expect(page.getByText('已跟进 · 2030-02-28')).toBeVisible()
  const channel = page.getByRole('link', { name })
  await expect(channel).toHaveAttribute('href', `/channels?channelId=${id}`)
  await channel.click()
  const history = page.getByRole('dialog', { name: '跟进记录' })
  await expect(history.getByText('核对渠道合作事项')).toBeVisible()
  await history.getByRole('button', { name: '关闭窗口' }).click()
  await expect(page.getByRole('tab', { name: '周与月计划' })).toHaveAttribute('aria-selected', 'true')
  await expect(channel).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
