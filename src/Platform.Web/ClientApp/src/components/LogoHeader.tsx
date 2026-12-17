import { Group, GroupProps, Title } from '@mantine/core'
import { forwardRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { LogoBox } from '@Components/LogoBox'
import { defaultDestination } from '@App/navigation/publicNavigation'
import { useConfig } from '@Hooks/useConfig'
import classes from '@Styles/LogoHeader.module.css'

interface LogoHeaderProps extends GroupProps {
  withLink?: boolean
}

export const LogoHeader = forwardRef<HTMLDivElement, LogoHeaderProps>((props, ref) => {
  const { withLink, ...groupProps } = props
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
      {withLink ? (
        <Link className={classes.brand} to={defaultDestination.link} aria-label={`${title} · ${t(defaultDestination.label)}`}>
          {brand}
        </Link>
      ) : brand}
    </Group>
  )
})
