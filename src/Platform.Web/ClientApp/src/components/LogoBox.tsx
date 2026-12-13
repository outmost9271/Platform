import { Box, BoxProps, createPolymorphicComponent, ElementProps, Image } from '@mantine/core'
import { forwardRef } from 'react'
import { MainIcon, MainIconProps } from '@Components/icon/MainIcon'
import { useConfig } from '@Hooks/useConfig'

type LogoProps = MainIconProps & BoxProps & ElementProps<'div'> & { url?: string }

export const LogoBox = createPolymorphicComponent<'div', LogoProps>(
  forwardRef<HTMLDivElement, LogoProps>((props, ref) => {
    const { size, ignoreTheme, url, ...others } = props
    const { config } = useConfig()
    const custom = url || config.logoUrl

    return (
      <Box display="flex" {...others} ref={ref} w={size} h={size}>
        {custom ? (
          <Image src={custom} w="100%" h="100%" fit="contain" />
        ) : (
          <MainIcon ignoreTheme={ignoreTheme} size="100%" />
        )}
      </Box>
    )
  })
)
