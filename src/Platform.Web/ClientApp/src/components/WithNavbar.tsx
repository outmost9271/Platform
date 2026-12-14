import { Box, Stack } from '@mantine/core'
import { FC, PropsWithChildren } from 'react'
import classes from '@Styles/AppNavbar.module.css'

export const WithNavBar: FC<PropsWithChildren<{ width?: string }>> = ({ children, width = '80%' }) => (
  <Stack data-field-surface="page" className={classes.main}>
    <Box w={width} style={{ zIndex: 20 }}>
      {children}
    </Box>
  </Stack>
)
