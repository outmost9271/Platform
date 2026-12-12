import { Button, Stack, Text, Title } from '@mantine/core'
import { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { WithNavBar } from '@Components/WithNavbar'
import { Icon404 } from '@Components/icon/404Icon'
import { usePageTitle } from '@Hooks/usePageTitle'
import classes from '@Styles/Placeholder.module.css'

const Error404: FC = () => {
  const { t } = useTranslation()
  usePageTitle(t('common.title.404'))

  return (
    <WithNavBar>
      <Stack gap={0} className={`${classes.board} ${classes.wider}`}>
        <Icon404 />
        <Title order={1}>{t('common.content.404.title')}</Title>
        <Text fw="bold">{t('common.content.404.text')}</Text>
        <Button component={Link} to="/" replace mt="lg">
          {t('common.content.404.home')}
        </Button>
      </Stack>
    </WithNavBar>
  )
}

export default Error404
