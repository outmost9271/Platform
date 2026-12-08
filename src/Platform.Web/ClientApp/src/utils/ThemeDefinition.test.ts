import { DEFAULT_THEME, luminance, mergeMantineTheme } from '@mantine/core'
import { expect, it } from 'vitest'
import { appCssVariables, baseTheme, createAppTheme, primaryButtonText } from './ThemeDefinition'
import { commonBreakpoints, layoutBreakpoints, postcssBreakpoints } from './breakpoints'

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

it('品牌主操作的正常与悬停色阶均有至少4.5的文字对比度', () => {
  for (const color of [undefined, '#6655CC', '#FFFFFF', '#000000', '#FFEE00', '#888888', '#FF0000', '#00FFFF']) {
    const theme = createAppTheme(color)
    const palette = theme.colors![theme.primaryColor!]!
    for (const shade of [6, 7, 8, 9]) {
      const background = palette[shade]
      const a = luminance(background)
      const b = luminance(primaryButtonText(background))
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${color}:${shade}`).toBeGreaterThanOrEqual(4.5)
    }
  }
})

it('默认与自定义品牌的选中对勾在实际选中底上至少 3:1', () => {
  for (const color of [undefined, '#6655CC', '#000000', '#FFFFFF', '#FFFF00', '#FF0000', '#00FFFF']) {
    const tokens = appCssVariables(mergeMantineTheme(DEFAULT_THEME, createAppTheme(color)))
    for (const scheme of ['light', 'dark'] as const) {
      const a = luminance(tokens[scheme]['--app-option-selected'])
      const b = luminance(tokens[scheme]['--app-option-check'])
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${color}:${scheme}`).toBeGreaterThanOrEqual(3)
    }
  }
})

it('通用断点共用一份来源，汇报宽屏布局单独命名', async () => {
  const { default: config } = await import(new URL('../../postcss.config.mjs', import.meta.url).href)
  const actualVariables = config.plugins['postcss-simple-vars'].variables
  for (const [name, value] of Object.entries(commonBreakpoints)) {
    expect(baseTheme.breakpoints?.[name]).toBe(value)
    expect(postcssBreakpoints[`mantine-breakpoint-${name}`]).toBe(value)
    expect(actualVariables[`mantine-breakpoint-${name}`]).toBe(value)
  }
  expect(layoutBreakpoints['reports-workspace-wide']).toBe('75em')
})
