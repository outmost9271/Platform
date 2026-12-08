import { expect, test, type Page } from '@playwright/test'
import type { FollowUp, Ticket } from '../../src/components/serviceTickets/serviceTicketsApi'

const levels = [
  ['p1_data_loss', 'P1-数据丢失或损坏（配置/日志/文件/快照/元数据）'],
  ['p1_security', 'P1-被通报或有严重安全事件（信息泄露、勒索、银狐等）'],
  ['p1_complaint', 'P1-客户投诉、遭到舆论影响或经济损失'],
  ['p1_key_function', 'P1-产品关键功能不可用，但无业务影响'],
  ['p2_function_hardware', 'P2-产品功能效果不达预期或关键配件硬件故障'],
  ['p2_network_business', 'P2-部分网络或业务有显著影响'],
  ['p2_virus', 'P2-较多终端遭受病毒感染'],
  ['p3_analysis', 'P3-对业务影响有限的排查或分析类问题'],
  ['p4_consultation', 'P4-咨询类问题'],
].map(([value, label]) => ({ value, label }))

// Beijing is already on the 11th while UTC is still on the 10th.
const today = '2026-12-11'
const yesterday = '2026-12-10'
const tomorrow = '2026-12-12'
const dayButton = (page: Page, day: string) => page.getByRole('button', { name: day, exact: true })

