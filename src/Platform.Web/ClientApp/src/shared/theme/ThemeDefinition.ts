import { generateColors } from '@mantine/colors-generator'
import {
  ActionIcon,
  Avatar,
  Badge,
  Button,
  darken,
  defaultVariantColorsResolver,
  getPrimaryShade,
  luminance,
  parseThemeColor,
  toRgba,
  Code,
  type CSSVariablesResolver,
  Loader,
  type MantineTheme,
  type MantineThemeOverride,
  Menu,
  Modal,
  Pagination,
  Popover,
  SegmentedControl,
  Switch,
  Tabs,
  Tooltip,
  TooltipFloating,
} from '@mantine/core'
import tooltipClasses from '@Shared/styles/Tooltip.module.css'
import { commonBreakpoints } from './breakpoints'

/** Choose the higher-contrast opaque foreground (minimum 4.58:1 for sRGB). */
export function primaryButtonText(background: string) {
  return luminance(background) > Math.sqrt(0.05 * 1.05) - 0.05 ? '#000000' : '#FFFFFF'
}

/** Keep the original shade when possible. Test translucent layers after compositing in sRGB. */
function foreground(background: string | string[], candidates: readonly string[], minimum = 4.5) {
  const surfaces = Array.isArray(background) ? background : [background]
  const levels = surfaces.map(luminance)
  const readable = candidates.find((candidate) => {
    const a = luminance(candidate)
    return levels.every((b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= minimum)
  })
  // Only group surfaces of the same polarity. Hover fills that can cross it are resolved separately.
  return readable ?? primaryButtonText(surfaces[0])
}

export function focusEdgeColor(candidate: string, background: string) {
  return foreground(background, [candidate], 3)
}

function tintSurface(surface: string, accent: string, tint: number) {
  const base = toRgba(surface)
  const color = toRgba(accent)
  const mix = (channel: 'r' | 'g' | 'b') => Math.round(base[channel] * (1 - tint) + color[channel] * tint)
  return `rgb(${mix('r')}, ${mix('g')}, ${mix('b')})`
}

/** Resolve foregrounds against the same opaque surfaces the workspace actually renders. */
const surfaces = {
  light: {
    page: '#FFFFFF', nav: '#F6F8FA', field: '#F1F4F6', hover: '#E7EDF1', picker: '#FFFFFF',
    header: '#EDF1F4', heading: '#415364', text: '#1D2935', muted: '#536273', border: '#D7E0E6',
    selected: '#D9F7EE', selectedText: '#006858',
  },
  dark: {
    page: '#1C2228', nav: '#171C21', field: '#2A333D', hover: '#333F4B', picker: '#222B34',
    header: '#2A333D', heading: '#CCD6DF', text: '#F3F6F9', muted: '#C6D0DA', border: '#445261',
    selected: '#163E36', selectedText: '#81E9D4',
  },
}

function schemeVariables(theme: MantineTheme, scheme: 'light' | 'dark') {
  const day = scheme === 'light'
  const colors = surfaces[scheme]
  const palette = theme.colors[theme.primaryColor]
  const accent = palette[getPrimaryShade(theme, scheme)]
  const prefix = `--mantine-color-${theme.primaryColor}`
  const shades = day ? palette.slice(6) : palette.slice(0, 5).reverse()
  const rowHover = tintSurface(colors.page, colors.text, 0.07)
  const outlineHover = tintSurface(colors.hover, day ? accent : palette[4], 0.05)
  // Mantine light/subtle buttons use different fills on hover, not the filled button shades.
  const tint = day ? palette[1] : darken(palette[9], 0.5)
  const tintHover = day ? palette[2] : darken(palette[9], 0.3)
  const backgrounds = [rowHover, colors.hover, tint]
  const brand = theme.primaryColor === 'brand'
  const link = foreground(backgrounds, brand ? [colors.selectedText, ...shades] : shades)
  const tintInk = foreground(backgrounds, [day ? palette[9] : palette[0]])
  // A raw white/black brand can disappear on the canvas. Tint with its readable shade instead.
  const selected = brand ? colors.selected : tintSurface(colors.page, link, day ? 0.13 : 0.18)
  const selectedText = foreground(selected, [link, ...shades])
  const edge = palette[getPrimaryShade(theme, day ? 'dark' : 'light')]
  return {
    '--mantine-color-body': colors.page,
    '--mantine-color-text': colors.text,
    '--mantine-color-dimmed': colors.muted,
    '--mantine-color-placeholder': colors.muted,
    '--mantine-color-default': colors.page,
    '--mantine-color-default-hover': colors.field,
    '--mantine-color-default-color': colors.text,
    '--mantine-color-default-border': colors.border,
    '--app-page-surface': colors.page,
    '--app-page-field': colors.field,
    '--app-nav-surface': colors.nav,
    '--app-control-hover': colors.hover,
    '--app-picker-surface': colors.picker,
    '--app-panel-dimmed': colors.muted,
    '--app-list-header-bg': colors.header,
    '--app-list-header-color': colors.heading,
    '--app-page-focus-edge': focusEdgeColor(edge, colors.page),
    '--app-picker-focus-edge': focusEdgeColor(edge, colors.picker),
    '--mantine-color-anchor': link,
    [`${prefix}-text`]: link,
    [`${prefix}-outline`]: foreground([rowHover, colors.hover, outlineHover], shades),
    [`${prefix}-light-color`]: tintInk,
    '--app-light-hover-color': foreground(tintHover, [tintInk]),
    '--app-tinted-text': day ? tintInk : foreground(backgrounds, [palette[2], palette[1], tintInk]),
    '--app-tab-active-bg': selected,
    '--app-tab-active-color': selectedText,
    '--app-tree-active-bg': selected,
    '--app-tree-active-color': selectedText,
    '--app-nav-active-bg': selected,
    '--app-nav-active-color': selectedText,
    '--app-option-selected': selected,
    '--app-option-check': selectedText,
    '--app-nav-tooltip-bg': colors.text,
    '--app-nav-tooltip-color': colors.page,
    '--app-filled-foreground': primaryButtonText(accent),
  }
}

/** Public theme variables shared by production and the component showcase. */
export const appCssVariables: CSSVariablesResolver = (theme) => ({
  variables: {
    '--app-dialog-surface': 'var(--app-page-surface)',
    '--app-dialog-field': 'var(--app-page-field)',
    '--app-dialog-focus-edge': 'var(--app-page-focus-edge)',
    '--app-toolbar-field-size': '40px',
    '--app-form-field-size': 'calc(2.25rem * var(--mantine-scale))',
    '--app-compact-field-size': 'calc(1.875rem * var(--mantine-scale))',
    '--app-field-radius': 'var(--mantine-radius-default)',
    '--app-field-focus-width': '2px',
    '--app-field-focus-offset': '-1px',
    '--app-field-focus': 'var(--mantine-primary-color-filled)',
  },
  light: schemeVariables(theme, 'light'),
  dark: schemeVariables(theme, 'dark'),
})

/** Production theme definition, also used by the offline component showcase. */
export const baseTheme: MantineThemeOverride = {
  colors: {
    gray: [
      '#EBEBEB',
      '#CFCFCF',
      '#B3B3B3',
      '#969696',
      '#7A7A7A',
      '#5E5E5E',
      '#414141',
      '#252525',
      '#202020',
      '#141414',
    ],
    brand: [
      '#E1FFF9',
      '#CFFCF1',
      '#A2F7E2',
      '#72F1D2',
      '#4BEDC4',
      '#2AE5B5',
      '#18CB9E',
      '#00AA85',
      '#007F6E',
      '#005A4C',
    ],
    alert: [
      '#FFB4B4',
      '#FFA0A0',
      '#FF8c8c',
      '#FF7878',
      '#FF6464',
      '#FE5050',
      '#FE3c3c',
      '#FE2828',
      '#FC1414',
      '#FC0000',
    ],
    light: [
      '#FFFFFF',
      '#F8F8F8',
      '#EFEFEF',
      '#E0E0E0',
      '#DFDFDF',
      '#D0D0D0',
      '#CFCFCF',
      '#C0C0C0',
      '#BFBFBF',
      '#B0B0B0',
    ],
    dark: [
      '#d5d7d7',
      '#acaeae',
      '#8c8f8f',
      '#666969',
      '#4d4f4f',
      '#343535',
      '#2b2c2c',
      '#1d1e1e',
      '#0c0d0d',
      '#010101',
    ],
  },
  primaryColor: 'brand',
  respectReducedMotion: true,
  fontFamily:
    'Lexend, -apple-system, BlinkMacSystemFont, Helvetica Neue, PingFang SC, Microsoft YaHei, Source Han Sans SC, Noto Sans CJK SC, sans-serif',
  fontFamilyMonospace:
    'JetBrains Mono, ui-monospace, SFMono-Regular, Monaco, Consolas, Courier New, monospace, sans-serif',
  headings: { fontFamily: 'Lexend, sans-serif' },
  breakpoints: {
    ...commonBreakpoints,
    w18: '1800px',
    w24: '2400px',
    w30: '3000px',
    w36: '3600px',
    w42: '4200px',
    w48: '4800px',
  },
  variantColorResolver: (input) => {
    const colors = defaultVariantColorsResolver(input)
    if (input.color === input.theme.primaryColor && (input.variant === 'light' || input.variant === 'subtle')) {
      return { ...colors, hoverColor: 'var(--app-light-hover-color)' }
    }
    return colors
  },
  components: {
    Pagination: Pagination.extend({
      vars: (theme, { color }) => ({
        root: !color || color === theme.primaryColor
          ? { '--pagination-active-color': 'var(--app-filled-foreground)' }
          : {},
      }),
    }),
    Button: Button.extend({
      vars: (theme, props) => {
        const parsed = parseThemeColor({ color: props.color ?? theme.primaryColor, theme })
        if ((props.variant ?? 'filled') !== 'filled' || !['brand', 'custom'].includes(parsed.color)) return { root: {} }
        const palette = theme.colors[parsed.color]
        const foreground = (scheme: 'light' | 'dark', hover: boolean) => {
          const shade = parsed.shade ?? getPrimaryShade(theme, scheme)
          return primaryButtonText(palette[hover ? (shade === 9 ? 8 : shade + 1) : shade])
        }
        return {
          root: {
            '--button-color': `light-dark(${foreground('light', false)}, ${foreground('dark', false)})`,
            '--button-hover-color': `light-dark(${foreground('light', true)}, ${foreground('dark', true)})`,
          },
        }
      },
    }),
    Loader: Loader.extend({ defaultProps: { type: 'bars' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { withItemsBorders: false, transitionDuration: 120 } }),
    Switch: Switch.extend({ styles: { body: { alignItems: 'center' }, labelWrapper: { display: 'flex' } } }),
    Modal: Modal.extend({ defaultProps: { centered: true, radius: 'lg' } }),
    Popover: Popover.extend({ defaultProps: { withinPortal: true } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: 'transparent' } }),
    Badge: Badge.extend({ defaultProps: { variant: 'outline' } }),
    Tabs: Tabs.extend({ styles: { tab: { padding: 'var(--mantine-spacing-xs)', fontWeight: 500 } } }),
    Avatar: Avatar.extend({ defaultProps: { color: 'brand' } }),
    Menu: Menu.extend({ styles: { item: { fontWeight: 500 } } }),
    Code: Code.extend({ styles: { root: { fontWeight: 500 } } }),
    Tooltip: Tooltip.extend({ classNames: tooltipClasses }),
    TooltipFloating: TooltipFloating.extend({ classNames: tooltipClasses }),
  },
}

export function createAppTheme(color?: string | null): MantineThemeOverride {
  if (!color || !/^#[0-9A-F]{6}$/i.test(color)) return baseTheme
  return {
    ...baseTheme,
    colors: { ...baseTheme.colors, custom: generateColors(color) },
    components: { ...baseTheme.components, Avatar: Avatar.extend({ defaultProps: { color: 'custom' } }) },
    primaryColor: 'custom',
  }
}
