import { Group, Text, Title } from '@mantine/core'
import { FC } from 'react'
import { LogoHeader } from '@Components/LogoHeader'
import { usePlatformSlogan } from '@Hooks/useConfig'
import classes from '@Styles/IconHeader.module.css'

interface StickyHeaderProps {
  sticky?: boolean
  px?: string
}

export const IconHeader: FC<StickyHeaderProps> = ({ sticky, px }) => {
  const slogan = usePlatformSlogan()

  return (
    <Group
      __vars={{
        '--header-px': px || undefined,
      }}
      data-sticky={sticky || undefined}
      className={classes.group}
    >
      <LogoHeader />
      <Title className={classes.subtitle} order={3}>
        &gt;&nbsp;{slogan}
        <Text span className={classes.blink}>
          _
        </Text>
      </Title>
    </Group>
  )
}
