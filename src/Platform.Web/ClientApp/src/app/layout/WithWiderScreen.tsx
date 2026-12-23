import { MantineProvider, Stack, Text, Title } from '@mantine/core'
import { Activity, type PropsWithChildren, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconWiderScreenRequired } from '@Shared/icons/WiderScreenRequiredIcon'
import { appCssVariables, createAppTheme } from '@Shared/theme/ThemeDefinition'
import { desktopMinWidth } from '@Shared/theme/breakpoints'
import classes from '@Shared/styles/Placeholder.module.css'

const desktopQuery = `(min-width: ${desktopMinWidth}px)`

// The notice must work before the application or its configuration has loaded.
function WidthNotice() {
  const { t } = useTranslation()
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), [])

  return (
    <MantineProvider theme={createAppTheme()} cssVariablesResolver={appCssVariables} defaultColorScheme="light">
      <Stack component="main" align="center" justify="center" gap={8} className={`${classes.board} ${classes.wider}`}>
        <IconWiderScreenRequired />
        <Title order={1} size="1.5rem" c="var(--mantine-color-text)" mt="sm" ref={heading} tabIndex={-1}>
          {t('common.content.wider.title')}
        </Title>
        <Text c="dimmed">{t('common.content.wider.text')}</Text>
      </Stack>
    </MantineProvider>
  )
}

export function WithWiderScreen({ children }: PropsWithChildren) {
  const [media] = useState(() => window.matchMedia(desktopQuery))
  const [mode, setMode] = useState<'waiting' | 'visible' | 'hidden'>(media.matches ? 'visible' : 'waiting')
  const suspended = useRef<{ focus: HTMLElement | null; top: number } | null>(null)

  useLayoutEffect(() => {
    const update = () => {
      if (media.matches) {
        setMode('visible')
        return
      }
      const active = document.activeElement
      suspended.current = {
        focus: active instanceof HTMLElement && active !== document.body ? active : null,
        top: window.scrollY,
      }
      setMode((current) => (current === 'waiting' ? 'waiting' : 'hidden'))
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [media])

  // Run after child effects: Mantine's focus traps also queue a timer on resume.
  useEffect(() => {
    if (mode !== 'visible' || !suspended.current) return
    const { focus, top } = suspended.current
    suspended.current = null
    const timer = window.setTimeout(() => {
      window.scrollTo({ top, behavior: 'instant' })
      if (focus?.isConnected) focus.focus({ preventScroll: true })
    })
    return () => window.clearTimeout(timer)
  }, [mode])

  return (
    <>
      {/* A hidden Activity can still prerender. Never mount it on a narrow first visit. */}
      {mode !== 'waiting' && <Activity mode={mode}>{children}</Activity>}
      {mode !== 'visible' && <WidthNotice />}
    </>
  )
}
