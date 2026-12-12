import { PasswordInput, useMantineTheme } from '@mantine/core'
import { createStyles } from '@mantine/emotion'
import { useLocalStorage, useMediaQuery } from '@mantine/hooks'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useConfig } from '@Hooks/useConfig'
import { createAppTheme } from './ThemeDefinition'

export enum ColorProvider {
  Managed = 'Managed',
  Default = 'Default',
  Custom = 'Custom',
}

export interface CustomColor {
  provider: ColorProvider
  color: string
}

export const useCustomColor = () => {
  const [customColor, setCustomColorInner] = useLocalStorage<CustomColor>({
    key: 'custom-theme',
    defaultValue: { provider: ColorProvider.Managed, color: '' } as CustomColor,
    getInitialValueInEffect: false,
    serialize: (value: CustomColor) => {
      if (value.provider === ColorProvider.Custom && /^#[0-9A-F]{6}$/i.test(value.color)) return value.color
      return value.provider === ColorProvider.Managed ? '' : 'brand'
    },
    deserialize: (value?: string) => {
      if (value === 'brand') return { provider: ColorProvider.Default, color: '' }
      if (typeof value === 'string' && /^#[0-9A-F]{6}$/i.test(value))
        return { provider: ColorProvider.Custom, color: value }
      return { provider: ColorProvider.Managed, color: '' }
    },
  })

  const setCustomColor = (color: CustomColor) => {
    if (color.provider === ColorProvider.Custom && !/^#[0-9A-F]{6}$/i.test(color.color)) return
    setCustomColorInner(color)
  }

  return { customColor, setCustomColor }
}

export const useCustomTheme = () => {
  const { config } = useConfig()
  const { customColor } = useCustomColor()
  const { t } = useTranslation()
  const theme = useMemo(() => {
    if (customColor.provider === ColorProvider.Default) return createAppTheme()
    const color =
      customColor.provider === ColorProvider.Custom
        ? customColor.color
        : customColor.provider === ColorProvider.Managed
          ? config.customTheme
          : null
    const base = createAppTheme(color)
    return {
      ...base,
      components: {
        ...base.components,
        PasswordInput: PasswordInput.extend({
          defaultProps: {
            visibilityToggleFocusable: true,
            visibilityToggleButtonProps: { 'aria-label': t('common.button.toggle_password') },
          },
        }),
      },
    }
  }, [customColor, config.customTheme, t])
  return { theme }
}

export const useIsMobile = (limit?: number) => {
  const theme = useMantineTheme()
  // Explicit page limits remain inclusive; the shell switches to desktop at sm.
  const query = limit === undefined ? `(width < ${theme.breakpoints.sm})` : `(max-width: ${limit}px)`
  return useMediaQuery(query, undefined, { getInitialValueInEffect: false })
}

interface UseDisplayInputStylesProps {
  ff?: 'monospace' | 'text'
  fw?: string
  lh?: string
  cs?: string
}

export const useDisplayInputStyles = createStyles(
  (theme, { fw = 'normal', lh = '1.5rem', ff = 'text', cs = 'auto' }: UseDisplayInputStylesProps) => ({
    wrapper: { width: '100%' },
    input: {
      fontWeight: fw,
      fontFamily: ff === 'text' ? theme.fontFamily : theme.fontFamilyMonospace,
      height: lh,
      lineHeight: lh,
      cursor: cs,
      userSelect: 'none',
      minHeight: '1rem',
      maxHeight: '2rem',
    },
  })
)
