import { MantineProvider } from '@mantine/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CustomerStatus, customerStatusColor } from './CustomerStatus'

describe('客户状态的跨页面语义', () => {
  it('注销与吊销为红色，异常为橙色，正常不使用危险色', () => {
    for (const status of ['cancelled', 'revoked', 'revoked_not_cancelled'] as const)
      expect(customerStatusColor(status)).toBe('red')
    for (const status of ['abnormal', 'other_abnormal'] as const) expect(customerStatusColor(status)).toBe('orange')
    expect(customerStatusColor('normal')).toBeUndefined()
  })

  it('紧凑摘要可省略正常状态，客户管理的状态列和详情保留正常文本而不是增加徽标', () => {
    const render = (showNormal: boolean) =>
      renderToStaticMarkup(
        <MantineProvider>
          <CustomerStatus status="normal" showNormal={showNormal} />
        </MantineProvider>
      )
    expect(render(false)).not.toContain('customers.status.normal')
    expect(render(true)).toContain('customers.status.normal')
    expect(render(true)).not.toContain('mantine-Badge-root')
  })
})
