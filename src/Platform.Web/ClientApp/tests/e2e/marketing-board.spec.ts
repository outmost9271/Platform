import { expect, test } from '@playwright/test'
import { expectCenteredRow, loginAdmin } from './helpers'

const people = ['陈晓', '周明', '李文', '赵敏'].map((name, index) => ({ id: `user-${index}`, name, groupName: '市场一组' }))
const items = people.map(({ id: userId, name }, index) => ({
  userId, name, status: ['filled', 'filled', 'missing', 'pending'][index],
  metrics: index > 1 ? null : {
    opportunities: { count: 6, goal: 4, amount: 750000, amountGoal: 1000000 },
    projects: { count: 2, goal: 3 },
    channels: { count: 1, goal: 1 }, tasks: { count: index ? 4 : 0, goal: index ? 4 : 2 },
  },
}))

test('scopes', { tag: '@计划看板分周月，个人、组长和自定义范围独立，成员数据可切换为百分比' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  const queries: URLSearchParams[] = []
  let revoked = false
  await page.route('**/api/marketing-plans/board**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/scope')) return route.fulfill({ json: {
      groups: revoked ? [] : [{ id: 'team', name: '市场一组' }], people: revoked ? people.slice(0, 1) : people,
    } })
    const query = url.searchParams
    queries.push(query)
    const kind = query.get('kind')
    const view = query.get('scope')
    if (revoked && view !== 'personal') return route.fulfill({ status: 403, json: {} })
    const selected = query.get('ids')?.split(',') ?? []
    const result = view === 'personal' ? items.slice(0, 1) : view === 'team' ? items : items.filter((p) => selected.includes(p.userId))
    await route.fulfill({ json: {
      kind, start: query.get('date'), end: kind === 'month' ? '2030-03-31' : '2030-03-03', canUseChannels: true, items: result,
    } })
  })
  await page.setViewportSize({ width: 1366, height: 720 })
  await page.goto('/marketing?kind=week&date=2030-03-01')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('市场计划')
  const tools = await expectCenteredRow(page.getByRole('radiogroup', { name: '看板周期' }), page.getByRole('button', { name: '上一周' }),
    page.getByRole('radiogroup', { name: '看板视角' }), page.getByRole('button', { name: '刷新计划看板' }), page.getByRole('link', { name: '查看计划' }))
  for (const tool of tools) expect(tool.height).toBe(40)
  const switchView = (name: string) => page.getByRole('radiogroup', { name: '看板视角' }).getByText(name, { exact: true }).click()
  const rate = page.getByRole('group', { name: '任务执行率' })
  const breakdown = page.getByRole('table', { name: '成员明细' })
  const personal = page.getByRole('table', { name: '周计划完成情况' })
  await expect(personal.getByRole('button')).toHaveText(['商机数量', '商机金额', '项目推进', '渠道跟进', '其他工作'])
  await expect(rate).toContainText('50%')
  await expect(page.getByRole('group', { name: '商机数量达成率' })).toContainText('150%')
  await expect(breakdown).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('personal.png'), animations: 'disabled', fullPage: true })
  await page.getByText('月看板', { exact: true }).click()
  await expect(page.getByRole('table', { name: '月计划完成情况' })).toBeVisible()
  await expect(page.getByRole('table', { name: '周计划完成情况' })).toHaveCount(0)
  await expect(page.getByLabel('选择计划月')).toHaveText('2030年3月')
  await switchView('组长视角')
  const columns = ['成员', '计划状态', '商机数量', '商机金额', '项目推进', '渠道跟进', '其他工作', '任务执行率']
  await expect(breakdown.getByRole('columnheader')).toHaveText(columns)
  await expect(rate).toContainText('71.4%')
  expect(queries.at(-1)?.get('groupId')).toBe('team')
  await expect(breakdown.getByRole('row').filter({ hasText: '李文' })).toContainText('未创建')
  await expect(breakdown.getByRole('row').filter({ hasText: '赵敏' })).toContainText('待填写')
  await expect(page.getByRole('link', { name: '查看计划' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('team.png'), animations: 'disabled', fullPage: true })
  await page.getByText('百分比', { exact: true }).click()
  await expect(breakdown.getByRole('row').filter({ hasText: '周明' })).toContainText('87.5%')
  await expect(breakdown.getByRole('row').filter({ hasText: '周明' })).toContainText('150%')
  await switchView('自定义视角')
  const picker = page.getByRole('dialog', { name: '选择成员' })
  await picker.getByRole('checkbox', { name: '周明' }).check()
  await picker.getByRole('textbox').fill('赵敏')
  await picker.getByRole('checkbox', { name: '赵敏' }).check()
  await picker.getByRole('button', { name: '确定' }).click()
  await expect(rate).toContainText('87.5%')
  await expect(breakdown.getByRole('columnheader')).toHaveText(columns)
  await expect(breakdown.getByText('陈晓')).toHaveCount(0)
  expect(queries.at(-1)?.get('ids')).toBe('user-1,user-3')
  await page.getByRole('button', { name: '选择成员' }).click()
  await picker.getByRole('button', { name: '清空' }).click()
  await expect(picker.getByRole('button', { name: '确定' })).toBeDisabled()
  await picker.getByRole('button', { name: '取消' }).click()
  await expect(rate).toContainText('87.5%')
  await page.getByRole('button', { name: '下个月' }).click()
  await expect.poll(() => queries.at(-1)?.get('date')).toBe('2030-04-01')
  expect(queries.at(-1)?.get('scope')).toBe('custom')
  await expect(breakdown).toBeVisible()
  await expect(page.getByRole('radio', { name: '百分比' })).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('custom-rates.png'), animations: 'disabled', fullPage: true })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  revoked = true
  await page.getByRole('button', { name: '刷新计划看板' }).click()
  await expect(breakdown).toHaveCount(0)
  await expect(page.getByText(/周明/)).toHaveCount(0)
  await switchView('个人视角')
  await expect(rate).toContainText('50%')
})

