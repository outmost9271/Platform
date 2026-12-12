import { Button, Stack, Text, Title } from '@mantine/core'
import { Activity, FC, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { IconWiderScreenRequired } from '@Components/icon/WiderScreenRequiredIcon'
import classes from '@Styles/Placeholder.module.css'

interface WithWiderScreenProps extends React.PropsWithChildren {
  minWidth?: number
}

export const WithWiderScreen: FC<WithWiderScreenProps> = ({ children, minWidth = 1080 }) => {
  const { t } = useTranslation()
  const home = useRef<HTMLAnchorElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const query = `(width < ${minWidth}px)`
  const [tooSmall, setTooSmall] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)

  useLayoutEffect(() => {
    const media = window.matchMedia(query)
    const update = () => {
      // Snapshot before hiding the activity: the active element may live in a portal.
      if (media.matches && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        previousFocus.current = document.activeElement
      }
      setTooSmall(media.matches)
    }
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])

  useEffect(() => {
    if (tooSmall) {
      home.current?.focus()
      return
    }
    const target = previousFocus.current
    if (!target) return
    previousFocus.current = null
    // Mantine's focus traps run their initial focus in a timer when the activity resumes.
    const timer = window.setTimeout(() => {
      if (target.isConnected) target.focus()
    })
    return () => window.clearTimeout(timer)
  }, [tooSmall])

  return (
    <>
      <Activity mode={tooSmall ? 'hidden' : 'visible'}>{children}</Activity>
      {tooSmall && (
        <Stack component="main" gap={0} className={`${classes.board} ${classes.wider}`}>
          <IconWiderScreenRequired />
          <Title order={1}>{t('common.content.wider.title')}</Title>
          <Text fw="bold">{t('common.content.wider.text')}</Text>
          <Button component="a" ref={home} href="/" mt="lg">
            {t('common.content.wider.home', { defaultValue: '回到首页' })}
          </Button>
        </Stack>
      )}
    </>
  )
}
