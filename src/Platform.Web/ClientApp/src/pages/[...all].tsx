import { Button, Stack, Text, Title } from '@mantine/core'
import { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { WithNavBar } from '@App/layout/WithNavbar'
import { Icon404 } from '@Shared/icons/404Icon'
import { defaultDestination } from '@App/navigation/publicNavigation'
import { usePageTitle } from '@App/navigation/usePageTitle'
import classes from '@Shared/styles/Placeholder.module.css'

const Error404: FC = () => {
  const { t } = useTranslation()
  usePageTitle(t('common.title.404'))

  return (
    <WithNavBar fullHeight>
      <Stack gap={0} className={`${classes.board} ${classes.wider}`}>
        <Icon404 />
        <Title order={1}>{t('common.content.404.title')}</Title>
        <Text fw="bold">{t('common.content.404.text')}</Text>
        <Button component={Link} to={defaultDestination.link} replace mt="lg">
          {t(defaultDestination.label)}
        </Button>
      </Stack>
    </WithNavBar>
  )
}

export default Error404
