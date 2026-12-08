import { Box, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { AppFooter } from '@Components/AppFooter'
import { IconHeader } from '@Components/IconHeader'
import { useIsMobile } from '@Utils/ThemeOverride'
import classes from '@Styles/AppNavbar.module.css'

interface WithNavBarProps extends PropsWithChildren {
  width?: string
  withFooter?: boolean
  withHeader?: boolean
  stickyHeader?: boolean
}

export const WithNavBar: FC<WithNavBarProps> = ({
  children,
  width,
  withFooter = false,
  withHeader,
  stickyHeader = false,
}) => {
  const isMobile = useIsMobile()

  return (
    <>
      <Stack
        data-mobile={isMobile || undefined}
        data-pb={withFooter || undefined}
        data-field-surface="page"
        className={classes.main}
      >
        {withHeader && <IconHeader px={isMobile ? '2%' : '10%'} sticky={stickyHeader} />}
        <Box w={width ?? (isMobile ? '96%' : '80%')} style={{ zIndex: 20 }}>
          {children}
        </Box>
      </Stack>
      {withFooter && <AppFooter />}
    </>
  )
}
