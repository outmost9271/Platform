import {
  DEFAULT_THEME,
  defaultVariantColorsResolver,
  getCSSColorVariables,
  getPrimaryShade,
  luminance,
  mergeMantineTheme,
  toRgba,
} from '@mantine/core'
import { expect, it } from 'vitest'
import { appCssVariables, baseTheme, createAppTheme, primaryButtonText } from './ThemeDefinition'
import { commonBreakpoints, postcssBreakpoints } from './breakpoints'

it('展示页与生产代码共用同一个默认主题，不复制色板和默认控件', () => {
  expect(createAppTheme()).toBe(baseTheme)
  expect(createAppTheme('invalid')).toBe(baseTheme)
  expect(baseTheme.primaryColor).toBe('brand')
  expect(baseTheme.components?.ActionIcon?.defaultProps?.variant).toBe('light')
  expect(baseTheme.components?.Button?.defaultProps?.variant).toBe('filled')
  expect(baseTheme.components?.Input?.defaultProps?.variant).toBe('filled')
  expect(baseTheme.primaryShade).toEqual({ light: 8, dark: 6 })
  expect(baseTheme.respectReducedMotion).toBe(true)
  expect(baseTheme.components?.SegmentedControl?.defaultProps).toMatchObject({
    withItemsBorders: false, transitionDuration: 120,
  })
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

it('默认主题以浅色选中项区分导航和实心主操作，自定义品牌不覆盖中性表面', () => {
  const defaults = appCssVariables(mergeMantineTheme(DEFAULT_THEME, baseTheme))
  const custom = appCssVariables(mergeMantineTheme(DEFAULT_THEME, createAppTheme('#6655CC')))
  for (const scheme of ['light', 'dark'] as const) {
    const day = scheme === 'light'
    const tokens = defaults[scheme]
    expect(tokens['--app-page-surface']).toBe(day ? '#FFFFFF' : '#2B2E32')
    expect(tokens['--app-nav-surface']).toBe(day ? '#FFFFFF' : '#24272B')
    expect(tokens['--app-page-field']).toBe(day ? '#F8F9FA' : '#3B4045')
    expect(tokens['--app-input-surface']).toBe(day ? tokens['--app-page-surface'] : tokens['--app-page-field'])
    expect(tokens['--app-input-border']).toBe(day ? '#DADDE1' : 'transparent')
    expect(tokens['--app-list-header-bg']).toBe(day ? '#FFFFFF' : '#363B40')
    expect(tokens['--app-nav-active-bg']).toBe(day ? '#D9F3ED' : 'rgb(47, 76, 75)')
    expect(tokens['--app-nav-active-color']).toBe(day ? '#006456' : '#7BD8C7')
    expect(tokens['--mantine-color-default']).toBe(tokens['--app-input-surface'])
    expect(tokens['--mantine-color-default-border']).toBe(tokens['--app-input-border'])
    expect(custom[scheme]['--app-nav-active-bg']).not.toBe(tokens['--app-nav-active-bg'])
    for (const key of [
      '--app-page-surface', '--app-nav-surface', '--app-page-field', '--app-list-header-bg',
      '--app-control-hover', '--app-picker-surface', '--app-input-surface', '--app-input-border',
      '--mantine-color-text', '--mantine-color-dimmed', '--mantine-color-placeholder',
    ] as const) {
      expect(custom[scheme][key]).toBe(tokens[key])
    }
  }
})

it('默认夜间从侧栏到字段逐层提亮，实心操作用青底黑字，输入提示弱于辅助文字', () => {
  const { dark } = appCssVariables(mergeMantineTheme(DEFAULT_THEME, baseTheme))
  const fill = dark['--mantine-color-brand-filled']
  const hover = dark['--mantine-color-brand-filled-hover']
  const layers = [
    '--app-nav-surface', '--app-page-surface', '--app-list-header-bg', '--app-page-field', '--app-control-hover',
  ] as const
  for (let i = 1; i < layers.length; i++) {
    expect(luminance(dark[layers[i]])).toBeGreaterThan(luminance(dark[layers[i - 1]]))
  }
  expect(fill).toBe('rgb(43, 170, 151)')
  expect(dark['--app-filled-foreground']).toBe('#000000')
  expect(dark['--app-filled-hover-foreground']).toBe('#000000')
  expect(luminance(hover)).toBeGreaterThan(luminance(fill))
  expect(luminance(hover)).toBeLessThan(luminance(dark['--mantine-color-anchor']))
  expect(dark['--app-field-focus']).toBe('#41C3AE')
  expect(luminance(dark['--mantine-color-placeholder'])).toBeLessThan(luminance(dark['--mantine-color-dimmed']))
})

it('正常状态使用比选中项更轻的青绿底，不跟随个人品牌变色', () => {
  const defaults = appCssVariables(mergeMantineTheme(DEFAULT_THEME, baseTheme))
  const custom = appCssVariables(mergeMantineTheme(DEFAULT_THEME, createAppTheme('#6655CC')))
  for (const scheme of ['light', 'dark'] as const) {
    const css = defaults[scheme]
    const page = luminance(css['--app-page-surface'])
    const strength = (bg: string) => Math.abs(luminance(bg) - page)
    expect(strength(css['--mantine-color-teal-light'])).toBeGreaterThan(0)
    expect(strength(css['--mantine-color-teal-light'])).toBeLessThan(strength(css['--app-nav-active-bg']))
    for (const key of ['--mantine-color-teal-light', '--mantine-color-teal-light-hover', '--mantine-color-teal-light-color'] as const) {
      expect(custom[scheme][key]).toBe(css[key])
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

function composite(base: string, overlay: string, opacity = toRgba(overlay).a) {
  const front = toRgba(overlay)
  const back = toRgba(base)
  const channels = (['r', 'g', 'b'] as const).map((c) => Math.round(back[c] + (front[c] - back[c]) * opacity))
  return `rgb(${channels.join(', ')})`
}

const brands = [
  undefined, '#6655CC', '#FFFFFF', '#000000', '#888888', '#FF0000', '#0000FF', '#00FF00',
  '#FFFF00', '#BBBB00', '#00FFFF', '#DDBBFF', '#445566',
]

it.each(brands)('品牌 %s：按实际日夜表面检查链接、辅助按钮、导航、树、页码及实心日期', (brand) => {
  const theme = mergeMantineTheme(DEFAULT_THEME, createAppTheme(brand))
  const tokens = appCssVariables(theme)
  const color = theme.primaryColor
  const prefix = `--mantine-color-${color}` as const
  const { dark } = theme.colors
  for (const scheme of ['light', 'dark'] as const) {
    const day = scheme === 'light'
    const css = tokens[scheme]
    const mantine = getCSSColorVariables({ theme, color, colorScheme: scheme })
    const check = (token: keyof typeof css, background: string, minimum = 4.5) => {
      const a = luminance(css[token])
      const b = luminance(background)
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      expect(ratio, `${scheme} ${token}: ${css[token]} / ${background}`).toBeGreaterThanOrEqual(minimum)
    }
    const page = css['--app-page-surface']
    const panel = day ? theme.white : dark[6]
    const hover = day ? css['--app-control-hover'] : composite(page, css['--mantine-color-text'], 0.07)
    const tint = css[`${prefix}-light`]
    for (const surface of [page, panel, hover, css['--app-page-field'], css['--app-control-hover'], css['--app-nav-surface']]) {
      check('--mantine-color-text', surface)
      check('--mantine-color-dimmed', surface)
      check('--mantine-color-anchor', surface)
      check(`${prefix}-outline`, surface)
      check(`${prefix}-outline`, composite(surface, mantine[`${prefix}-outline-hover`]))
      check(`${prefix}-light-color`, surface)
    }
    check('--mantine-color-anchor', tint)
    check(`${prefix}-light-color`, tint)
    check('--app-light-hover-color', css[`${prefix}-light-hover`])
    check('--app-tinted-text', tint)
    check('--app-tinted-text', composite(panel, tint, 0.58))
    const card = composite(page, theme.white, day ? 0.55 : 0.04)
    check('--app-tinted-text', composite(card, theme.colors[color][5], 0.1))
    const shade = getPrimaryShade(theme, scheme)
    expect(css['--app-field-focus']).toBe(theme.colors[color][shade])
    if (day || brand) {
      expect(css[`${prefix}-filled`]).toBe(theme.colors[color][shade])
      expect(css[`${prefix}-filled-hover`]).toBe(theme.colors[color][shade + 1])
    } else {
      check(`${prefix}-filled`, page, 3)
      check(`${prefix}-filled`, css['--app-page-field'], 3)
      check(`${prefix}-filled`, css['--app-control-hover'], 3)
    }
    check('--app-filled-foreground', css[`${prefix}-filled`])
    check('--app-filled-hover-foreground', css[`${prefix}-filled-hover`])
    check('--mantine-color-placeholder', css['--app-input-surface'])
    check('--mantine-color-placeholder', day ? css['--app-page-field'] : css['--app-control-hover'])
    check('--app-tab-active-color', css['--app-tab-active-bg'])
    check('--app-tree-active-color', css['--app-tree-active-bg'])
    check('--app-nav-active-color', css['--app-nav-active-bg'])
    expect(css['--app-tab-active-bg']).toBe(day ? page : css['--app-nav-active-bg'])
    expect(css['--app-tree-active-bg']).toBe(css['--app-nav-active-bg'])
    expect(css['--app-nav-active-bg']).not.toBe(css['--app-nav-surface'])
    expect(css['--app-nav-active-bg']).not.toBe(css['--app-page-surface'])
    check('--app-list-header-color', css['--app-list-header-bg'])
    check('--app-control-mark', css['--app-page-field'], 3)
    check('--app-control-mark', css['--app-control-hover'], 3)
    check('--mantine-color-teal-light-color', css['--mantine-color-teal-light'])
    check('--mantine-color-teal-light-color', css['--mantine-color-teal-light-hover'])
    check('--app-page-focus-edge', page, 3)
    check('--app-picker-focus-edge', css['--app-picker-surface'], 3)
    check('--app-nav-tooltip-color', css['--app-nav-tooltip-bg'])
    if (!day) check('--app-panel-dimmed', panel)
  }
})

it('当前品牌共用实底和浅底操作前景，保留显式语义色', () => {
  const theme = mergeMantineTheme(DEFAULT_THEME, createAppTheme('#FFFF00'))
  for (const variant of ['light', 'subtle', 'outline', 'filled', 'default']) {
    for (const color of ['custom', 'red', 'green', 'orange', 'blue', 'gray']) {
      const input = { theme, color, variant }
      const original = defaultVariantColorsResolver(input)
      const expected = { ...original }
      if (color === 'custom' && variant === 'filled') {
        expected.color = 'var(--app-filled-foreground)'
        expected.hoverColor = 'var(--app-filled-hover-foreground)'
      }
      if (color === 'custom' && ['light', 'subtle'].includes(variant)) expected.hoverColor = 'var(--app-light-hover-color)'
      expect(theme.variantColorResolver(input)).toEqual(expected)
    }
  }
})

it('主题与样式共用一份通用断点', async () => {
  const { default: config } = await import(new URL('../../../postcss.config.mjs', import.meta.url).href)
  const actualVariables = config.plugins['postcss-simple-vars'].variables
  for (const [name, value] of Object.entries(commonBreakpoints)) {
    expect(baseTheme.breakpoints?.[name]).toBe(value)
    expect(postcssBreakpoints[`mantine-breakpoint-${name}`]).toBe(value)
    expect(actualVariables[`mantine-breakpoint-${name}`]).toBe(value)
  }
})
