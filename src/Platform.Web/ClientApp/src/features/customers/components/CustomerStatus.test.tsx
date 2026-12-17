import { MantineProvider } from '@mantine/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { registrationStatuses } from '../api/customersApi'
import { CustomerStatus, customerStatusAppearance, renderCustomerStatusOption } from './CustomerStatus'

describe('客户登记状态', () => {
  it.each(registrationStatuses)('在行内和下拉选项中为 %s 显示带图标的描边徽标', (status) => {
    const label = `customers.status.${status}`
    const html = renderToStaticMarkup(
      <MantineProvider>
        <button type="button">
          <CustomerStatus status={status} />
          {renderCustomerStatusOption({ option: { value: status, label } })}
        </button>
      </MantineProvider>
    )
    const button = html.slice(html.indexOf('<button'), html.indexOf('</button>'))
    expect(button).not.toMatch(/<(?:div|p)\b/)
    expect(button.match(/mantine-Badge-root/g)).toHaveLength(2)
    expect(button.match(/data-variant="outline"/g)).toHaveLength(2)
    expect(button.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(2)
    expect(button).toContain(`>${label}</span>`)
  })

  it('每种状态都有不同的颜色和图标，不仅靠颜色区分', () => {
    const colors = new Set(registrationStatuses.map((status) => customerStatusAppearance[status].color))
    const icons = new Set(registrationStatuses.map((status) => customerStatusAppearance[status].icon))
    expect(colors.size).toBe(registrationStatuses.length)
    expect(icons.size).toBe(registrationStatuses.length)
  })

  it('全部状态是筛选入口，不作为登记状态展示', () => {
    expect(renderCustomerStatusOption({ option: { value: 'all', label: '全部状态' } })).toBe('全部状态')
  })
})
