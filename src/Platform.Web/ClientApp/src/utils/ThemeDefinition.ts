import { generateColors } from '@mantine/colors-generator'
import {
  ActionIcon,
  Avatar,
  Badge,
  Button,
  getPrimaryShade,
  luminance,
  parseThemeColor,
  toRgba,
  Code,
  type CSSVariablesResolver,
  Loader,
  type MantineThemeOverride,
  Menu,
  Modal,
  Popover,
  Switch,
  Tabs,
  Tooltip,
  TooltipFloating,
} from '@mantine/core'
import tooltipClasses from '@Styles/Tooltip.module.css'
import { commonBreakpoints } from './breakpoints'

/** Choose the higher-contrast opaque foreground (minimum 4.58:1 for sRGB). */
export function primaryButtonText(background: string) {
  return luminance(background) > Math.sqrt(0.05 * 1.05) - 0.05 ? '#000000' : '#FFFFFF'
}

export function focusEdgeColor(candidate: string, background: string) {
  const a = luminance(candidate)
  const b = luminance(background)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 3
    ? candidate
    : primaryButtonText(background)
}

/** Use a subdued brand tint and a readable checkmark on that actual selected surface. */
function selectionColors(surface: string, accent: string, ink: string, tint: number) {
  const base = toRgba(surface)
  const color = toRgba(accent)
  const mix = (channel: 'r' | 'g' | 'b') => Math.round(base[channel] * (1 - tint) + color[channel] * tint)
  const fill = `rgb(${mix('r')}, ${mix('g')}, ${mix('b')})`
  return { '--app-option-selected': fill, '--app-option-check': focusEdgeColor(ink, fill) }
}

/** Public field surfaces shared by production and the component showcase. */
export const appCssVariables: CSSVariablesResolver = (theme) => {
  const palette = theme.colors[theme.primaryColor]
  const lightAccent = palette[getPrimaryShade(theme, 'light')]
  const darkAccent = palette[getPrimaryShade(theme, 'dark')]
  const lightFieldSurface = '#F8FAFA'
  const darkPickerSurface = '#323636'
  return {
    variables: {
      '--app-toolbar-field-size': '40px',
      '--app-form-field-size': 'calc(2.25rem * var(--mantine-scale))',
      '--app-compact-field-size': 'calc(1.875rem * var(--mantine-scale))',
      '--app-field-radius': 'var(--mantine-radius-default)',
      '--app-field-focus-width': '2px',
      '--app-field-focus-offset': '-1px',
      '--app-field-focus': 'var(--mantine-primary-color-filled)',
    },
    light: {
      '--app-page-surface': 'var(--mantine-color-light-2)',
      '--app-page-field': lightFieldSurface,
      '--app-dialog-surface': 'var(--app-page-field)',
      '--app-dialog-field': 'var(--app-page-surface)',
      '--app-dialog-field-hover': 'var(--app-dialog-field)',
      '--app-picker-surface': theme.white,
      ...(theme.primaryColor === 'brand'
        ? { '--app-option-selected': '#E0F7F2', '--app-option-check': '#008A77' }
        : selectionColors(theme.white, lightAccent, palette[8], 0.15)),
      '--app-page-focus-edge': focusEdgeColor(darkAccent, theme.colors.light[2]),
      '--app-dialog-focus-edge': focusEdgeColor(darkAccent, lightFieldSurface),
      '--app-picker-focus-edge': focusEdgeColor(darkAccent, theme.white),
    },
    dark: {
      '--app-page-surface': 'var(--mantine-color-gray-7)',
      '--app-page-field': '#373A3A',
      '--app-dialog-surface': 'var(--mantine-color-dark-7)',
      '--app-dialog-field': 'color-mix(in srgb, var(--mantine-color-dark-6), var(--mantine-color-dark-5))',
      '--app-dialog-field-hover': 'var(--mantine-color-dark-5)',
      '--app-picker-surface': darkPickerSurface,
      ...(theme.primaryColor === 'brand'
        ? { '--app-option-selected': '#16453E', '--app-option-check': '#59CBB7' }
        : selectionColors(darkPickerSurface, darkAccent, palette[2], 0.35)),
      '--app-page-focus-edge': focusEdgeColor(lightAccent, theme.colors.gray[7]),
      '--app-dialog-focus-edge': focusEdgeColor(lightAccent, theme.colors.dark[7]),
      '--app-picker-focus-edge': focusEdgeColor(lightAccent, darkPickerSurface),
    },
  }
}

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
  components: {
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
