import { generateColors } from '@mantine/colors-generator'
import {
  ActionIcon,
  Avatar,
  Badge,
  Button,
  Alert,
  Checkbox,
  CloseButton,
  Input,
  Notification,
  Progress,
  Radio,
  defaultVariantColorsResolver,
  getPrimaryShade,
  luminance,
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
    page: '#FFFFFF', nav: '#FFFFFF', field: '#F8F9FA', hover: '#F1F3F4', picker: '#FFFFFF',
    header: '#FFFFFF', heading: '#5B626C', text: '#1C2025', muted: '#626A74', border: '#7B848F',
    inputBorder: '#DADDE1', placeholder: '#69707A',
  },
  dark: {
    page: '#2B2E32', nav: '#24272B', field: '#3B4045', hover: '#454B51', picker: '#34383D',
    header: '#363B40', heading: '#DCE2E7', text: '#EEF1F4', muted: '#C0C8CF', border: '#98A4AE',
    inputBorder: 'transparent', placeholder: '#B1BBC3',
  },
}

function schemeVariables(theme: MantineTheme, scheme: 'light' | 'dark') {
  const day = scheme === 'light'
  const colors = surfaces[scheme]
  const controlSurface = day ? colors.page : colors.field
  const palette = theme.colors[theme.primaryColor]
  const shade = getPrimaryShade(theme, scheme)
  const accent = palette[shade]
  const prefix = `--mantine-color-${theme.primaryColor}`
  const shades = day ? palette.slice(8) : [palette[6], palette[4], palette[2], palette[0]]
  const rowHover = day ? colors.hover : tintSurface(colors.page, colors.text, 0.07)
  const outlineHover = tintSurface(colors.hover, day ? accent : palette[2], 0.05)
  const backgrounds = [rowHover, colors.hover, colors.nav, colors.picker, colors.field]
  const link = foreground(backgrounds, shades)
  // Tint with the accent, not the darker text shade, unless it disappears on this surface.
  const tintBase = foreground(colors.page, [accent, link], 3)
  const softFill = (color: string) => tintSurface(colors.page, color, day ? 0.08 : 0.10)
  const activeFill = (color: string) => tintSurface(colors.page, color, day ? 0.14 : 0.20)
  // The default palette has dedicated fresh tints. Custom colors still need the contrast fallback.
  const dayBrand = day && theme.primaryColor === 'brand'
  const tint = dayBrand ? palette[0] : softFill(tintBase)
  const selected = dayBrand ? palette[1] : activeFill(tintBase)
  const selectedText = foreground(selected, [link, ...shades])
  const tintInk = foreground([...backgrounds, tint], [link, ...shades])
  // Keep solid controls distinct even on the lighter night field and hover surfaces.
  const darkBrand = !day && theme.primaryColor === 'brand'
  const filled = darkBrand ? tintSurface(palette[7], accent, 1 / 3) : accent
  const filledHover = darkBrand ? accent : palette[Math.min(shade + 1, 9)]
  // Explicit teal states keep the default hue even when the user changes the primary color.
  const teal = theme.colors.brand
  return {
    '--mantine-color-body': colors.page,
    '--mantine-color-text': colors.text,
    '--mantine-color-dimmed': colors.muted,
    '--mantine-color-placeholder': colors.placeholder,
    '--mantine-color-default': controlSurface,
    '--mantine-color-default-hover': colors.hover,
    '--mantine-color-disabled': tintSurface(colors.page, colors.text, 0.08),
    '--mantine-color-disabled-color': tintSurface(colors.page, colors.text, 0.56),
    '--mantine-color-default-color': colors.text,
    '--mantine-color-default-border': colors.inputBorder,
    '--app-control-mark': colors.border,
    '--app-page-surface': colors.page,
    '--app-page-field': colors.field,
    '--app-input-surface': controlSurface,
    '--app-input-border': colors.inputBorder,
    '--app-nav-surface': colors.nav,
    '--app-control-hover': colors.hover,
    '--app-picker-surface': colors.picker,
    '--app-panel-dimmed': colors.muted,
    '--app-list-header-bg': colors.header,
    '--app-list-header-color': colors.heading,
    '--app-field-focus': accent,
    '--app-page-focus-edge': focusEdgeColor(accent, colors.page),
    '--app-picker-focus-edge': focusEdgeColor(accent, colors.picker),
    '--mantine-color-anchor': link,
    '--mantine-color-teal-light': day ? teal[0] : softFill(teal[shade]),
    '--mantine-color-teal-light-hover': day ? teal[1] : activeFill(teal[shade]),
    '--mantine-color-teal-light-color': teal[day ? 9 : 4],
    [`${prefix}-filled`]: filled,
    [`${prefix}-filled-hover`]: filledHover,
    [`${prefix}-text`]: link,
    [`${prefix}-outline`]: foreground([rowHover, colors.hover, outlineHover], shades),
    [`${prefix}-light`]: tint,
    [`${prefix}-light-hover`]: selected,
    [`${prefix}-light-color`]: tintInk,
    '--app-light-hover-color': selectedText,
    '--app-tinted-text': tintInk,
    '--app-tab-active-bg': day ? colors.page : selected,
    '--app-tab-active-color': day ? link : selectedText,
    '--app-tree-active-bg': selected,
    '--app-tree-active-color': selectedText,
    '--app-nav-active-bg': selected,
    '--app-nav-active-color': selectedText,
    '--app-option-selected': selected,
    '--app-option-check': selectedText,
    '--app-nav-tooltip-bg': colors.text,
    '--app-nav-tooltip-color': colors.page,
    '--app-filled-foreground': primaryButtonText(filled),
    '--app-filled-hover-foreground': primaryButtonText(filledHover),
  }
}

