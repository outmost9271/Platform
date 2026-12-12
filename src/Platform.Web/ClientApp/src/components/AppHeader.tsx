import { Burger, Group, Menu, useMantineColorScheme, AppShell, ActionIcon } from '@mantine/core'
import {
  mdiAccountCircleOutline,
  mdiCached,
  mdiLogout,
  mdiPalette,
  mdiTranslate,
  mdiWeatherNight,
  mdiWeatherSunny,
} from '@mdi/js'
import { Icon } from '@mdi/react'
import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { LogoHeader } from '@Components/LogoHeader'
import type { AppControlProps } from '@Components/PageShell'
import { usePublicNavigation } from '@Components/publicNavigation'
import { clearLocalCache } from '@Utils/Cache'
import { LanguageMap, SupportedLanguages, useLanguage } from '@Utils/I18n'
import { useLogOut, useUser } from '@Hooks/useUser'
import classes from '@Styles/AppHeader.module.css'

export const AppHeader: FC<AppControlProps> = ({ openColorModal }) => {
  const [opened, setOpened] = useState(false)
  const location = useLocation()
  const publicItems = usePublicNavigation()

  const { colorScheme, toggleColorScheme } = useMantineColorScheme()
  const { user, error } = useUser()
  const logout = useLogOut()

  const { t } = useTranslation()
  const { setLanguage, supportedLanguages } = useLanguage()

  return (
    <AppShell.Header className={classes.header}>
      <Group h="100%" p="0 1rem" justify="space-between" wrap="nowrap">
        <LogoHeader className={classes.brand} homeLink />
        <Group justify="flex-end" wrap="nowrap" style={{ flexShrink: 0 }}>
          <Menu position="bottom-end" offset={13} width={160}>
            <Menu.Target>
              <ActionIcon className={classes.button} aria-label={t('common.tab.switch_language')}>
                <Icon path={mdiTranslate} size={1} />
              </ActionIcon>
            </Menu.Target>

            <Menu.Dropdown className={classes.dropdown}>
              {supportedLanguages.map((lang: SupportedLanguages) => (
                <Menu.Item key={lang} fw={500} onClick={() => setLanguage(lang)}>
                  {LanguageMap[lang] ?? lang}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
          <Menu position="bottom-end" shadow="md" opened={opened} onChange={setOpened} width={200} offset={13}>
            <Menu.Target>
              <Burger aria-label={t('common.tab.menu')} opened={opened} />
            </Menu.Target>
            <Menu.Dropdown className={classes.dropdown}>
              {publicItems.map(({ link, label, icon, isActive }) => (
                <Menu.Item
                  key={link}
                  component={Link}
                  to={link}
                  aria-current={isActive ? 'location' : undefined}
                  leftSection={<Icon path={icon} size={1} />}
                >
                  {t(label)}
                </Menu.Item>
              ))}
              <Menu.Divider />
              {user && !error ? (
                <>
                  <Menu.Item
                    component={Link}
                    to="/account/profile"
                    leftSection={<Icon path={mdiAccountCircleOutline} size={1} />}
                  >
                    {t('common.tab.account.profile')}
                  </Menu.Item>
                  <Menu.Item color="red" onClick={logout} leftSection={<Icon path={mdiLogout} size={1} />}>
                    {t('common.tab.account.logout')}
                  </Menu.Item>
                </>
              ) : (
                <Menu.Item
                  component={Link}
                  to={`/account/login?from=${location.pathname}`}
                  leftSection={<Icon path={mdiAccountCircleOutline} size={1} />}
                >
                  {t('common.tab.account.login')}
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item
                leftSection={
                  colorScheme === 'dark' ? (
                    <Icon path={mdiWeatherSunny} size={1} />
                  ) : (
                    <Icon path={mdiWeatherNight} size={1} />
                  )
                }
                fw={500}
                onClick={() => toggleColorScheme()}
              >
                {t('common.tab.theme.switch_to', {
                  theme: colorScheme === 'dark' ? t('common.tab.theme.light') : t('common.tab.theme.dark'),
                })}
              </Menu.Item>
              <Menu.Item onClick={clearLocalCache} leftSection={<Icon path={mdiCached} size={1} />}>
                {t('common.tab.account.clean_cache')}
              </Menu.Item>
              <Menu.Item onClick={openColorModal} leftSection={<Icon path={mdiPalette} size={1} />}>
                {t('common.content.color.title')}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>
    </AppShell.Header>
  )
}