test('opportunities', { tag: '@个人和组长的商机数量金额共用明细，成员看板可再次打开明细并逐层返回' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 720 })
  const period = { kind: 'month', start: '2030-03-01', end: '2030-03-31' }
  const queries: URLSearchParams[] = []
  const projects = items.slice(0, 2).flatMap((person, n) => Array.from({ length: 6 }, (_, index) => ({
    userId: person.userId, userName: person.name, type: 'opportunities', id: `${n}-${index}`, name: `${person.name}的项目 ${index + 1}`,
    code: `XM${n}${index}`, customerName: `示例客户 ${index + 1}`, amount: 125000, date: '2030-03-10', completed: true, deleted: false,
  })))
  await page.route('**/api/marketing-plans/board**', async (route) => {
    const url = new URL(route.request().url())
    const query = url.searchParams
    const personal = query.get('scope') === 'personal'
    if (url.pathname.endsWith('/scope')) return route.fulfill({ json: { groups: [{ id: 'team', name: '市场一组' }], people } })
    if (url.pathname.endsWith('/details')) {
      queries.push(query)
      const member = personal ? people[0].id : query.get('memberId')
      const dimension = query.get('dimension')
      const rows = projects.filter((p) => !member || p.userId === member)
      if (dimension === 'projects') {
        return route.fulfill({ json: { ...period, dimension, items: rows.slice(0, 3).map(({ amount: _amount, ...project }, index) => ({
          ...project, type: 'projects', completed: index < 2, date: index < 2 ? project.date : null,
        })) } })
      }
      return route.fulfill({ json: { ...period, dimension, items: rows } })
    }
    return route.fulfill({ json: { ...period, canUseChannels: true, items: personal ? items.slice(0, 1) : items } })
  })
  await page.goto('/marketing?kind=month&date=2030-03-01')
  const details = page.getByRole('dialog', { name: '商机明细' })
  const table = page.getByRole('table', { name: '月计划完成情况' })
  await table.getByRole('row').filter({ hasText: '商机数量' }).click()
  await expect(details.getByText('商机 6 个 · 金额合计 ¥750,000.00')).toBeVisible()
  await expect(details.getByText('周明的项目 1')).toHaveCount(0)
  expect(queries.at(-1)?.get('scope')).toBe('personal')
  await page.keyboard.press('Escape')
  const amount = table.getByRole('button', { name: '商机金额', exact: true })
  await amount.press('Enter')
  await expect(details.getByText('陈晓的项目 1')).toBeVisible()
  expect(queries.at(-1)?.get('dimension')).toBe('opportunities')
  await details.getByRole('button', { name: '关闭窗口' }).click()
  await expect(amount).toBeFocused()
  await page.getByText('组长视角', { exact: true }).click()
  await page.getByRole('button', { name: '商机数量达成率' }).click()
  await expect(details.getByText('商机 12 个 · 金额合计 ¥1,500,000.00')).toBeVisible()
  expect(queries.at(-1)?.get('groupId')).toBe('team')
  expect(queries.at(-1)?.has('memberId')).toBe(false)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '查看全组商机金额明细' }).click()
  await expect(details.getByText('示例客户 1', { exact: true })).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.getByText('百分比', { exact: true }).click()
  const memberTable = page.getByRole('table', { name: '成员明细' })
  await memberTable.getByRole('row').filter({ hasText: '周明' }).click()
  const member = page.getByRole('dialog', { name: '周明 · 个人看板' })
  await expect(member.getByRole('group', { name: '任务执行率' })).toContainText('87.5%')
  await expect(member.getByRole('link')).toHaveCount(0)
  await expect(member.getByRole('table').getByRole('button')).toHaveText(['商机数量', '商机金额', '项目推进', '渠道跟进', '其他工作'])
  await member.getByRole('button', { name: '项目推进', exact: true }).click()
  const progress = page.getByRole('dialog', { name: '项目推进明细' })
  await expect(progress.getByRole('columnheader')).toHaveText(['项目名称 / 编号', '关联客户', '计划成员', '最近跟进', '执行状态'])
  await expect(progress.getByText('已完成 2 / 3 项', { exact: true })).toBeVisible()
  await expect(progress).not.toContainText('¥')
  await page.keyboard.press('Escape')
  await expect(progress).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('member.png'), animations: 'disabled' })
  const drill = member.getByRole('button', { name: '商机金额', exact: true })
  await drill.click()
  await expect(details.getByText('周明的项目 1')).toBeVisible()
  await expect(details.getByText('陈晓的项目 1')).toHaveCount(0)
  expect(queries.at(-1)?.get('memberId')).toBe('user-1')
  expect(queries.at(-1)?.get('groupId')).toBe('team')
  expect(queries.at(-1)?.get('date')).toBe(period.start)
  await page.screenshot({ path: testInfo.outputPath('member-opportunities.png'), animations: 'disabled' })
  const search = details.getByRole('textbox')
  await search.fill('XM13')
  await expect(details.getByText('商机 1 个 · 金额合计 ¥125,000.00')).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(details).toHaveCount(0)
  await expect(drill).toBeFocused()
  const quantity = member.getByRole('button', { name: '商机数量', exact: true })
  await quantity.click()
  await expect(details.getByText('周明的项目 1')).toBeVisible()
  await details.getByRole('button', { name: '关闭窗口' }).click()
  await expect(quantity).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(memberTable.getByRole('button', { name: '周明' })).toBeFocused()
  await expect(page.getByRole('radio', { name: '百分比' })).toBeChecked()
  await memberTable.getByRole('button', { name: '赵敏' }).click()
  await expect(page.getByRole('dialog', { name: '赵敏 · 个人看板' }).getByText('计划待填写')).toBeVisible()
})