/** Public theme variables shared by production and the component showcase. */
export const appCssVariables: CSSVariablesResolver = (theme) => ({
  variables: {
    '--app-dialog-surface': 'var(--app-page-surface)',
    '--app-dialog-field': 'var(--app-input-surface)',
    '--app-dialog-focus-edge': 'var(--app-page-focus-edge)',
    '--app-toolbar-field-size': '40px',
    '--app-form-field-size': 'calc(2.25rem * var(--mantine-scale))',
    '--app-compact-field-size': 'calc(1.875rem * var(--mantine-scale))',
    '--app-field-radius': 'var(--mantine-radius-default)',
    '--app-field-focus-width': '2px',
    '--app-field-focus-offset': '-1px',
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
      '#ECF9F6',
      '#D9F3ED',
      '#BDEAE1',
      '#9DE1D4',
      '#7BD8C7',
      '#5ECFBB',
      '#41C3AE',
      '#209E8B',
      '#007F6E',
      '#006456',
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
  primaryShade: { light: 8, dark: 6 },
  defaultRadius: 'md',
  radius: { md: '0.5rem', lg: '0.875rem' },
  respectReducedMotion: true,
  fontFamily:
    'Lexend, -apple-system, BlinkMacSystemFont, Helvetica Neue, PingFang SC, Microsoft YaHei, Source Han Sans SC, Noto Sans CJK SC, sans-serif',
  fontFamilyMonospace:
    'JetBrains Mono, ui-monospace, SFMono-Regular, Monaco, Consolas, Courier New, monospace, sans-serif',
  headings: { fontFamily: 'Lexend, -apple-system, BlinkMacSystemFont, PingFang SC, Microsoft YaHei, sans-serif' },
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
    if (input.color !== input.theme.primaryColor) return colors
    if (input.variant === 'filled') {
      return { ...colors, color: 'var(--app-filled-foreground)', hoverColor: 'var(--app-filled-hover-foreground)' }
    }
    if (input.variant === 'light' || input.variant === 'subtle') {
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
      defaultProps: { variant: 'filled', autoContrast: true },
      // A low-priority action still needs a visible hit area. Reuse Mantine's light variant.
      vars: (theme, { variant, color }) => {
        if (variant !== 'outline' && variant !== 'subtle' && variant !== 'transparent') return { root: {} }
        const light = theme.variantColorResolver({ theme, color: color ?? theme.primaryColor, variant: 'light' })
        return { root: {
          '--button-bg': light.background, '--button-hover': light.hover, '--button-bd': light.border,
          '--button-color': light.color, '--button-hover-color': light.hoverColor ?? light.color,
        } }
      },
    }),
    Input: Input.extend({ defaultProps: { variant: 'filled' } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: 'light' } }),
    CloseButton: CloseButton.extend({ defaultProps: { variant: 'subtle', radius: 'md' } }),
    Checkbox: Checkbox.extend({ defaultProps: { radius: 'sm', iconColor: 'var(--app-filled-foreground)' } }),
    Radio: Radio.extend({ defaultProps: { iconColor: 'var(--app-filled-foreground)' } }),
    Switch: Switch.extend({ defaultProps: { withThumbIndicator: false } }),
    Loader: Loader.extend({ defaultProps: { type: 'oval' } }),
    Progress: Progress.extend({ defaultProps: { radius: 'xl' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { withItemsBorders: false, transitionDuration: 120, radius: 'md' } }),
    Modal: Modal.extend({ defaultProps: { centered: true, radius: 'lg', shadow: 'xl' } }),
    Popover: Popover.extend({ defaultProps: { withinPortal: true, shadow: 'md', radius: 'md' } }),
    Alert: Alert.extend({ defaultProps: { radius: 'md', variant: 'light' } }),
    Notification: Notification.extend({ defaultProps: { withBorder: false, radius: 'md' } }),
    Badge: Badge.extend({ defaultProps: { variant: 'light', radius: 'sm', tt: 'none' } }),
    Tabs: Tabs.extend({ defaultProps: { variant: 'pills' }, styles: { tab: { padding: 'var(--mantine-spacing-xs)', fontWeight: 600 } } }),
    Avatar: Avatar.extend({ defaultProps: { color: 'brand' } }),
    Menu: Menu.extend({ defaultProps: { shadow: 'md', radius: 'md' }, styles: { item: { fontWeight: 500 } } }),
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