async function mockTickets(page: Page) {
  const tickets: Ticket[] = []
  const followUps: FollowUp[] = []
  let failFollowUp = true
  let followUpPosts = 0
  await page.route('**/api/product-lines/options**', (route) =>
    route.fulfill({ json: [{ id: 'product', name: '安全产品线' }] })
  )
  await page.route('**/api/service-tickets**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.endsWith('/options/problem-levels')) return route.fulfill({ json: levels })
    if (url.pathname.endsWith('/options/customers'))
      return route.fulfill({
        json: [
          { id: 'customer-a', name: '客户甲' },
          { id: 'customer-b', name: '客户乙' },
        ],
      })
    if (url.pathname.endsWith('/options/contacts'))
      return route.fulfill({
        json:
          url.searchParams.get('customerId') === 'customer-a'
            ? [{ id: 'contact-a', name: '甲联系人', phones: ['13800138000'], salutation: '黎工' }]
            : [],
      })
    if (request.method() !== 'GET') expect(request.headers()['x-csrf-token']).toBe('csrf')
    if (url.pathname.endsWith('/follow-ups/dates'))
      return route.fulfill({ json: followUps.map((item) => item.followUpDate).filter(Boolean) })
    if (url.pathname.endsWith('/follow-ups')) {
      if (request.method() === 'GET')
        return route.fulfill({ json: { items: followUps, total: followUps.length, page: 1 } })
      followUpPosts++
      const input = request.postDataJSON()
      expect(input.followUpDate).toBe(input.handlingMethod === 'on_site' ? today : yesterday)
      if (input.handlingMethod === 'on_site') {
        expect(input.timeSlots).toEqual(['morning', 'evening'])
        expect(input.travelHours).toBe(24)
      } else {
        expect(input.handlingMethod).toBe('remote')
        expect(input.timeSlots).toEqual(['afternoon'])
        expect(input.travelHours).toBeNull()
      }
      if (failFollowUp) {
        failFollowUp = false
        return route.fulfill({ status: 500, json: {} })
      }
      const item = {
        id: `follow-up-${followUpPosts}`,
        ...input,
        authorName: '测试员工',
        createdAt: Date.now(),
      }
      followUps.push(item)
      return route.fulfill({ status: 201, json: item })
    }
    if (url.pathname === '/api/service-tickets') {
      if (request.method() === 'GET')
        return route.fulfill({ json: { items: tickets, total: tickets.length, page: 1, requestToken: 'csrf' } })
      const input = request.postDataJSON()
      expect(input.customerId).toBe('customer-b')
      expect(input.contactId).toBeNull()
      expect(input.faultHandling).toEqual({ problemLevel: 'p1_data_loss', productLineId: 'product' })
      expect('handlingMethod' in input).toBe(false)
      expect(input.startDate).toBe(yesterday)
      const ticket: Ticket = {
        id: 'ticket',
        ...input,
        customerName: '客户乙',
        contact: null,
        createdAt: Date.now(),
        completedAt: null,
        completionDetails: null,
        faultHandling: { ...input.faultHandling, productLineName: '安全产品线' },
      }
      tickets.push(ticket)
      return route.fulfill({ status: 201, json: ticket })
    }
    const [, , , , segment, rowId] = url.pathname.split('/')
    if (segment === 'follow-ups') {
      const index = followUps.findIndex((item) => item.id === rowId)
      if (request.method() === 'DELETE') followUps.splice(index, 1)
      else {
        expect(request.method()).toBe('PUT')
        Object.assign(followUps[index], request.postDataJSON())
      }
      return route.fulfill({ status: 204 })
    }
    const ticket = tickets[0]
    if (request.method() === 'PUT')
      ticket.faultHandling.problemLevel = request.postDataJSON().faultHandling.problemLevel
    else if (request.method() === 'DELETE') tickets.length = 0
    else if (segment === 'complete') {
      ticket.completedAt = Date.now()
      ticket.completionDetails = request.postDataJSON().completionDetails
    } else if (segment === 'reopen') {
      ticket.completedAt = null
      ticket.completionDetails = null
    } else return route.fulfill({ json: { ticket, requestToken: 'csrf' } })
    return route.fulfill({ status: 204 })
  })
  return { followUpPosts: () => followUpPosts }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`工单选择关联资料、故障模块和跟进：${scheme}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T16:30:00Z'))
    await page.addInitScript((scheme) => localStorage.setItem('mantine-color-scheme-value', scheme), scheme)
    const mocked = await mockTickets(page)
    await page.goto('/reports?section=service-tickets')
    await page.getByRole('button', { name: '新增服务工单', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('处理开始时间', { exact: true })).toHaveText('2026年12月11日')
    await expect(dialog.getByLabel('联系人', { exact: true })).toBeDisabled()
    await expect(dialog.getByLabel('问题等级', { exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('link')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: /新增客户|新增联系人/ })).toHaveCount(0)
    await dialog.getByLabel('客户名称', { exact: true }).click()
    await page.getByRole('option', { name: '客户甲', exact: true }).click()
    await dialog.getByLabel('联系人', { exact: true }).click()
    await page.getByRole('option', { name: /甲联系人/ }).click()
    await expect(dialog.getByLabel('联系人', { exact: true })).toHaveValue(/甲联系人/)
    await dialog.getByLabel('客户名称', { exact: true }).click()
    await page.getByRole('option', { name: '客户乙', exact: true }).click()
    await expect(dialog.getByLabel('联系人', { exact: true })).toHaveValue('')
    await dialog.getByLabel('联系人', { exact: true }).click()
    await expect(page.getByRole('option', { name: /甲联系人/ })).toHaveCount(0)
    await dialog.getByLabel('工单类型', { exact: true }).click()
    await page.getByRole('option', { name: '故障处理', exact: true }).click()
    await dialog.getByLabel('问题等级', { exact: true }).click()
    await expect(page.getByRole('option')).toHaveCount(9)
    for (const level of levels) await expect(page.getByRole('option', { name: level.label, exact: true })).toBeVisible()
    await page.getByRole('option', { name: levels[0].label, exact: true }).click()
    await dialog.getByLabel('产品线', { exact: true }).click()
    await page.getByRole('option', { name: '安全产品线', exact: true }).click()
    await expect(dialog.getByRole('radio')).toHaveCount(0)
    await expect(dialog.getByText('处理方式', { exact: true })).toHaveCount(0)
    await dialog.getByLabel('处理开始时间', { exact: true }).click()
    await expect(page.locator('[data-status="submitted"], [data-status="missing"]')).toHaveCount(0)
    await expect(dayButton(page, today)).toHaveAttribute('data-selected', 'true')
    await expect(dayButton(page, tomorrow)).toBeDisabled()
    const ticketDay = dayButton(page, yesterday)
    const ticketCell = (await ticketDay.boundingBox())!
    expect(ticketCell.width).toBe(40)
    expect(ticketCell.height).toBe(40)
    await ticketDay.click()
    await dialog.getByRole('button', { name: '保存并开始跟进', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await expect(page).toHaveURL(/ticket=ticket/)
    const basic = page.getByRole('region', { name: '工单基础信息', exact: true })
    await expect(basic).toContainText('客户乙')
    await expect(basic).toContainText('未选择联系人')
    await expect(basic).not.toContainText('登记状态')
    await expect(basic).not.toContainText('处理方式')
    const following = page.getByRole('region', { name: '跟进记录', exact: true })
    const followUpDate = following.getByLabel('跟进日期', { exact: true })
    await expect(followUpDate).toHaveText('2026年12月11日')
    await followUpDate.click()
    await expect(dayButton(page, today)).toHaveAttribute('data-selected', 'true')
    await expect(dayButton(page, tomorrow)).toBeDisabled()
    await expect(page.locator('[data-status="missing"]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await following.getByRole('radio', { name: '现场', exact: true }).check()
    await expect(following.getByLabel('路程时间（小时）', { exact: true })).toHaveValue('2 小时')
    await following.getByLabel('路程时间（小时）', { exact: true }).click()
    await expect(page.getByRole('option')).toHaveCount(24)
    await page.getByRole('option', { name: '24 小时', exact: true }).click()
    await following.getByLabel('跟进内容').fill('已完成远程排查，持续跟进。')
    await following.getByRole('button', { name: '添加跟进', exact: true }).click()
    await expect(following.getByText('请至少选择一个时间段。')).toBeVisible()
    await following.getByRole('checkbox', { name: '上午', exact: true }).check()
    await following.getByRole('checkbox', { name: '晚上', exact: true }).check()
    await following.getByRole('button', { name: '添加跟进', exact: true }).evaluate((button) => {
      const form = button.closest('form')!
      form.requestSubmit()
      form.requestSubmit()
    })
    await expect(following.getByRole('alert')).toContainText('保存失败')
    expect(mocked.followUpPosts()).toBe(1)
    await expect(following.getByLabel('跟进内容')).toHaveValue('已完成远程排查，持续跟进。')
    await following.getByRole('button', { name: '添加跟进', exact: true }).click()
    await expect(following.getByRole('listitem')).toContainText('已完成远程排查，持续跟进。')
    await expect(following.getByRole('listitem')).toContainText('测试员工')
    expect(mocked.followUpPosts()).toBe(2)
    await expect(following.getByRole('listitem')).not.toContainText('Invalid Date')
    await expect(following.getByRole('listitem')).toContainText('上午、晚上')
    await expect(following.getByRole('listitem')).toContainText('现场')
    await expect(following.getByRole('listitem')).toContainText('路程 24 小时')
    await expect(followUpDate).toHaveText('2026年12月11日')
    await expect(following.getByText('当天已有跟进记录，请选择其他日期。')).toBeVisible()
    await followUpDate.click()
    const marked = page
      .getByRole('button', { name: /^\d{4}-\d{2}-\d{2}$/ })
      .filter({ has: page.locator('[data-status="submitted"]') })
    await expect(marked).toHaveCount(1)
    await expect(marked).toBeDisabled()
    await expect(page.locator('[data-status="missing"]')).toHaveCount(0)
    const icon = (await marked.locator('svg').boundingBox())!
    expect(icon.width).toBe(16)
    expect(icon.height).toBe(16)
    await dayButton(page, yesterday).click()
    await following.getByRole('checkbox', { name: '下午', exact: true }).check()
    await following.getByRole('radio', { name: '远程', exact: true }).check()
    await expect(following.getByLabel('路程时间（小时）', { exact: true })).toHaveCount(0)
    await following.getByLabel('跟进内容').fill('远程继续跟进')
    await following.getByRole('button', { name: '添加跟进', exact: true }).click()
    await expect(following.getByRole('listitem')).toHaveCount(2)
    await page.reload()
    await expect(following.getByRole('listitem').filter({ hasText: '已完成远程排查，持续跟进。' })).toContainText(
      '路程 24 小时'
    )
    await expect(following.getByRole('listitem').filter({ hasText: '远程继续跟进' })).toContainText('下午 · 远程')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)

    const choose = async (menu: ReturnType<Page['getByRole']>, action: string) => {
      await menu.click()
      await page.getByRole('menuitem', { name: action, exact: true }).click()
    }
    const confirm = () => dialog.getByRole('button', { name: '确认', exact: true }).click()
    const ticketMenu = page.getByRole('button', { name: '工单操作', exact: true })
    await ticketMenu.click()
    await expect(page.getByRole('menuitem')).toHaveText(['编辑工单', '删除工单'])
    await page.getByRole('menuitem', { name: '编辑工单', exact: true }).click()
    await expect(dialog.getByLabel('客户名称')).toHaveValue('客户乙')
    await dialog.getByLabel('问题等级').click()
    await page.getByRole('option', { name: levels[8].label }).click()
    await dialog.getByRole('button', { name: '保存修改' }).click()
    await expect(page.getByText(levels[8].label, { exact: true })).toBeVisible()

    const first = following.getByRole('listitem').filter({ hasText: '已完成远程排查' })
    await choose(first.getByRole('button', { name: '跟进操作', exact: true }), '编辑跟进')
    await expect(dialog.getByLabel('跟进内容')).toHaveValue('已完成远程排查，持续跟进。')
    await dialog.getByLabel('跟进内容').fill('现场跟进已补正')
    await dialog.getByRole('button', { name: '保存修改' }).click()
    const corrected = following.getByRole('listitem').filter({ hasText: '现场跟进已补正' })
    await expect(corrected).toBeVisible()
    const add = following.getByRole('button', { name: '添加跟进', exact: true })
    await expect(add).toBeDisabled()
    const rowMenu = corrected.getByRole('button', { name: '跟进操作', exact: true })
    await choose(rowMenu, '删除跟进')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(corrected).toBeVisible()
    await expect(add).toBeDisabled()
    await choose(rowMenu, '删除跟进')
    await confirm()
    await expect(corrected).toHaveCount(0)
    await expect(add).toBeEnabled()
    await followUpDate.click()
    await expect(dayButton(page, today)).toBeEnabled()
    await expect(dayButton(page, yesterday)).toBeDisabled()
    await dayButton(page, today).click()
    await following.getByRole('checkbox', { name: '上午', exact: true }).check()
    await following.getByRole('checkbox', { name: '晚上', exact: true }).check()
    await following.getByRole('radio', { name: '现场', exact: true }).check()
    await following.getByLabel('路程时间（小时）', { exact: true }).click()
    await page.getByRole('option', { name: '24 小时', exact: true }).click()
    await following.getByLabel('跟进内容').fill('同日重新提交')
    await add.click()
    const replacement = following.getByRole('listitem').filter({ hasText: '同日重新提交' })
    await expect(replacement).toBeVisible()
    await expect(add).toBeDisabled()
    await page.getByRole('button', { name: '完结工单', exact: true }).click()
    await dialog.getByLabel('工单详情').fill('   ')
    await dialog.getByRole('button', { name: '确认完结' }).click()
    await expect(dialog.getByText('此项为必填项。')).toBeVisible()
    await dialog.getByLabel('工单详情').fill('故障已排除，客户确认恢复。')
    await dialog.getByRole('button', { name: '确认完结' }).click()
    const completion = page.getByRole('region', { name: '工单详情' })
    await expect(completion).toContainText('故障已排除，客户确认恢复。')
    await expect(add).toHaveCount(0)
    await page.getByRole('button', { name: '返回服务工单' }).click()
    await expect(page.getByRole('listitem').getByText('已完结')).toBeVisible()
    await page.getByRole('button', { name: '查看与跟进' }).click()
    await choose(ticketMenu, '重新打开工单')
    await confirm()
    await expect(completion).toHaveCount(0)
    await expect(following.getByRole('listitem')).toHaveCount(2)
    await expect(replacement.getByRole('button', { name: '跟进操作', exact: true })).toBeVisible()
    await choose(ticketMenu, '删除工单')
    await confirm()
    await expect(page.getByRole('button', { name: '查看与跟进' })).toHaveCount(0)
  })
}
