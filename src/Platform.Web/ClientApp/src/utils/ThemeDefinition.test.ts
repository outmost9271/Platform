import { expect, it } from 'vitest'
import { baseTheme, createAppTheme } from './ThemeDefinition'

it('展示页与生产代码共用同一个默认主题，不复制色板和默认控件', () => {
  expect(createAppTheme()).toBe(baseTheme)
  expect(createAppTheme('invalid')).toBe(baseTheme)
  expect(baseTheme.primaryColor).toBe('brand')
  expect(baseTheme.components?.ActionIcon?.defaultProps?.variant).toBe('transparent')
})

it('自定义品牌只扩展品牌色与头像默认色，不覆盖固定语义色和布局', () => {
  const theme = createAppTheme('#6655CC')
  expect(theme.primaryColor).toBe('custom')
  expect(theme.colors?.custom).toHaveLength(10)
  expect(theme.colors?.alert).toBe(baseTheme.colors?.alert)
  expect(theme.colors?.gray).toBe(baseTheme.colors?.gray)
  expect(theme.breakpoints).toBe(baseTheme.breakpoints)
  expect(theme.components?.Modal).toBe(baseTheme.components?.Modal)
  expect(baseTheme.colors).not.toHaveProperty('custom')
})
