import { Group, GroupProps, Title } from '@mantine/core'
import { forwardRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { LogoBox } from '@Components/LogoBox'
import { useConfig } from '@Hooks/useConfig'
import classes from '@Styles/LogoHeader.module.css'

interface LogoHeaderProps extends GroupProps {
  homeLink?: boolean
}

export const LogoHeader = forwardRef<HTMLDivElement, LogoHeaderProps>((props, ref) => {
  // Older account screens signal a home link with onClick. Let Link handle navigation only once.
  const { onClick, homeLink = Boolean(onClick), ...groupProps } = props
  const { config } = useConfig()
  const { t } = useTranslation()
  const title = config.title || 'YIIXCRM'
  const brand = (
    <>
      <LogoBox size="50px" style={{ flexShrink: 0 }} aria-hidden="true" />
      <Title textWrap="nowrap" className={classes.title}>
        {title}
      </Title>
    </>
  )
  return (
    <Group ref={ref} wrap="nowrap" align="center" justify="flex-start" gap="sm" {...groupProps}>
      {homeLink ? (
        <Link className={classes.brand} to="/" aria-label={`${title} · ${t('common.tab.home')}`}>
          {brand}
        </Link>
      ) : brand}
    </Group>
  )
})
