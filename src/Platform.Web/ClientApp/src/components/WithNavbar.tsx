import { Box, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import { AppFooter } from '@Components/AppFooter'
import { IconHeader } from '@Components/IconHeader'
import classes from '@Styles/AppNavbar.module.css'

interface WithNavBarProps extends PropsWithChildren {
  width?: string
  withFooter?: boolean
  withHeader?: boolean
  stickyHeader?: boolean
}

export const WithNavBar: FC<WithNavBarProps> = ({
  children,
  width = '80%',
  withFooter = false,
  withHeader,
  stickyHeader = false,
}) => {
  return (
    <>
      <Stack data-pb={withFooter || undefined} data-field-surface="page" className={classes.main}>
        {withHeader && <IconHeader px={`calc((100% - ${width}) / 2)`} sticky={stickyHeader} />}
        <Box w={width} style={{ zIndex: 20 }}>
          {children}
        </Box>
      </Stack>
      {withFooter && <AppFooter />}
    </>
  )
}
