import { Center, Divider, Stack, Text } from '@mantine/core'
import { FC } from 'react'
import { Copyright } from '@Components/Copyright'
import { FooterRender } from '@Components/FooterRender'
import { MainIcon } from '@Components/icon/MainIcon'
import { useConfig } from '@Hooks/useConfig'
import classes from '@Styles/AppFooter.module.css'

export const AppFooter: FC = () => {
  const { config } = useConfig()

  return (
    <>
      <div className={classes.spacer} />
      <div className={classes.wrapper}>
        <Center mx="auto" h="100%">
          <Stack gap="sm" w="80%">
            <Stack w="100%" align="center" gap={2}>
              <MainIcon size="4rem" />
              <Text fw="bold" size="2.5rem">
                {config.title || 'YIIXCRM'}
              </Text>
            </Stack>
            <Divider label={<Copyright />} labelPosition="center" />
            {config.footerInfo && <FooterRender source={config.footerInfo} />}
          </Stack>
        </Center>
      </div>
    </>
  )
}
