import { MantineProvider } from '@mantine/core'
import { mdiAccountMultipleOutline, mdiTicketOutline, mdiViewDashboardOutline } from '@mdi/js'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { IconTabs } from '@App/layout/IconTabs'
import { customerReturn } from '../public/customerLinks'

it('客户标签先于操作，显示明确的零条计数且只挂载当前面板', () => {
  const tabs = [
    { tabKey: 'overview', icon: mdiViewDashboardOutline, label: '客户概览' },
    { tabKey: 'contacts', icon: mdiAccountMultipleOutline, label: '联系人', count: 0 },
    { tabKey: 'tickets', icon: mdiTicketOutline, label: '服务工单', count: 2 },
  ]
  const html = renderToStaticMarkup(<MantineProvider>
    <IconTabs aria-label="客户详情" active={0} tabs={tabs} onTabChange={() => {}}
      asidePosition="end" aside={<button type="button">操作入口</button>}>
      当前面板
    </IconTabs>
  </MantineProvider>)
  expect(html.indexOf('客户概览')).toBeGreaterThan(0)
  expect(html.indexOf('客户概览')).toBeLessThan(html.indexOf('联系人'))
  expect(html).toContain('>0</span>')
  expect(html).toContain('>2</span>')
  expect(html.indexOf('服务工单')).toBeLessThan(html.indexOf('操作入口'))
  expect(html.match(/当前面板/g)).toHaveLength(1)
})

it.each(['projects', 'tickets'] as const)('从 %s 返回原客户、原页和原列表，不采纳任意返回地址', (tab) => {
  const source = { tab, customerId: 'id&tab=contacts', page: 3, listKey: 'key', from: '/other' }
  expect(customerReturn(source, tab)).toEqual({
    to: `/customers?customer=id%26tab%3Dcontacts&tab=${tab}&page=3`, state: { listKey: 'key' },
  })
  expect(customerReturn({ ...source, page: -1 }, tab)?.to).not.toContain('&page=')
  expect(customerReturn({ ...source, tab: 'elsewhere' }, tab)).toBeUndefined()
  expect(customerReturn({ ...source, customerId: '' }, tab)).toBeUndefined()
  expect(customerReturn(null, tab)).toBeUndefined()
})