test('permissions', { tag: '@普通用户看板不开放组长范围，未授权的渠道不参与执行率' }, async ({ page }, testInfo) => {
  await loginAdmin(page)
  await page.setViewportSize({ width: 1366, height: 560 })
  await page.evaluate(() => {
    localStorage.setItem('mantine-color-scheme-value', 'dark')
    localStorage.setItem('custom-theme', '#6655CC')
  })
  await page.route('**/api/marketing-plans/board**', (route) => {
    if (route.request().url().endsWith('/scope')) return route.fulfill({ json: { groups: [], people: [people[0]] } })
    return route.fulfill({ json: {
      kind: 'week', start: '2030-02-25', end: '2030-03-03', canUseChannels: false,
      items: [{ ...items[0], metrics: { ...items[0].metrics, channels: null } }],
    } })
  })
  await page.goto('/marketing?kind=week&date=2030-03-01')
  await expect(page.getByRole('group', { name: '任务执行率' })).toContainText('40%')
  await expect(page.getByRole('radio', { name: '组长视角' })).toBeDisabled()
  await expect(page.getByRole('table').getByText('渠道跟进')).toHaveCount(0)
  await expect(page.getByText(/无渠道权限/)).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: testInfo.outputPath('board-dark.png'), animations: 'disabled', fullPage: true })
})
